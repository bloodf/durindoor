"use strict";

const crypto = require("crypto");
const { isFunction, isObject, isString } = require("./src/shared/utils/typeChecks.cjs");
const { WebSocketServer } = require("ws");
const { denyIsolatedUpgrade } = require("./web-login-host-boundary.cjs");
const {
  extractRealtimeBrowserContext, extractRealtimeKey, isRealtimePath, loopbackAuthUrl,
  loopbackChatUrl, loopbackNativeRealtimeUrl, modelFromUrl, probeApiKey, selectProtocol,
  REALTIME_HOST_HEADER
} = require("./src/shared/utils/wsHandshake");
// Operator proof for the native realtime control route (#2767). This socket
// runs under plain Node, so it signs with the SAME helper the Next route
// verifies with — one implementation, one secret, no local re-derivation.
const { createRealtimeOperatorProof } = require("./src/mitm/controlProof.js");
const { createRealtimeSession, publicSession: publicRealtimeSession } = require("./open-sse/handlers/realtimeCore");
const { createNativeRealtimeRelay } = require("./open-sse/handlers/nativeRealtimeRelay");
const { consumeNativeRealtimeHandoff } = require("./open-sse/handlers/nativeRealtimeHandoff.cjs");
const { MAX_REALTIME_FRAME_BYTES, MAX_REALTIME_PREAUTH_BYTES, MAX_REALTIME_PREAUTH_FRAMES } = require("./src/shared/utils/realtimeConfig");

const REALTIME_DISPATCHER = Symbol.for("durindoor.realtimeDispatcher");
const MINIMAX_NATIVE_PATH = /^\/v1\/native\/minimax(?:-cn)?\//;
const realtimeWss = new WebSocketServer({ noServer: true, maxPayload: MAX_REALTIME_FRAME_BYTES, handleProtocols: selectProtocol });

/**
 * Duck-type check: does `value` look like a real `http.Server`? We gate the
 * realtime dispatcher on this so a handler-shaped object returned by a wrapper
 * shim (e.g. the standalone owner-aware handler path) never has `.listeners()`
 * scheduled on it.
 */
function isHttpServer(value) {
  return !!value && isFunction(
    value.on) && isFunction(
    value.listeners) && isFunction(
    value.removeAllListeners);
}

/**
 * Make a freshly-created `http.Server` own the realtime WebSocket upgrade path.
 *
 * Next 16 always installs its own `server.on('upgrade', ...)` listener during
 * standalone boot (node_modules/next/dist/server/lib/start-server.js:~252).
 * Rather than racing that listener — which would double-handle upgrades and
 * risk dropping either realtime sockets or Next-internal ones — we:
 *
 *   1. Defer one tick so Next's listener has registered (sync IIFE + tick).
 *   2. Snapshot every currently-registered `upgrade` listener (Next's, in order).
 *   3. `removeAllListeners('upgrade')` so none of them fire directly.
 *   4. Install exactly ONE dispatcher:
 *        - `/v1/realtime`   → {@link handleRealtimeUpgrade} (handled once).
 *        - every other path → the snapshotted Next listener(s), called in
 *          registration order, each with the ORIGINAL `(req, socket, head)`
 *          arguments so identity-bound handlers stay intact.
 *
 * Guards: runs at most once per server (Symbol marker); on dispatcher throw the
 * socket is destroyed so a half-open connection never lingers.
 *
 * @param {import("http").Server} server
 * @param {{ dashboardPort?: number }} [opts]
 */
function installRealtimeUpgradeDispatcher(server, { dashboardPort, relayFactory = createNativeRealtimeRelay } = {}) {
  // Duck-type guard BEFORE stamping the marker: a handler-shaped object (the
  // createOwnerAwareHandler shim returns a function, and tests pass bare
  // `{ handler }` objects) must be a no-op rather than scheduling `.listeners()`
  // on a value that cannot speak the Server API.
  if (!isHttpServer(server) || server[REALTIME_DISPATCHER]) return server;
  server[REALTIME_DISPATCHER] = true;
  const port = Number(dashboardPort) || Number(process.env.PORT || 20128);

  const rewire = () => {
    if (!server[REALTIME_DISPATCHER]) return; // unwound (e.g. test teardown)
    const nextListeners = server.listeners("upgrade").slice();
    server.removeAllListeners("upgrade");
    server.on("upgrade", (req, socket, head) => {
      try {
        if (denyIsolatedUpgrade(req, socket)) return;
        if (isRealtimePath(req.url)) {
          handleRealtimeUpgrade(req, socket, head, { port, relayFactory });
          return;
        }
        for (const listener of nextListeners) {
          listener.call(server, req, socket, head);
        }
      } catch (error) {
        try {socket.destroy();} catch {/* already closed */}
        process.stderr.write(`[custom-server] upgrade dispatcher failed: ${error?.message || error}\n`);
      }
    });
  };

  // Defer so Next (which registers its upgrade listener synchronously during
  // startServer, immediately after createServer returns) is in the snapshot.
  if (isFunction(queueMicrotask)) queueMicrotask(rewire);else
  process.nextTick(rewire);
  return server;
}

/**
 * Handle one realtime upgrade: handshake, auth probe, then event loop.
 * Auth is finalized AFTER upgrade so a rejected key maps to ws close 4001.
 */
function handleRealtimeUpgrade(req, socket, head, { port, relayFactory = createNativeRealtimeRelay } = {}) {
  realtimeWss.handleUpgrade(req, socket, head, async (ws) => {
    const setupAbort = new AbortController();
    // Clients frequently fire `session.update` / `conversation.item.create`
    // immediately on `open` — well before our async auth probe resolves.
    // Attach a message listener RIGHT NOW and queue frames so nothing is
    // dropped during the handshake window; drain in order once setup is done.
    const queue = [];
    let queuedBytes = 0;
    let ready = false;
    let rt = null;
    let closed = false;
    let resolveFirstFrame;
    const firstFrame = new Promise((resolve) => { resolveFirstFrame = resolve; });
    // Single queue serializes EVERY frame — queued (pre-auth) and live
    // (post-auth) — so `conversation.item.create` always resolves before a
    // following `response.create`, and two `response.create`s can never both
    // pass the `inFlight` gate. Async native authorization makes live frames
    // retain input too, so account for its backlog before scheduling it.
    const processingQueue = [];
    let processing = false;
    let processingBytes = 0;
    let activeProcessingBytes = 0;
    const clearProcessingQueue = () => {
      processingQueue.length = 0;
      processingBytes = activeProcessingBytes;
    };
    const drainProcessingQueue = async () => {
      processing = true;
      while (processingQueue.length) {
        const frame = processingQueue.shift();
        activeProcessingBytes = frame.bytes;
        try {
          if (!closed && rt) await rt.handleClientEvent(frame.data, frame.isBinary);
        } catch (error) {
          process.stderr.write(`[custom-server] realtime event failed: ${error?.message || error}\n`);
        } finally {
          processingBytes -= frame.bytes;
          activeProcessingBytes = 0;
        }
      }
      processing = false;
    };
    const enqueue = (data, isBinary = false) => {
      if (closed) return;
      const bytes = Buffer.isBuffer(data) ? data.length : Buffer.byteLength(data);
      if (bytes > MAX_REALTIME_FRAME_BYTES || processingQueue.length + (processing ? 1 : 0) >= MAX_REALTIME_PREAUTH_FRAMES || processingBytes + bytes > MAX_REALTIME_PREAUTH_BYTES) {
        closed = true;
        clearProcessingQueue();
        if (rt) rt.dispose();
        try {ws.close(1009, "realtime processing buffer exceeded");} catch {/* socket gone */}
        return;
      }
      processingBytes += bytes;
      processingQueue.push({ data, isBinary, bytes });
      if (!processing) void drainProcessingQueue();
    };
    const hold = (data, isBinary) => {
      const bytes = Buffer.isBuffer(data) ? data.length : Buffer.byteLength(data);
      if (queue.length >= MAX_REALTIME_PREAUTH_FRAMES || queuedBytes + bytes > MAX_REALTIME_PREAUTH_BYTES) {
        closed = true;
        queue.length = 0;
        queuedBytes = 0;
        try {ws.close(1009, "realtime pre-auth buffer exceeded");} catch {/* socket gone */}
        return;
      }
      queuedBytes += bytes;
      queue.push({ data, isBinary });
      resolveFirstFrame?.(queue[0]);
    };
    ws.on("message", (data, isBinary) => {
      if (closed) return;
      if (!ready || !rt) return hold(data, isBinary);
      if (queue.length) {
        const held = queue.splice(0);
        queuedBytes = 0;
        for (const frame of held) {
          if (closed) break;
          if (!frame.isBinary || rt.native) enqueue(frame.data, frame.isBinary);
        }
      }
      if (!closed && (!isBinary || rt.native)) enqueue(data, isBinary);
    });
    ws.on("close", () => {
      closed = true;
      setupAbort.abort();
      queue.length = 0;
      queuedBytes = 0;
      clearProcessingQueue();
      if (rt) void Promise.resolve(rt.dispose()).catch((error) => process.stderr.write(`[custom-server] realtime usage settlement failed: ${error?.message || error}\n`));
    });
    ws.on("error", (error) => {
      // Covers frame-oversize (ws emits error then closes 1009), protocol
      // violations, and socket errors. `maxPayload` oversize trips here first;
      // the subsequent `close` also runs the same cleanup — both are safe /
      // idempotent. Mark closed + drain the queue HERE too: if the close event
      // is delayed or absent, this stops setup/session creation from continuing
      // on a dead socket and drops frames held across the auth window. Never
      // close or send from here: the ws stack already initiates the close with
      // the correct code (e.g. 1009), and a duplicate close/send can throw.
      closed = true;
      setupAbort.abort();
      queue.length = 0;
      queuedBytes = 0;
      clearProcessingQueue();
      process.stderr.write(`[custom-server] realtime socket error: ${error?.message || error}\n`);
      if (rt) void Promise.resolve(rt.dispose()).catch((cause) => process.stderr.write(`[custom-server] realtime usage settlement failed: ${cause?.message || cause}\n`));
    });

    try {
      // Upgrades bypass the HTTP peer wrapper. Carry remote classification over
      // every loopback hop using the wrapper's existing proxy convention.
      const peerIp = socket.remoteAddress || "";
      const remotePeer = !["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(peerIp) ||
        Boolean(req.headers?.["x-forwarded-for"] || req.headers?.["x-real-ip"]);
      const peerHeaders = remotePeer ? { "x-forwarded-for": "0.0.0.0" } : {};
      // Browser context of the upgrade (#2812). A page cannot forge `Origin`
      // or `Host` on a WebSocket handshake, so they describe the page that
      // opened this socket — the only evidence of a cross-origin page once the
      // request is replayed over loopback. They travel with EVERY hop below
      // (auth probe, native control, the later authorizeModel callback and the
      // Chat fallback) so the Next policy judges the original request instead
      // of a reconstructed loopback request whose missing context would read
      // as authority.
      const browser = extractRealtimeBrowserContext(req);
      const browserHeaders = {
        ...(browser.origin ? { Origin: browser.origin } : null),
        ...(browser.host ? { [REALTIME_HOST_HEADER]: browser.host } : null)
      };
      const { key } = extractRealtimeKey(req);
      const cliToken = isString(req.headers?.["x-9r-cli-token"]) ?
      req.headers["x-9r-cli-token"] :
      null;
      const auth = await probeApiKey({ key, cliToken, remotePeer, origin: browser.origin, host: browser.host, authUrl: loopbackAuthUrl(port) });
      if (closed) return;
      if (!auth.ok) {
        queue.length = 0; // discard anything the optimistic client already sent
        // 401 is a rejected credential, 403 is a refused browser context
        // (foreign Origin or non-loopback Host without a credential). Both are
        // the caller's problem, never a server fault.
        const credentialFailure = auth.status === 401 || auth.status === 403;
        const code = credentialFailure ? 4001 : 1011;
        const errType = credentialFailure ? "invalid_request_error" : "server_error";
        const errCode = auth.status === 403 ? "cross_origin_denied" : credentialFailure ? "invalid_api_key" : "auth_probe_failed";
        const errMsg = credentialFailure ?
        auth.reason || "Unauthorized" :
        "Realtime auth probe unavailable; retry shortly";
        try {
          ws.send(JSON.stringify({
            type: "error",
            event_id: `evt_${crypto.randomUUID()}`,
            error: { type: errType, code: errCode, message: errMsg }
          }));
        } catch {/* socket may already be gone */}
        ws.close(code, credentialFailure ? auth.reason || "Unauthorized" : "auth probe failed");
        return;
      }

      const requestedModel = modelFromUrl(req.url);
      const nativeUrl = new URL(req.url, "http://localhost");
      const basePath = process.env.DURINDOOR_BASE_PATH || "";
      const nativePath = (basePath && nativeUrl.pathname.startsWith(`${basePath}/`) ? nativeUrl.pathname.slice(basePath.length) : nativeUrl.pathname).replace(/\/$/, "");
      let nativeModel = requestedModel || "openai/gpt-4o-mini";
      if (nativePath === "/v1/native/gemini/live") {
        const first = queue[0] || await Promise.race([firstFrame, new Promise((resolve) => setTimeout(() => resolve(null), 10_000)), new Promise((resolve) => setupAbort.signal.addEventListener("abort", () => resolve(null), { once: true }))]);
        if (!first || first.isBinary) { ws.close(1007, "invalid Gemini Live setup"); return; }
        let setup;
        try { setup = JSON.parse(first.data.toString()); } catch { ws.close(1007, "invalid Gemini Live setup"); return; }
        if (Object.keys(setup).length !== 1 || !setup.setup || !isObject(setup.setup) || Array.isArray(setup.setup) || !isString(setup.setup.model) || !setup.setup.model.startsWith("models/")) {
          ws.close(1007, "invalid Gemini Live setup"); return;
        }
        const setupModel = `gemini/${setup.setup.model.slice(7)}`;
        if (requestedModel && requestedModel !== setupModel) { ws.close(4001, "native realtime model access denied"); return; }
        nativeModel = setupModel;
      }
      const connectionId = isString(req.headers?.["x-connection-id"]) ? req.headers["x-connection-id"] : isString(req.headers?.["x-9router-connection-id"]) ? req.headers["x-9router-connection-id"] : undefined;
      const operatorExpiresAt = Date.now() + 5_000;
      const nativeRequest = await fetch(loopbackNativeRealtimeUrl(port), {
        method: "POST",
        signal: AbortSignal.any([setupAbort.signal, AbortSignal.timeout(10_000)]),
        // The browser context travels with the native control hop too, so the
        // Next policy sees the same page it saw on the auth probe instead of a
        // context-free request. The client key is presented BOTH as the native
        // route's own `x-9r-realtime-client-key` and as `Authorization`, and the
        // operator token rides along, so every hop judges the same credential
        // the probe already validated.
        headers: { "content-type": "application/json", ...peerHeaders, ...browserHeaders, ...(key ? { "x-9r-realtime-client-key": key } : null), ...(key ? { Authorization: `Bearer ${key}` } : null), ...(cliToken ? { "x-9r-cli-token": cliToken } : null), ...(auth.operator ? { "x-9r-realtime-operator-proof": createRealtimeOperatorProof({ model: nativeModel, path: nativePath, expiresAt: operatorExpiresAt }) } : null) },
        body: JSON.stringify({ model: nativeModel, path: nativePath, operatorExpiresAt, query: [...nativeUrl.searchParams], ...(connectionId ? { connectionId } : null) })
      });
      if (nativeRequest.status === 200) {
        const { handoffId } = await nativeRequest.json();
        const native = consumeNativeRealtimeHandoff(handoffId);
        if (!native) throw new Error("Native realtime handoff unavailable");
        const authorizeModel = async (value) => {
          const expiresAt = Date.now() + 5000;
          // A later callback must not be able to lose the browser context: the
          // model-authorization hop re-sends the same Origin/Host as the
          // initial handoff, so a policy change between the two hops cannot
          // widen what the first hop refused.
          const checked = await fetch(loopbackNativeRealtimeUrl(port), {
            method: "POST", signal: AbortSignal.timeout(5000),
            headers: { "content-type": "application/json", ...peerHeaders, ...browserHeaders, ...(key ? { "x-9r-realtime-client-key": key } : null), ...(key ? { Authorization: `Bearer ${key}` } : null), ...(cliToken ? { "x-9r-cli-token": cliToken } : null), ...(auth.operator ? { "x-9r-realtime-operator-proof": createRealtimeOperatorProof({ model: nativeModel, path: nativePath, expiresAt }) } : null) },
            body: JSON.stringify({ model: nativeModel, path: nativePath, operatorExpiresAt: expiresAt, authorizeModel: value, ...(connectionId ? { connectionId } : null) })
          });
          if (checked.status !== 204) throw new Error("Native realtime model access denied");
        };
        // MiniMax voice ownership (#2814): the app-side frame callback travels
        // in-process with the handoff. A MiniMax native path always requires
        // it, so a handoff missing the callback fails closed in the relay. The
        // relay hands the callback its live cancellation signal.
        const requireClientFrameAuthorization = native.requireClientFrameAuthorization === true || MINIMAX_NATIVE_PATH.test(nativePath);
        rt = await relayFactory({ client: ws, wsUrl: native.wsUrl, authorization: native.authorization, queryAuthParameter: native.queryAuthParameter, proxy: native.proxy, authorizeModel, binaryAudio: native.binaryAudio, geminiLive: native.geminiLive, pinnedModel: native.pinnedModel, onProviderEvent: native.onProviderEvent, onProviderClose: native.onProviderClose, signal: setupAbort.signal, authorizeClientFrame: native.authorizeClientFrame || null, requireClientFrameAuthorization });
        rt.opened.catch(() => {});
        if (closed) {
          rt.dispose();
          await rt.opened.catch(() => {});
          return;
        }
        rt.native = true;
        await rt.opened;
        if (closed) {
          rt.dispose();
          return;
        }
        if (native.sessionType === "transcription") await rt.handleClientEvent(JSON.stringify({ type: "session.update", session: { type: "transcription", audio: { input: { transcription: { model: native.transcriptionModel }, turn_detection: null } } } }));
        ready = true;
        if (queue.length) {
          const held = queue.splice(0);
          queuedBytes = 0;
          for (const frame of held) {
            if (closed) break;
            enqueue(frame.data, frame.isBinary);
          }
        }
        return;
      }
      if (nativeRequest.status !== 204) {
        queue.length = 0;
        queuedBytes = 0;
        ws.close(nativeRequest.status === 401 || nativeRequest.status === 403 ? 4001 : 1011, "native realtime unavailable");
        return;
      }
      const session = { id: `sess_${crypto.randomUUID()}`, model: nativeModel, instructions: "", modalities: ["text"], temperature: undefined, maxOutputTokens: undefined, items: [] };
      // The Chat fallback is the provider-spend path, so it carries the same
      // browser context and the same credentials as the auth probe. The guard
      // therefore applies the identical public-LLM rule to the fallback that
      // it applies to an ordinary `POST /api/v1/chat/completions`.
      const headers = { ...peerHeaders, ...browserHeaders, ...(key ? { Authorization: `Bearer ${key}` } : null), ...(cliToken ? { "x-9r-cli-token": cliToken } : null) };
      const chat = async ({ body, headers: h, signal }) => fetch(loopbackChatUrl(port), { method: "POST", headers: { "content-type": "application/json", ...h }, body: JSON.stringify(body), signal });
      rt = createRealtimeSession({ ws, session, chat, headers });
      ws.send(JSON.stringify({ type: "session.created", event_id: `evt_${crypto.randomUUID()}`, session: publicRealtimeSession(session) }));
      ready = true;
      if (queue.length) {
        const held = queue.splice(0);
        queuedBytes = 0;
        for (const frame of held) {
          if (closed) break;
          if (!frame.isBinary) enqueue(frame.data);
        }
      }
    } catch (error) {
      if (closed || setupAbort.signal.aborted) return;
      try {ws.close(1011, "internal error");} catch {/* ignore */}
      process.stderr.write(`[custom-server] realtime setup failed: ${error?.message || error}\n`);
    }
  });
}


module.exports = { REALTIME_DISPATCHER, handleRealtimeUpgrade, installRealtimeUpgradeDispatcher, isHttpServer };
