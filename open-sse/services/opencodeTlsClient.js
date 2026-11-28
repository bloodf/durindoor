// TLS-impersonating transport for opencode.ai's free tier (upstream ce060c79).
//
// Upstream measured (2026-10-26, one process, one egress IP) that the free gate
// keys on the TLS ClientHello: the same body and headers answered 429
// FreeUsageLimitError over Node's OpenSSL fingerprint and 200 over Bun's
// BoringSSL one. The match is on JA4's cipher-list hash, so the list below must
// stay verbatim.
//
// wreq-js is an optional native dependency. It is imported lazily on first use;
// when it (or its platform binding) is missing, getOpencodeTlsFetch() resolves
// to null, logs once, and the caller keeps native fetch.

const OPENCODE_CIPHER_LIST = [
  "TLS_AES_128_GCM_SHA256",
  "TLS_AES_256_GCM_SHA384",
  "TLS_CHACHA20_POLY1305_SHA256",
  "ECDHE-ECDSA-AES128-GCM-SHA256",
  "ECDHE-RSA-AES128-GCM-SHA256",
  "ECDHE-ECDSA-AES256-GCM-SHA384",
  "ECDHE-RSA-AES256-GCM-SHA384",
  "ECDHE-ECDSA-CHACHA20-POLY1305",
  "ECDHE-RSA-CHACHA20-POLY1305",
  "ECDHE-ECDSA-AES128-SHA",
  "ECDHE-RSA-AES128-SHA",
  "ECDHE-ECDSA-AES256-SHA",
  "ECDHE-RSA-AES256-SHA",
  "AES128-GCM-SHA256",
  "AES256-GCM-SHA384",
  "AES128-SHA",
  "AES256-SHA",
].join(":");

// wreq's `timeout` bounds the whole request, body included, so any value would
// cut long SSE streams. 0 disables it; BaseExecutor's connect timer and the
// caller's signal bound the request instead.
const REQUEST_TIMEOUT_MS = 0;
// Fetch spec null-body statuses: `new Response(body)` throws for these.
const NULL_BODY_STATUSES = new Set([101, 103, 204, 205, 304]);

// Fresh lifetimes ported from decolua/9router PR5381; opt out for bounded route pooling.
const FRESH_TLS = !["0", "false"].includes(process.env.OPENCODE_TLS_FRESH);
let transportPromise = null;

function closeTransport(loaded) {
  if (loaded.closed || loaded.active || !loaded.retired) return;
  loaded.closed = true;
  try { Promise.resolve(loaded.transport.close?.()).catch(() => {}); } catch {}
}
function retire(loaded) {
  loaded.retired = true;
  closeTransport(loaded);
}
const proxiedTransports = new Map();
const MAX_PROXY_TRANSPORTS = 16;
let proxyEnvWarned = false;

// wreq's native client reads HTTP(S)_PROXY / ALL_PROXY when the transport is
// created and has no switch to ignore them. The directFetch path must stay
// direct (proxyAwareFetch already applied the fork's proxy and NO_PROXY policy),
// so with any of them set the free tier keeps native fetch.
const PROXY_ENV_NAMES = ["HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy", "ALL_PROXY", "all_proxy"];
function hasProxyEnv() {
  return PROXY_ENV_NAMES.some((name) => Boolean(process.env[name]?.trim()));
}

// A Transport carries the TLS emulation and connection pool but no cookie jar
// (upstream used a Session, whose jar would be shared by every caller), and
// each request runs with cookieMode "ephemeral".
// A failed import is final for the process (resolves null, logged once); a
// failed createTransport throws so the next request retries it.
async function loadTransport(proxyUrl = null) {
  let wreq;
  try {
    wreq = await import("wreq-js");
  } catch (error) {
    console.warn(
      `[opencode] wreq-js unavailable (${error?.message || "unknown error"}); ` +
      "OpenCode free-tier requests use native fetch and may be refused with 429. " +
      "Install the optional wreq-js dependency to send the accepted TLS fingerprint."
    );
    return null;
  }
  const transport = await wreq.createTransport({
    emulation: { tlsOptions: { cipherList: OPENCODE_CIPHER_LIST } },
    ...(proxyUrl ? { proxy: proxyUrl } : null),
  });
  return { wreq, transport, active: 0, retired: false, closed: false, claimed: false };
}

/**
 * Resolve the free-tier transport, or null when wreq-js cannot be used, in
 * which case the caller keeps native fetch.
 *
 * @returns {Promise<((url: string, options: object) => Promise<Response>) | null>}
 */
export async function getOpencodeTlsFetch() {
  if (hasProxyEnv()) {
    if (!proxyEnvWarned) {
      proxyEnvWarned = true;
      console.warn("[opencode] proxy environment variables are set; wreq-js would apply them on its own, so OpenCode free-tier requests use native fetch.");
    }
    return null;
  }
  transportPromise ??= loadTransport();
  const pendingDirect = transportPromise;
  let loaded;
  try {
    loaded = await pendingDirect;
  } catch (error) {
    transportPromise = null;
    console.warn(`[opencode] wreq-js transport setup failed (${error?.message || "unknown error"}); using native fetch for this request.`);
    return null;
  }
  if (!loaded) return null;
  const send = async (url, options = {}) => {
    if (hasProxyEnv()) throw new Error("OpenCode TLS proxy environment changed");
    if (loaded.retired && !FRESH_TLS) {
      const current = await getOpencodeTlsFetch();
      if (!current) throw new Error("OpenCode TLS transport unavailable");
      return current(url, options);
    }
    let selected = loaded;
    if (selected.retired || (FRESH_TLS && selected.claimed)) selected = await loadTransport();
    if (!selected) throw new Error("OpenCode TLS transport unavailable");
    selected.claimed = true;
    // A fresh transport leaves the loader cache as soon as a request owns it.
    // The next resolver still gets setup failure/native-fallback semantics.
    if (FRESH_TLS && selected === loaded && transportPromise === pendingDirect) transportPromise = null;
    return opencodeTlsFetch(selected, url, options);
  };
  // Called only after the gateway has resolved the egress route and applied
  // relay, strict-proxy and guarded-dispatcher checks.
  send.withProxy = async (url, options, proxyUrl, dispatch) => {
    if (hasProxyEnv()) return null;
    if (FRESH_TLS) {
      return dispatch(async () => {
        const selected = await loadTransport(proxyUrl);
        if (!selected) throw new Error("OpenCode TLS transport unavailable");
        return opencodeTlsFetch(selected, url, options);
      });
    }
    let pending = proxiedTransports.get(proxyUrl);
    if (!pending) {
      if (proxiedTransports.size >= MAX_PROXY_TRANSPORTS) {
        // Use the existing proxy dispatcher when the adapter pool is full.
        // Do not close a transport that may still be streaming a response.
        return null;
      }
      pending = loadTransport(proxyUrl);
      proxiedTransports.set(proxyUrl, pending);
    }
    let proxied;
    try {
      proxied = await pending;
    } catch {
      if (proxiedTransports.get(proxyUrl) === pending) proxiedTransports.delete(proxyUrl);
      return null;
    }
    return proxied ? dispatch(() => opencodeTlsFetch(proxied, url, options)) : null;
  };
  return send;
}

/**
 * Send one request through the impersonated TLS transport. Returns a native
 * Response with the live body stream, so downstream SSE consumers keep working.
 */
async function opencodeTlsFetch(loaded, url, options) {
  const { wreq, transport } = loaded;
  loaded.active++;
  let released = false;
  let reader;
  let streamController;
  const signal = options.signal;
  const release = () => {
    if (released) return;
    released = true;
    signal?.removeEventListener("abort", abort);
    loaded.active--;
    if (FRESH_TLS) loaded.retired = true;
    closeTransport(loaded);
  };
  const abort = () => {
    const reason = signal.reason ?? new DOMException("Aborted", "AbortError");
    streamController?.error(reason);
    if (reader) Promise.resolve(reader.cancel(reason)).catch(() => {});
    release();
  };
  signal?.addEventListener("abort", abort, { once: true });
  try {
    if (signal?.aborted) { abort(); throw signal.reason; }
    const headers = new Headers(options.headers);
    if (FRESH_TLS) headers.set("Connection", "close");
    const init = {
      method: options.method || "GET",
      headers,
      redirect: options.redirect || "follow",
      timeout: REQUEST_TIMEOUT_MS,
      transport,
      cookieMode: "ephemeral",
      disableDefaultHeaders: true,
    };
    if (options.body !== undefined) init.body = options.body;
    if (signal) init.signal = signal;
    const res = await wreq.fetch(url, init);
    const responseHeaders = new Headers();
    res.headers?.forEach?.((value, key) => responseHeaders.append(key, value));
    const upstream = res.body;
    if (released) {
      if (upstream) Promise.resolve(upstream.cancel(signal?.reason)).catch(() => {});
      throw signal?.reason ?? new Error("OpenCode TLS request aborted");
    }
    let body = null;
    if (NULL_BODY_STATUSES.has(res.status) || !upstream) {
      if (upstream) Promise.resolve(upstream.cancel()).catch(() => {});
      release();
    } else {
      reader = upstream.getReader();
      body = new ReadableStream({
        start(controller) { streamController = controller; },
        async pull(controller) {
          try {
            const { done, value } = await reader.read();
            if (released) return;
            if (done) { release(); controller.close(); }
            else controller.enqueue(value);
          } catch (error) { release(); controller.error(error); }
        },
        async cancel(reason) {
          release();
          await reader.cancel(reason);
        },
      });
    }
    return new Response(body, { status: res.status, statusText: res.statusText, headers: responseHeaders });
  } catch (error) {
    if (reader) Promise.resolve(reader.cancel(error)).catch(() => {});
    release();
    throw error;
  }
}

/** Retire cached transports; active body consumers keep their lease until completion. */
export function resetOpencodeTlsTransport() {
  const pending = transportPromise;
  transportPromise = null;
  const transports = [pending, ...proxiedTransports.values()];
  proxiedTransports.clear();
  for (const transport of transports) {
    transport?.then((loaded) => loaded && retire(loaded)).catch(() => {});
  }
}

export const __test__ = { OPENCODE_CIPHER_LIST };
