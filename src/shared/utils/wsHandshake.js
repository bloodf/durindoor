/**
 * WebSocket handshake helpers for the OpenAI-Realtime-shaped bridge.
 *
 * Plain-Node safe (CommonJS only): this module is `require`d by
 * `custom-server.js` (the production entrypoint) which runs under bare Node
 * where the `@/` and `open-sse/` import aliases DO NOT resolve. Keep this file
 * dependency-free (Node globals only) so it can be required from the server
 * wrapper without a bundler — including from `.next/standalone/custom-server.js`
 * after `scripts/build-app.mjs` copies it into the standalone root.
 *
 * Auth is intentionally NOT finalized here. The socket is upgraded
 * synchronously (so Next's own upgrade listener never races the handshake),
 * and the caller awaits {@link probeApiKey} afterward, closing 4001 before any
 * event is emitted if the key is rejected by the real Next auth stack.
 */

"use strict";

/** Subprotocol prefix OpenAI realtime clients use to carry the API key. */
const { isString } = require("./typeChecks.cjs");
const OPENAI_KEY_SUBPROTO = "openai-insecure-api-key";

/**
 * Header that carries the ORIGINAL browser `Host` of the WebSocket upgrade to
 * the loopback bridge.
 *
 * `fetch` always rewrites `Host` to the loopback address it dials, so the real
 * Host cannot travel in that header: without a dedicated carrier the
 * DNS-rebinding context (a rebound `Host`) would silently disappear at the
 * bridge and every downstream policy would see a loopback Host by
 * construction. The upgrade handler writes this header from the request's own
 * Host — never from a client-supplied value — so it describes the address the
 * browser actually dialed.
 */
const REALTIME_HOST_HEADER = "x-9r-realtime-host";

/**
 * Subprotocols we are willing to SELECT and echo back in
 * `Sec-WebSocket-Protocol`. Anything outside this set is never selected — in
 * particular the key-bearing `openai-insecure-api-key.<key>` token is consumed
 * for auth but MUST NOT appear on the wire response (it would leak the key and
 * may contain characters invalid in a protocol token).
 */
const SELECTABLE_PROTOCOLS = new Set(["realtime", "openai-beta.realtime-v1"]);

/**
 * ws `handleProtocols` callback: choose the first offered protocol that is in
 * our safe allowlist, or `false` to accept the connection with no subprotocol.
 * The secret key token is intentionally excluded from selection.
 *
 * @param {Set<string>} protocols - offered client protocols (ws passes a Set)
 * @returns {string|false}
 */
function selectProtocol(protocols) {
  for (const p of protocols) {
    if (SELECTABLE_PROTOCOLS.has(p)) return p;
  }
  return false;
}

function parseProtocolHeader(value) {
  if (!value) return [];
  if (Array.isArray(value)) return value.flatMap(parseProtocolHeader);
  return String(value).split(",").map((s) => s.trim()).filter(Boolean);
}

function nonKeyProtocols(value) {
  return parseProtocolHeader(value).filter((p) => p !== OPENAI_KEY_SUBPROTO && !p.startsWith(OPENAI_KEY_SUBPROTO + "."));
}

/**
 * Extract the caller API key from the upgrade request.
 *
 * Accepts, in priority order:
 * 1. `Authorization: Bearer <key>` (and Anthropic/Gemini headers for parity with the HTTP chat path)
 * 2. OpenAI realtime subprotocol convention: a `Sec-WebSocket-Protocol` entry of the form
 *    `openai-insecure-api-key.<key>` (the key itself may contain dots, so we split on the FIRST dot)
 * 3. `?key=<key>` query parameter (Gemini native clients, parity with HTTP `extractApiKey`)
 *
 * @param {import("http").IncomingMessage} req
 * @returns {{ key: string|null, protocols: string[] }} key (null if absent) and the list of non-key subprotocols to echo back
 */
function extractRealtimeKey(req) {
  const headers = req.headers || {};

  const auth = headers["authorization"];
  if (isString(auth) && auth.startsWith("Bearer ")) {
    return { key: auth.slice(7).trim() || null, protocols: nonKeyProtocols(headers["sec-websocket-protocol"]) };
  }
  if (isString(headers["x-api-key"]) && headers["x-api-key"]) {
    return { key: headers["x-api-key"], protocols: nonKeyProtocols(headers["sec-websocket-protocol"]) };
  }
  if (isString(headers["x-goog-api-key"]) && headers["x-goog-api-key"]) {
    return { key: headers["x-goog-api-key"], protocols: nonKeyProtocols(headers["sec-websocket-protocol"]) };
  }

  const offered = parseProtocolHeader(headers["sec-websocket-protocol"]);
  let key = null;
  const protocols = [];
  for (const p of offered) {
    if (p === OPENAI_KEY_SUBPROTO) {
      protocols.push(p);
      continue;
    }
    if (p.startsWith(OPENAI_KEY_SUBPROTO + ".")) {
      key = p.slice(OPENAI_KEY_SUBPROTO.length + 1) || null;
      continue;
    }
    protocols.push(p);
  }
  if (key) return { key, protocols };

  try {
    const url = new URL(req.url || "/", "http://localhost");
    const q = url.searchParams.get("key");
    if (q) return { key: q, protocols };
  } catch {/* ignore malformed url */}

  return { key: null, protocols };
}

/**
 * Read the browser context of the upgrade request: the `Origin` a browser
 * attached and the `Host` it addressed.
 *
 * A page cannot forge either header on a WebSocket handshake — the user agent
 * sets `Origin` and the URL sets `Host` — so together they describe the page
 * that opened the socket. They are the only evidence of a cross-origin page
 * once the request is replayed over loopback, and they must travel with it
 * instead of being replaced by the bridge's own (absent) context.
 *
 * @param {import("http").IncomingMessage} req
 * @returns {{ origin: string|null, host: string|null }} trimmed values, or null when absent
 */
function extractRealtimeBrowserContext(req) {
  const headers = req?.headers || {};
  const origin = isString(headers.origin) ? headers.origin.trim() || null : null;
  const host = isString(headers.host) ? headers.host.trim() || null : null;
  return { origin, host };
}

/**
 * Probe the Next auth stack for the given key over loopback.
 *
 * The realtime socket runs in plain Node (no alias resolution), so it cannot
 * import `src/sse/services/auth.js` directly. Instead we call a tiny Next-owned
 * bridge route (`/api/v1/realtime/auth`) that reuses the EXACT auth code the
 * HTTP chat path uses (`resolveClientApiKey` +
 * `getSettings().requireApiKey`). A bad/expired/missing-when-required key → 401.
 *
 * The ORIGINAL browser context (`origin`, `host`) travels with the probe so the
 * Next policy judges the page that opened the socket. Replaying the request
 * over loopback otherwise erases that context, and an erased context would be
 * read as "no browser page" — which is exactly the local, credential-free
 * admission the HTTP path refuses for a foreign Origin.
 *
 * @param {object} opts
 * @param {string|null} opts.key
 * @param {string|null} [opts.cliToken] - machine-bound operator token
 * @param {boolean} [opts.remotePeer] - upgrade originated outside direct loopback
 * @param {string|null} [opts.origin] - Origin the browser attached to the upgrade
 * @param {string|null} [opts.host] - Host the browser addressed in the upgrade
 * @param {string} opts.authUrl - absolute URL of the bridge
 * @param {typeof fetch} [opts.fetchFn] - injectable for tests
 * @param {number} [opts.timeoutMs]
 * @returns {Promise<{ ok: boolean, status: number, reason?: string }>}
 */
async function probeApiKey({ key, cliToken = null, remotePeer = false, origin = null, host = null, authUrl, fetchFn = fetch, timeoutMs = 5000 }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers = {};
    if (remotePeer) headers["x-forwarded-for"] = "0.0.0.0";
    if (key) headers.Authorization = `Bearer ${key}`;
    if (cliToken) headers["x-9r-cli-token"] = cliToken;
    // The browser context travels unchanged so the existing Next policy sees
    // the real page instead of the reconstructed loopback request.
    if (origin) headers.Origin = origin;
    if (host) headers[REALTIME_HOST_HEADER] = host;
    const res = await fetchFn(authUrl, {
      method: "GET",
      headers,
      signal: controller.signal
    });
    let body = null;
    try {body = await res.json();} catch {/* non-json */}
    // The guard answers `{"error": "<reason>"}` and the bridge answers
    // `{"error": {"message": "<reason>"}}`; keep the reason either way.
    const reason = isString(body?.error) ? body.error : body?.error?.message;
    return { ok: res.status === 200, status: res.status, reason, operator: body?.operator === true };
  } catch (error) {
    return { ok: false, status: 503, reason: error?.message || "auth probe failed", operator: false };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Resolve the loopback URL of the Next-owned auth bridge.
 * @param {number|string} port - the port Next is listening on
 * @returns {string}
 */
function loopbackAuthUrl(port) {
  return `http://127.0.0.1:${port}${process.env.DURINDOOR_BASE_PATH || ""}/api/v1/realtime/auth`;
}

/**
 * Resolve the loopback URL of the chat-completions handler the realtime core
 * dispatches each `response.create` through.
 * @param {number|string} port
 * @returns {string}
 */
function loopbackChatUrl(port) {
  return `http://127.0.0.1:${port}${process.env.DURINDOOR_BASE_PATH || ""}/api/v1/chat/completions`;
}

function loopbackNativeRealtimeUrl(port) {
  return `http://127.0.0.1:${port}${process.env.DURINDOOR_BASE_PATH || ""}/api/v1/realtime/native`;
}

/** True for supported native realtime WebSocket paths (trailing slash allowed). */
function isRealtimePath(url) {
  try {
    let pathname = new URL(url || "/", "http://localhost").pathname;
    const basePath = process.env.DURINDOOR_BASE_PATH || "";
    if (basePath && pathname.startsWith(`${basePath}/`)) pathname = pathname.slice(basePath.length);
    return pathname === "/v1/realtime" || pathname === "/v1/realtime/" ||
      pathname === "/v1/realtime/translations" || pathname === "/v1/realtime/translations/" ||
      pathname === "/v1/live/sessions" || pathname === "/v1/live/sessions/" ||
      pathname === "/v1/native/gemini/live" || pathname === "/v1/native/gemini/live/" ||
      /^\/v1\/native\/(?:minimax|minimax-cn)\/ws\/v1\/t2a_v2(?:_bidi)?\/?$/.test(pathname) ||
      /^\/v1\/native\/xai\/v1\/stt\/?$/.test(pathname);
  } catch {
    return false;
  }
}

/** Parse `?model=provider/model` from the upgrade request URL (may be null). */
function modelFromUrl(url) {
  try {
    return new URL(url || "/", "http://localhost").searchParams.get("model") || null;
  } catch {
    return null;
  }
}

module.exports = {
  OPENAI_KEY_SUBPROTO,
  REALTIME_HOST_HEADER,
  SELECTABLE_PROTOCOLS,
  extractRealtimeBrowserContext,
  extractRealtimeKey,
  isRealtimePath,
  loopbackAuthUrl,
  loopbackChatUrl,
  loopbackNativeRealtimeUrl,
  modelFromUrl,
  nonKeyProtocols,
  probeApiKey,
  selectProtocol
};
