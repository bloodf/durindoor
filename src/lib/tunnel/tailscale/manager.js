import { randomBytes } from "node:crypto";
import { loadState, saveState } from "../shared/state.js";
import { startFunnel, stopFunnel, isTailscaleRunning, isTailscaleRunningStrict, isTailscaleLoggedIn, isTailscaleLoggedInStrict, isSystemDaemonRunning, isDaemonAlive, getActualFunnelUrl, startLogin, startDaemonWithPassword, provisionCert } from "./tailscale.js";
import { waitForHealth } from "./healthCheck.js";
import { getSettings, updateSettings } from "@/lib/localDb";
import { getCachedPassword, loadEncryptedPassword, initDbHooks } from "@/mitm/manager";
import { getAppPort } from "@/shared/constants/config";

initDbHooks(getSettings, updateSettings);

const svc = {
  cancelToken: { cancelled: false },
  spawnInProgress: false,
  lastRestartAt: 0,
  activeLocalPort: null,
};

// The live generation owns enabled-state publication and the progress flag.
// A newer enable or disable retires every older token, including a strict probe
// that has not returned yet.
let operationGeneration = 0;
let settingsWrite = Promise.resolve();
// startFunnel applies an async --bg command, while stopFunnel's reset returns
// immediately. One queue keeps a later reset behind that command, including a
// watchdog funnel recovery. A reset whose generation is no longer current is
// skipped, so stale cleanup cannot kill a newer enable. The tailscale command
// helper itself is unchanged.
let physicalMutation = Promise.resolve();

function enqueuePhysical(action) {
  const run = physicalMutation.then(() => action());
  physicalMutation = run.then(() => {}, () => {});
  return run;
}

export function getTailscaleService() { return svc; }
export function isTailscaleReconnecting() { return svc.spawnInProgress; }

function operationOwns(token) {
  return token.generation === operationGeneration && token.cancelled !== true;
}

function throwIfCancelled(token) {
  if (!operationOwns(token)) throw new Error("tailscale cancelled");
}

function beginOperation(localPort) {
  svc.cancelToken.cancelled = true;
  operationGeneration += 1;
  const token = { cancelled: false, generation: operationGeneration };
  svc.cancelToken = token;
  svc.activeLocalPort = localPort;
  svc.spawnInProgress = true;
  return token;
}

function retireCurrentOperation() {
  svc.cancelToken.cancelled = true;
  operationGeneration += 1;
  return operationGeneration;
}

// A superseded enable's finally must not clear the flag owned by the newer operation.
function releaseProgress(token) {
  if (token.generation === operationGeneration) svc.spawnInProgress = false;
}

// Settings writes are serialized and skipped when a newer decision now owns publication.
function commitDecision(decisionGeneration, patch) {
  const write = settingsWrite.then(async () => {
    if (decisionGeneration !== operationGeneration) return;
    await updateSettings(patch);
  });
  settingsWrite = write.then(() => {}, () => {});
  return write;
}

export async function enableTailscale(localPort = getAppPort()) {
  console.log(`[Tailscale] enable start (port=${localPort})`);
  const token = beginOperation(localPort);

  try {
    await loadEncryptedPassword();
    const sudoPass = getCachedPassword() || "";
    await startDaemonWithPassword(sudoPass);
    console.log("[Tailscale] daemon ready");
    throwIfCancelled(token);

    const existing = loadState();
    // Use a separate persisted identity so the relay capability is not exposed.
    const tsHostname = existing?.tailscaleHostname || `durindoor-${randomBytes(8).toString("hex")}`;
    saveState({ tailscaleHostname: tsHostname });

    const loggedIn = await isTailscaleLoggedInStrict();
    console.log(`[Tailscale] loggedIn=${loggedIn}`);
    throwIfCancelled(token);
    if (!loggedIn) {
      const loginResult = await startLogin(tsHostname);
      throwIfCancelled(token);
      if (loginResult.authUrl) {
        console.log(`[Tailscale] needs login, authUrl=${loginResult.authUrl}`);
        return { success: false, needsLogin: true, authUrl: loginResult.authUrl };
      }
      console.log("[Tailscale] login resolved alreadyLoggedIn");
    }
    throwIfCancelled(token);

    let result;
    try {
      console.log("[Tailscale] starting funnel");
      // Reset and --bg stay in one turn of the queue so disable cannot reset
      // between them and then lose to the command that follows.
      result = await enqueuePhysical(async () => {
        if (!operationOwns(token)) throw new Error("tailscale cancelled");
        stopFunnel();
        return await startFunnel(localPort);
      });
    } catch (e) {
      console.error(`[Tailscale] funnel error: ${e.message}`);
      // A newer operation owns the funnel. Do not start login or tear it down.
      if (!operationOwns(token)) throw new Error("tailscale cancelled");
      // The command may have applied before it rejected. Reset only while this
      // operation still owns the funnel.
      await enqueuePhysical(() => {
        if (!operationOwns(token)) return;
        stopFunnel();
      });
      // Daemon not logged in / not ready → auto-trigger login flow so user stays in-app
      if (/NoState|unexpected state|not logged in|Logged ?out|NeedsLogin/i.test(e.message || "")) {
        console.log("[Tailscale] retry via startLogin");
        const loginResult = await startLogin(tsHostname);
        throwIfCancelled(token);
        if (loginResult.authUrl) return { success: false, needsLogin: true, authUrl: loginResult.authUrl };
      }
      throw e;
    }
    throwIfCancelled(token);

    if (result.funnelNotEnabled) {
      console.log(`[Tailscale] funnel not enabled, enableUrl=${result.enableUrl}`);
      return { success: false, funnelNotEnabled: true, enableUrl: result.enableUrl };
    }

    // Strict probe: bypass cache so we don't false-negative on first invocation.
    // Re-check ownership before any teardown or enabled-state write.
    const loggedInNow = await isTailscaleLoggedInStrict();
    throwIfCancelled(token);
    const runningNow = loggedInNow ? await isTailscaleRunningStrict() : false;
    throwIfCancelled(token);
    if (!loggedInNow || !runningNow) {
      console.error("[Tailscale] strict probe failed (device removed?)");
      await enqueuePhysical(() => {
        if (!operationOwns(token)) return;
        stopFunnel();
      });
      return { success: false, error: "Tailscale not connected. Device may have been removed. Please re-login." };
    }

    await commitDecision(token.generation, { tailscaleEnabled: true, tailscaleUrl: result.tunnelUrl });
    throwIfCancelled(token);
    console.log(`[Tailscale] funnel up: ${result.tunnelUrl}`);

    // Provision TLS cert so Funnel can serve HTTPS (non-fatal if fails)
    const hostname = new URL(result.tunnelUrl).hostname;
    await provisionCert(hostname);

    // Verify funnel serves /api/health — timeout is non-fatal (DNS may still be propagating)
    let reachableNow = false;
    try {
      await waitForHealth(result.tunnelUrl, token);
      reachableNow = true;
    } catch (he) {
      if (!operationOwns(token)) throw new Error("tailscale cancelled");
      if (!he.message.startsWith("Health check timeout")) throw he;
      console.warn(`[Tailscale] health check timed out, will retry via watchdog`);
    }
    throwIfCancelled(token);
    console.log(`[Tailscale] enable success (reachable=${reachableNow})`);
    return { success: true, tunnelUrl: result.tunnelUrl };
  } catch (e) {
    console.error(`[Tailscale] enable error: ${e.message}`);
    throw e;
  } finally {
    releaseProgress(token);
  }
}

export async function disableTailscale() {
  console.log("[Tailscale] disable");
  // Retire every in-flight enable so a late probe cannot republish enabled.
  const decision = retireCurrentOperation();
  // Wait until any --bg command already in the queue has applied, then reset.
  // Skip the reset when a newer enable now owns that generation.
  const stopped = enqueuePhysical(() => {
    if (decision !== operationGeneration) return;
    stopFunnel();
  });
  await commitDecision(decision, { tailscaleEnabled: false, tailscaleUrl: "" });
  // A newer enable that started during the settings write owns the progress flag.
  if (decision === operationGeneration) svc.spawnInProgress = false;
  await stopped;
  return { success: true };
}

// Funnel-only recovery for the watchdog. The generation and cancel token are
// captured before the status probe, so a disable or newer enable during that
// probe does not start a command. The --bg start shares the physical queue: a
// later disable reset waits until this attempt settles, and a stale attempt
// does not stop a newer funnel or publish enabled state. Login and the daemon
// stay as they are.
export async function recoverTailscaleFunnel({ strict = false } = {}) {
  const generation = operationGeneration;
  const cancelToken = svc.cancelToken;
  const owns = () => generation === operationGeneration && cancelToken.cancelled !== true;

  const running = strict ? await isTailscaleRunningStrict() : await isTailscaleRunning();
  if (!owns()) return { outcome: "retired" };
  if (running) return { outcome: "running" };
  if (!isDaemonAlive() || !svc.activeLocalPort) return { outcome: "unavailable" };

  try {
    await enqueuePhysical(async () => {
      if (!owns()) return;
      await startFunnel(svc.activeLocalPort);
    });
  } catch (error) {
    return { outcome: "failed", error };
  }
  if (!owns()) return { outcome: "retired" };
  return { outcome: "recovered" };
}

export async function getTailscaleStatus() {
  const settings = await getSettings();
  const settingsEnabled = settings.tailscaleEnabled === true;
  const tunnelUrl = settings.tailscaleUrl || "";
  // Skip probes entirely when disabled; check login before running (device removed = not logged in)
  const loggedIn = settingsEnabled ? isTailscaleLoggedIn() : false;
  const running = loggedIn ? isTailscaleRunning() : false;
  // Detect an externally managed Tailscale daemon that already serves a
  // system-socket Funnel. The app cannot manage it, but it does meet the
  // user's intent of exposing the endpoint, so expose it as
  // systemTailscale for the UI to show.
  const systemTailscale = !running && isSystemDaemonRunning()
    ? {
        running: true,
        // Derive the funnel URL live from the tailscale CLI (authoritative and
        // always current — includes the funnel port fronting our server). Fall
        // back to a persisted http(s) URL only if the CLI can't resolve one.
        tunnelUrl: getActualFunnelUrl(process.env.PORT)
          || (settings.tailscaleUrl && settings.tailscaleUrl.startsWith("http") ? settings.tailscaleUrl : null),
      }
    : null;
  return {
    enabled: settingsEnabled && running,
    settingsEnabled,
    tunnelUrl,
    running,
    loggedIn,
    systemTailscale,
  };
}
