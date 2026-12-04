/**
 * Authenticated MITM health probing, extracted from manager.
 * Bare-Node CommonJS boundary: require/module.exports, no ESM loader or bundler.
 *
 * createHealthProbe(options) requires net (createServer), https (request), crypto
 * (randomBytes, createHmac, timingSafeEqual), getProcessStartIdentity(pid),
 * publicPort and internalPort. Supply Node-compatible dependencies; no defaults
 * load OS/network APIs. Properties are read at operation/attempt time, so getters
 * and replacement properties keep manager mocks live across require reloads.
 * Timers and Date use global APIs. Returns checkLoopbackPortFree(port),
 * pollMitmHealth(timeoutMs, port = publicPort, expectedNonce = null), and
 * bindAuthenticatedProcessIdentity(pid, nonce, port = internalPort).
 * Authentication uses a fresh 32-byte challenge and SHA-256 HMAC, with bounded
 * response size, 500ms attempt deadlines, and a caller-defined total deadline.
 */
"use strict";

function createHealthProbe(options) {
  function checkLoopbackPortFree(port) {
    return new Promise((resolve) => {
      const tester = options.net.createServer();
      tester.once("error", (err) => {
        if (err.code === "EADDRINUSE") resolve("in-use");else
        resolve("no-permission");
      });
      tester.once("listening", () => {tester.close(() => resolve("free"));});
      tester.listen(port, "127.0.0.1");
    });
  }

  function pollMitmHealth(timeoutMs, port = options.publicPort, expectedNonce = null) {
    return new Promise((resolve) => {
      const deadline = Date.now() + timeoutMs;
      let settled = false;
      const finish = (value) => {
        if (settled) return;
        settled = true;
        resolve(value);
      };
      const check = () => {
        const remaining = deadline - Date.now();
        if (remaining <= 0) {
          finish(null);
          return;
        }
        let attemptComplete = false;
        let wallTimer = null;
        const challenge = expectedNonce ? options.crypto.randomBytes(32).toString("hex") : null;
        const retry = () => {
          if (attemptComplete || settled) return;
          attemptComplete = true;
          if (wallTimer) clearTimeout(wallTimer);
          if (Date.now() < deadline) setTimeout(check, Math.min(100, Math.max(1, deadline - Date.now())));else
          finish(null);
        };
        const req = options.https.request(
          {
            hostname: "127.0.0.1",
            port,
            path: "/_mitm_health",
            method: "GET",
            rejectUnauthorized: false,
            headers: challenge ? { "x-durindoor-mitm-challenge": challenge } : {}
          },
          (res) => {
            let body = "";
            res.on("data", (d) => {
              body += d;
              if (body.length > 4096) req.destroy(new Error("MITM health response too large"));
            });
            res.on("end", () => {
              if (attemptComplete || settled) return;
              attemptComplete = true;
              if (wallTimer) clearTimeout(wallTimer);
              try {
                const json = JSON.parse(body);
                let proofMatches = expectedNonce == null;
                if (expectedNonce != null && /^[a-f0-9]{64}$/.test(json.proof || "")) {
                  const expectedProof = options.crypto.createHmac("sha256", expectedNonce).update(challenge).digest("hex");
                  proofMatches = options.crypto.timingSafeEqual(Buffer.from(json.proof), Buffer.from(expectedProof));
                }
                finish(json.ok === true && proofMatches ?
                { ok: true, pid: json.pid || null } :
                null);
              } catch {finish(null);}
            });
            res.on("error", retry);
          }
        );
        req.setTimeout?.(Math.min(500, remaining), () => {
          req.destroy?.(Object.assign(new Error("MITM health request timed out"), { code: "ETIMEDOUT" }));
          retry();
        });
        req.on("error", retry);
        wallTimer = setTimeout(() => {
          req.destroy?.(Object.assign(new Error("MITM health attempt deadline exceeded"), { code: "ETIMEDOUT" }));
          retry();
        }, Math.min(500, remaining));
        req.end();
      };
      check();
    });
  }

  async function bindAuthenticatedProcessIdentity(pid, nonce, port = options.internalPort) {
    const startIdentity = options.getProcessStartIdentity(pid);
    if (!startIdentity) return null;
    const confirmation = await pollMitmHealth(1500, port, nonce);
    if (confirmation?.pid !== pid || options.getProcessStartIdentity(pid) !== startIdentity) return null;
    return startIdentity;
  }

  return { checkLoopbackPortFree, pollMitmHealth, bindAuthenticatedProcessIdentity };
}

module.exports = { createHealthProbe };
