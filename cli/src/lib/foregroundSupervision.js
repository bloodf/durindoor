"use strict";

/** Attached foreground policy. Failure retains the child and a referenced retry
 * timer; no ownership files are removed here. Only the manager cleans redirects.
 */
function superviseForeground({ process, console, spawnWorker, nonce, verifyIdentity,
  cleanup, hasOwnership, acceptsHandoff, ownsWorker, recoveryOnly = false }) {
  let child;
  let identity;
  let dead = true;
  let busy = false;
  let finished = false;
  let recoveryUsed = recoveryOnly;
  let status = recoveryOnly ? 1 : 0;
  // Retain the launcher even when its worker is dead and recovery failed.
  const retryHandle = setInterval(() => {}, 60_000);
  const pending = (error) => {
    status = 1;
    process.exitCode = 1;
    console.error(`Foreground recovery pending: ${error.message}; retained state, signal launcher to retry cleanup.`);
  };
  const finish = () => {
    finished = true;
    clearInterval(retryHandle);
    process.exit(status);
  };
  async function shutdown(intentional = true) {
    if (busy || finished || stopping) return;
    busy = true;
    if (!intentional) status = 1;
    try {
      if (dead) {
        if (!hasOwnership()) { finish(); return; }
        if (recoveryUsed) throw new Error("Cleanup-only recovery worker is unavailable; no further worker will be started");
        recoveryUsed = true;
        status = 1;
        console.error("Starting ONE identity-verified cleanup-only recovery worker; inference admission is disabled.");
        launch(true);
      }
      await verifyIdentity(child, identity);
      if (dead) throw new Error("Worker exited during identity verification");
      if (!cleanup()) throw new Error("Manager-authenticated redirect cleanup could not be confirmed");
      // Reuse the canonical scanner immediately before signalling. Never signal
      // a process group: only this still-live, installation-verified child PID.
      if (dead) { finish(); return; }
      if (!ownsWorker(child.pid)) throw new Error("Worker PID ownership could not be verified");
      if (dead) { finish(); return; }
      // Completion is reported by close, after the worker actually stops.
      stopping = true;
      try { process.kill(child.pid, "SIGTERM"); } catch (error) { stopping = false; throw error; }
    } catch (error) {
      pending(error);
    } finally {
      busy = false;
    }
  }
  let stopping = false;
  function launch(cleanupOnly) {
    identity = nonce();
    try {
      child = spawnWorker(identity, cleanupOnly);
      dead = false;
      const worker = child;
      child.on("error", (error) => {
        if (finished || child !== worker) return;
        dead = true;
        pending(error);
        if (!busy) void shutdown(false);
      });
      child.on("close", (code, signal) => {
        if (finished || child !== worker) return;
        dead = true;
        if (finished) return;
        if (stopping) { finish(); return; }
        const handoff = !signal && acceptsHandoff(code);
        if (!handoff) { status = 1; process.exitCode = 1; }
        if (!busy) void shutdown(handoff);
      });
    } catch (error) {
      dead = true;
      pending(error);
      if (!busy) void shutdown(false);
    }
  }
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => void shutdown());
  launch(recoveryOnly);
  if (recoveryOnly) {
    console.error("Starting ONE cleanup-only recovery worker; inference admission is disabled.");
    void shutdown(false);
  }
  return { shutdown, get child() { return child; } };
}

/** Preloaded only for the existing owner-aware recovery worker. Gate before
 * application dispatch, allowing health/manager cleanup and rejecting all other
 * requests and upgrades. The normal manager's authentication remains in force.
 */
function installCleanupOnlyGate(http) {
  const emit = http.Server.prototype.emit;
  http.Server.prototype.emit = function (event, req, res, ...rest) {
    if (event === "request" && !(
      (req.method === "GET" && req.url === "/api/health") ||
      (req.method === "DELETE" && req.url === "/api/cli-tools/antigravity-mitm")
    )) {
      res.writeHead(503, { "content-type": "text/plain" });
      res.end("Cleanup-only recovery worker; inference disabled");
      return true;
    }
    if (event === "upgrade" || event === "connect") { res.destroy(); return true; }
    return emit.call(this, event, req, res, ...rest);
  };
}
if (process.env.DURINDOOR_FOREGROUND_CLEANUP_ONLY === "1") installCleanupOnlyGate(require("http"));
module.exports = { superviseForeground, installCleanupOnlyGate };
