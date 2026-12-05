// Boot-time guard: the dashboard/API server binds loopback by default
// (`scripts/next-owner-server.cjs` falls back to `127.0.0.1`), but an
// operator can set `HOSTNAME=0.0.0.0` (or any LAN/WAN address) to expose it
// deliberately. When they do, and `requireApiKey` is off, the anonymous
// `/v1` LLM proxy is reachable from every interface the host has. This never
// blocks boot — a reverse proxy in front of DurinDoor may already enforce
// its own authentication — it only logs a loud warning so the operator
// notices the exposure instead of discovering it from unexplained usage.
//
// Ported from OmniRoute's nonLoopbackApiKeyGuard.ts (#13820), adapted to the
// fork's settings-backed `requireApiKey` flag (DB, not env) and its
// loopback-by-default bind host (env `HOSTNAME`, not `HOST`).
//
// The flag is read live from the settings store while the gateway boots, and
// the read waits for the database adapter to finish initializing, so a cold
// start reports the exposure instead of skipping the check.

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "::1", "localhost", "::ffff:127.0.0.1"]);

import listenConfig from "./listenConfig.cjs";

export const { DEFAULT_SERVER_HOST } = listenConfig;

function isLoopbackHost(host) {
  return LOOPBACK_HOSTS.has(String(host).trim().toLowerCase());
}

/**
 * Host the dashboard/API server (serves `/v1` inference) is bound to.
 * Mirrors `scripts/next-owner-server.cjs`'s own resolution so the warning
 * never names an interface the server is not actually on.
 */
export function resolveServerHost() {
  return listenConfig.resolveListenConfig().host;
}

/**
 * Logs a warning when `host` resolves to a non-loopback interface while
 * `requireApiKey` is off. Never throws and never blocks startup.
 */
export function warnIfNonLoopbackWithoutApiKey(serverLabel, host, requireApiKey) {
  if (isLoopbackHost(host)) return;
  if (requireApiKey === true) return;

  console.warn(
    `[startup] ${serverLabel} is bound to non-loopback host "${host}" while ` +
      "requireApiKey is disabled — this exposes the anonymous /v1 proxy to " +
      "every reachable network interface. Enable \"Require API key\" in " +
      "dashboard settings, or bind back to 127.0.0.1 (unset HOSTNAME), " +
      "unless a reverse proxy in front of this instance already enforces " +
      "its own authentication."
  );
}

/**
 * Warn when the dashboard/API server that answers `/v1` inference is
 * reachable off-box without an API key. Dynamic import: settingsRepo pulls
 * in the sqlite adapter, which is Node-only and must not be reachable from
 * the edge bundle at parse time (see src/instrumentation.js).
 *
 * The flag is read through the repository's async API, never its sync
 * variant. The sync read goes straight to the sqlite adapter and throws
 * "[DB] adapter not initialized" while that adapter is still opening. Boot
 * tasks run concurrently, so on a cold start the sync read raced the
 * adapter initialization and the exposure check was skipped exactly when a
 * fresh install was most likely to be exposed. Awaiting `getSettings()`
 * waits for that same adapter initialization instead of failing on it, and
 * still yields the live stored value.
 *
 * Fails open: a settings read that cannot be satisfied at all logs the
 * "exposure check skipped" diagnostic and returns without warning. The
 * caller does not await this promise, so neither the warning nor the
 * adapter initialization delays startup.
 */
export async function warnIfInferenceServerExposed() {
  let requireApiKey = false;
  try {
    const { getSettings } = await import("@/lib/db/repos/settingsRepo.js");
    const settings = await getSettings();
    requireApiKey = settings?.requireApiKey === true;
  } catch (error) {
    console.log(`[startup] exposure check skipped: ${error?.message || error}`);
    return;
  }
  warnIfNonLoopbackWithoutApiKey(
    "Dashboard/API server (serves /v1 inference)",
    resolveServerHost(),
    requireApiKey
  );
}
