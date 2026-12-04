/** Small JSON HTTP client. By default, empty or non-JSON responses return null. */

function throwIfAborted(signal) {
  if (!signal?.aborted) return;
  signal.throwIfAborted?.();
  throw signal.reason ?? new DOMException("The operation was aborted.", "AbortError");
}

async function request(method, url, requestOptions, data, jsonParseFallback = null, skipErrorBody = false) {
  // Mutation wrappers treat null options as omitted.
  const { strictJson = false, strictSuccessJson = false, parseEmptyJson = false, defaultHeaders = true, ...options } = requestOptions ?? {};
  throwIfAborted(options.signal);
  // Normalize every Fetch HeadersInit shape and preserve caller content types.
  const headers = new Headers(options.headers);
  const addContentType = defaultHeaders && !headers.has("Content-Type");
  const init = { ...options, method };
  if (addContentType || [...headers].length) {
    init.headers = { ...(addContentType ? { "Content-Type": "application/json" } : null), ...(options.headers && Object.getPrototypeOf(options.headers) === Object.prototype ? options.headers : Object.fromEntries(headers)) };
  }
  // Fetch defaults to GET; omit the explicit method for existing read callers.
  if (method === "GET") delete init.method;
  if (data !== undefined) init.body = JSON.stringify(data);
  // A bare read stays a one-argument fetch.
  const response = Object.keys(init).length ? await fetch(url, init) : await fetch(url);
  throwIfAborted(options.signal);
  let body = null;
  if ((response.ok || !skipErrorBody) && (parseEmptyJson || (response.status !== 204 && response.status !== 205))) {
    body = (strictJson || (response.ok && strictSuccessJson))
      ? await response.json()
      : await Promise.resolve().then(() => response.json()).catch(() => jsonParseFallback);
    throwIfAborted(options.signal);
  }
  if (!response.ok) {
    const fallbackMessage = response.statusText || (response.status ? `Request failed (${response.status})` : "Request failed");
    const error = new Error(body?.error || fallbackMessage);
    error.status = response.status;
    error.statusText = response.statusText;
    error.body = body;
    throw error;
  }
  return body;
}

/**
 * All verbs accept strictSuccessJson:false and parseEmptyJson:false opt-ins, stripped before fetch.
 * Precedence: abort guards, GET skipErrorBody on non-OK, skip 204/205 unless parseEmptyJson,
 * strict/tolerant parsing, then HTTP errors. Existing abort guards also run after fetch and parsing.
 * strictJson propagates original parse errors on any status; strictSuccessJson does so only on OK.
 * parseEmptyJson enables json() for 204/205 without making parsing strict by itself.
 * Every verb accepts jsonParseFallback (default null), stripped before fetch: it applies only to
 * tolerant parse failures, so parsed JSON null stays null and strict parsing still wins;
 * with parseEmptyJson on 204/205 a tolerant rejection yields the fallback.
 * GET skipErrorBody rejects using statusText and a null error body without reading it,
 * even with strictJson or parseEmptyJson. skipErrorBody is not a mutation option.
 * `defaultHeaders: false` omits the JSON Content-Type, for reads that must send a bare request.
 */
export const get = (url, { jsonParseFallback = null, skipErrorBody = false, ...options } = {}) =>
  request("GET", url, options, undefined, jsonParseFallback, skipErrorBody);
// Read the fallback in the body, not the parameter list, so null options stay valid.
export const post = (url, data, options = {}) => {
  const { jsonParseFallback = null, ...requestOptions } = options ?? {};
  return request("POST", url, requestOptions, data, jsonParseFallback);
};
export const put = (url, data, options = {}) => {
  const { jsonParseFallback = null, ...requestOptions } = options ?? {};
  return request("PUT", url, requestOptions, data, jsonParseFallback);
};
export const patch = (url, data, options = {}) => {
  const { jsonParseFallback = null, ...requestOptions } = options ?? {};
  return request("PATCH", url, requestOptions, data, jsonParseFallback);
};
export const del = (url, options = {}) => {
  const { jsonParseFallback = null, ...requestOptions } = options ?? {};
  return request("DELETE", url, requestOptions, undefined, jsonParseFallback);
};

const api = { get, post, put, patch, del };
export default api;
