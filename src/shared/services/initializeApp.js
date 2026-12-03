import os from "os";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import { existsSync } from "fs";
import { cleanupProviderConnections, getSettings, updateSettings, getApiKeys } from "@/lib/localDb";
import {
  getTunnelProvider,
  isTunnelManuallyDisabled, isTunnelReconnecting, isTailscaleReconnecting,
  setTunnelUnexpectedExitCallback,
  killCloudflared, isCloudflaredRunning, ensureCloudflared,
  checkInternet,
  RESTART_COOLDOWN_MS, NETWORK_SETTLE_MS,
  WATCHDOG_INTERVAL_MS, NETWORK_CHECK_INTERVAL_MS, VIRTUAL_IFACE_REGEX,
} from "@/lib/tunnel";
import { getMitmStatus, startMitm, stopMitm, loadEncryptedPassword, initDbHooks, restoreToolDNS, isSudoPasswordRequired } from "@/mitm/manager";
import { startQuotaAutoPing, stopQuotaAutoPing } from "@/shared/services/quotaAutoPing";
import { syncToJson as syncMitmAliasCache } from "@/lib/mitmAliasCache";
import { killAllBridges } from "@/lib/mcp/stdioSseBridge";
import { killAllStdioEntries } from "@/lib/mcp/gateway/stdioClient";
import { stopHeadroomProxy } from "@/lib/headroom/process";
import { setOperatorProviderErrorRules } from "open-sse/config/providerErrorRules.js";
import { drainRefreshPersistence } from "open-sse/services/refreshSerializer.js";

// Bounded wait for refreshed OAuth tokens to reach the store before exit.
const SHUTDOWN_REFRESH_DRAIN_MS = 5000;

// Inject correct paths and DB hooks into manager.js (CJS) from ESM context
(function bootstrapMitm() {
  if (!process.env.MITM_SERVER_PATH) {
    try {
      const thisFile = fileURLToPath(import.meta.url);
      const appSrc = dirname(dirname(thisFile));
      const candidate = join(appSrc, "mitm", "server.js");
      if (existsSync(candidate)) process.env.MITM_SERVER_PATH = candidate;
    } catch { /* ignore */ }
  }
  try { initDbHooks(getSettings, updateSettings); } catch { /* ignore */ }
})();

process.setMaxListeners(20);

// Survive Next.js hot reload
const g = global.__appSingleton ??= {
  signalHandlersRegistered: false,
  watchdogInterval: null,
  networkMonitorInterval: null,
  lastNetworkFingerprint: null,
  lastWatchdogTick: Date.now(),
  lastOnline: null,
  mitmStartInProgress: false,
  tunnelAutoResumed: false,
  tailscaleAutoResumed: false,
};

export async function initializeApp() {
  try {
    await cleanupProviderConnections();
    const settings = await getSettings();
    try { setOperatorProviderErrorRules(settings.providerErrorRules); } catch { /* ignore */ }

    // Auto-resume tunnel (once per process)
    if (settings.tunnelEnabled && !g.tunnelAutoResumed) {
      g.tunnelAutoResumed = true;
      console.log("[InitApp] Tunnel was enabled, auto-resuming...");
      safeRestartTunnel("startup").catch((e) => console.log("[InitApp] Tunnel resume failed:", e.message));
    }

    // Auto-resume tailscale (once per process)
    if (settings.tailscaleEnabled && !g.tailscaleAutoResumed) {
      g.tailscaleAutoResumed = true;
      console.log("[InitApp] Tailscale was enabled, auto-resuming...");
      safeRestartTailscale("startup").catch((e) => console.log("[InitApp] Tailscale resume failed:", e.message));
    }

    if (!g.signalHandlersRegistered) {
      let cleanupInProgress = false;
      const cleanup = async () => {
        if (cleanupInProgress) return;
        cleanupInProgress = true;
        try {
          // The manager gives each privileged helper its own bounded deadline
          // and quarantines any unconfirmed outcome. Do not abandon this
          // promise with an outer race: Windows stop can require two serial UAC
          // operations, and a late success must still reach the exit path.
          await stopMitm(undefined, { preserveDesiredState: true });
          g.shuttingDown = true;
          clearInterval(g.watchdogInterval);
          clearInterval(g.networkMonitorInterval);
          g.watchdogInterval = null;
          g.networkMonitorInterval = null;
          stopQuotaAutoPing();
          g.stopBackgroundTokenRefresh?.();
          // A provider may already have rotated a single-use refresh token;
          // exiting before its write lands forces a reauth on restart
          // (CLIProxyAPI 32c0c459). The wait is bounded and never rejects.
          const refreshDrain = await drainRefreshPersistence({ timeoutMs: SHUTDOWN_REFRESH_DRAIN_MS });
          if (!refreshDrain.drained) {
            console.warn(`[InitApp] ${refreshDrain.pending} credential refresh write(s) still pending at shutdown`);
          }
          g.stopAntigravityScheduler?.();
          try { killAllBridges(); } catch { /* best effort */ }
          try { killAllStdioEntries(); } catch { /* best effort */ }
          try { await stopHeadroomProxy(); } catch { /* best effort */ }
          killCloudflared();
          process.exit(0);
        } catch (error) {
          // Do not exit and orphan system-wide hosts/firewall/PF state. The CLI
          // parent can retry the authenticated manager stop.
          cleanupInProgress = false;
          console.error("[InitApp] Refusing unsafe shutdown:", error.message);
        }
      };
      process.on("SIGINT", () => { void cleanup(); });
      process.on("SIGTERM", () => { void cleanup(); });
      g.signalHandlersRegistered = true;
    }

    ensureCloudflared().catch(() => {});

    // Sync mitmAlias DB → JSON cache so standalone MITM server can read it
    syncMitmAliasCache().catch(() => {});

    // Auto-respawn tunnel when cloudflared exits unexpectedly (e.g. network change drop)
    setTunnelUnexpectedExitCallback(() => {
      safeRestartTunnel("unexpected-exit").catch(() => {});
    });

    startWatchdog();
    startNetworkMonitor();
    autoStartMitm();
    startQuotaAutoPing(settings);

    // Proactive OAuth token refresh, independent of inbound requests (e.g.
    // grok-cli's ~6h TTL expires while the router is idle). The scheduler is
    // idempotent and fail-open, so a double start or an import failure is safe.
    import("@/sse/services/backgroundTokenRefresh.js")
      .then(({ startBackgroundTokenRefresh, stopBackgroundTokenRefresh }) => {
        g.stopBackgroundTokenRefresh = stopBackgroundTokenRefresh;
        if (!g.shuttingDown) startBackgroundTokenRefresh();
      })
      .catch((e) => console.log("[BackgroundTokenRefresh] scheduler start failed:", e.message));

    import("@/lib/antigravity/scheduler.js")
      .then(({ resumeAntigravitySchedulerIfEnabled, stopAntigravityScheduler }) => {
        g.stopAntigravityScheduler = stopAntigravityScheduler;
        if (!g.shuttingDown) return resumeAntigravitySchedulerIfEnabled();
      })
      .catch((e) => console.log("[AntigravityRotation] scheduler resume failed:", e.message));
  } catch (error) {
    clearInterval(g.watchdogInterval);
    clearInterval(g.networkMonitorInterval);
    g.watchdogInterval = null;
    g.networkMonitorInterval = null;
    stopQuotaAutoPing();
    console.error("[InitApp] Error:", error);
    throw error;
  }
}

async function autoStartMitm() {
  if (g.mitmStartInProgress) return;
  g.mitmStartInProgress = true;
  try {
    // Purge legacy ciphertext on every startup, even when MITM is disabled.
    await loadEncryptedPassword();
    const settings = await getSettings();
    if (!settings.mitmEnabled) return;
    const mitmStatus = await getMitmStatus();
    if (mitmStatus.running) return;

    // Clear any legacy stored ciphertext; sudo/UAC credentials are never
    // persisted. Cold Windows starts require an explicit user-approved UAC
    // action, and Unix starts proceed only when sudo is passwordless.
    if (process.platform === "win32") {
      console.log("[InitApp] MITM requires a fresh UAC-approved start after app restart");
      return;
    }
    if (isSudoPasswordRequired()) {
      console.log("[InitApp] MITM requires a fresh in-memory sudo credential after app restart");
      return;
    }

    const keys = await getApiKeys();
    const activeKey = keys.find(k => k.isActive !== false);

    console.log("[InitApp] MITM was enabled, auto-starting...");
    await startMitm(activeKey?.key || "sk_9router", "");
    console.log("[InitApp] MITM auto-started");
    try {
      await restoreToolDNS("");
      console.log("[InitApp] DNS restored from saved state");
    } catch (e) {
      console.log("[InitApp] DNS restore failed:", e.message);
    }
  } catch (err) {
    console.log("[InitApp] MITM auto-start failed:", err.message);
  } finally {
    g.mitmStartInProgress = false;
  }
}

// Cooldown only applies to repeating watchdog ticks (anti hammer-loop).
// Network/exit events are one-shot transitions → bypass to recover fast.
const FORCE_RESTART_REASONS = /^(startup|netchange|sleep|sleep\+netchange|online|unexpected-exit)$/;

// ─── Safe restart (4 guards: spawn / cooldown / alive / internet) ────────────

async function safeRestartTunnel(reason) {
  const provider = getTunnelProvider("cloudflare");
  const svc = provider.getService();
  // Same ownership boundary as safeRestartTailscale: capture the cancel token
  // before the first await. Disable cancels it in place and a newer enable
  // replaces it. Recheck after settings and checkInternet so a retired attempt
  // never reaches provider.enable(), which would kill and respawn cloudflared.
  const attempt = svc.cancelToken;
  const attemptOwns = () => attempt != null
    && svc.cancelToken === attempt
    && attempt.cancelled !== true;

  const settings = await getSettings();
  if (!attemptOwns() || svc.spawnInProgress) return;
  if (!settings.tunnelEnabled) return;

  const force = FORCE_RESTART_REASONS.test(reason);

  // Process alive = trust cloudflared (self-reconnects via --retries 99, keeps same URL).
  // Killing a live process on network change drops the tunnel and rotates the quick-tunnel URL.
  if (isCloudflaredRunning()) return;

  if (!force && Date.now() - svc.lastRestartAt < RESTART_COOLDOWN_MS) {
    console.log(`[Tunnel] degraded but cooldown active, skip (${reason})`);
    return;
  }
  if (!await checkInternet()) return;
  if (!attemptOwns() || svc.spawnInProgress) return;

  console.log(`[Tunnel] safeRestart (${reason}) — tunnel unreachable${force ? " [force]" : ""}`);
  try {
    await provider.enable();
    svc.lastRestartAt = Date.now();
    console.log("[Tunnel] restart success");
  } catch (err) {
    if (!/cloudflared killed|tunnel cancelled/.test(err.message)) {
      console.log("[Tunnel] restart failed:", err.message);
    }
  }
}

async function safeRestartTailscale(reason) {
  const provider = getTunnelProvider("tailscale");
  const svc = provider.getService();
  // Ownership boundary: this attempt is the cancel-token object captured
  // before any await. Disable marks that object cancelled and leaves it in
  // place. A newer enable replaces svc.cancelToken. The manager generation
  // stays inside the manager. Recheck after settings, the manager import,
  // funnel recovery, and checkInternet. A retired attempt must not call
  // provider.enable(), including when the internet check was already waiting.
  // The manager still snapshots its generation around the status probe and
  // the queued --bg command. A running funnel is left alone. Startup uses the
  // strict probe because the cache is cold; other reasons keep the cached
  // check. A retired attempt does not log in or restart the daemon.
  const attempt = svc.cancelToken;
  const attemptOwns = () => attempt != null
    && svc.cancelToken === attempt
    && attempt.cancelled !== true;

  const settings = await getSettings();
  if (!attemptOwns() || svc.spawnInProgress) return;
  if (!settings.tailscaleEnabled) return;

  const { recoverTailscaleFunnel } = await import("@/lib/tunnel/tailscale/manager.js");
  if (!attemptOwns() || svc.spawnInProgress) return;

  const recovery = await recoverTailscaleFunnel({ strict: reason === "startup" });
  if (!attemptOwns() || svc.spawnInProgress) return;
  if (recovery.outcome === "failed") {
    console.log("[Tailscale] funnel recovery failed:", recovery.error.message);
    return;
  }
  if (recovery.outcome === "recovered") {
    svc.lastRestartAt = Date.now();
    console.log("[Tailscale] funnel re-established (daemon alive)");
    return;
  }
  if (recovery.outcome === "retired" || recovery.outcome === "running") return;

  const force = FORCE_RESTART_REASONS.test(reason);
  if (!force && Date.now() - svc.lastRestartAt < RESTART_COOLDOWN_MS) {
    console.log(`[Tailscale] degraded but cooldown active, skip (${reason})`);
    return;
  }
  if (!await checkInternet()) return;
  if (!attemptOwns() || svc.spawnInProgress) return;

  console.log(`[Tailscale] safeRestart (${reason}) — daemon not running${force ? " [force]" : ""}`);
  try {
    await provider.enable();
    svc.lastRestartAt = Date.now();
    console.log("[Tailscale] restart success");
  } catch (err) {
    console.log("[Tailscale] restart failed:", err.message);
  }
}

// ─── Watchdog: 60s tick check both services ──────────────────────────────────

function startWatchdog() {
  if (g.watchdogInterval) return;
  g.watchdogInterval = setInterval(() => {
    safeRestartTunnel("watchdog").catch(() => {});
    safeRestartTailscale("watchdog").catch(() => {});
  }, WATCHDOG_INTERVAL_MS);
  if (g.watchdogInterval.unref) g.watchdogInterval.unref();
}

// ─── Network monitor: detect IPv4 fingerprint change + sleep/wake ────────────

let warnedInterfacesUnavailable = false;

function getNetworkFingerprint() {
  let interfaces;
  try {
    interfaces = os.networkInterfaces();
  } catch (err) {
    if (!warnedInterfacesUnavailable) {
      warnedInterfacesUnavailable = true;
      console.warn(`[NetworkMonitor] interface enumeration unavailable; change detection paused (${err?.code ?? "unknown"})`);
    }
    // Restricted runtimes can deny interface enumeration. Unknown is not an
    // empty network: keep startup and reachability checks running, then retry.
    return null;
  }
  const active = [];
  for (const [name, addrs] of Object.entries(interfaces)) {
    if (!addrs) continue;
    if (VIRTUAL_IFACE_REGEX.test(name)) continue;
    for (const addr of addrs) {
      if (!addr.internal && addr.family === "IPv4") {
        active.push(`${name}:${addr.address}`);
      }
    }
  }
  return active.sort().join("|");
}

function startNetworkMonitor() {
  if (g.networkMonitorInterval) return;

  g.lastNetworkFingerprint = getNetworkFingerprint();
  g.lastWatchdogTick = Date.now();
  g.lastOnline = null;

  g.networkMonitorInterval = setInterval(async () => {
    try {
      const now = Date.now();
      const elapsed = now - g.lastWatchdogTick;
      g.lastWatchdogTick = now;

      const currentFingerprint = getNetworkFingerprint();
      const networkChanged = currentFingerprint !== null && g.lastNetworkFingerprint !== null &&
        currentFingerprint !== g.lastNetworkFingerprint;
      const wasSleep = elapsed > NETWORK_CHECK_INTERVAL_MS * 6;
      if (currentFingerprint !== null) g.lastNetworkFingerprint = currentFingerprint;

      // Real reachability check (TCP 1.1.1.1:443) — not just interface presence
      const online = await checkInternet();
      const wasOffline = g.lastOnline === false;
      g.lastOnline = online;

      if (!online) return; // no internet → idle, don't restart

      const onlineEdge = wasOffline; // offline → online transition
      if (!networkChanged && !wasSleep && !onlineEdge) return;

      // Wait for DHCP/DNS to settle before probing
      await new Promise((r) => setTimeout(r, NETWORK_SETTLE_MS));

      const reason = onlineEdge ? "online"
        : wasSleep && networkChanged ? "sleep+netchange"
        : wasSleep ? "sleep" : "netchange";
      safeRestartTunnel(reason).catch(() => {});
      safeRestartTailscale(reason).catch(() => {});
    } catch (err) {
      console.log("[NetworkMonitor] error:", err.message);
    }
  }, NETWORK_CHECK_INTERVAL_MS);

  if (g.networkMonitorInterval.unref) g.networkMonitorInterval.unref();
}

export default initializeApp;
