// Transport for the staged SenseNova image adapter: one bounded, abortable
// fetch with manual redirects, an origin check and bounded body reads.
import { readBoundedResponseText } from "../../../utils/error.js";
import { isString } from "../../../../src/shared/utils/typeChecks.js";

// Transport failures that happen before a connection exists: nothing was sent.
const PRE_CONNECT_ERROR_CODES = new Set(["ENOTFOUND", "EAI_AGAIN", "ECONNREFUSED", "UND_ERR_CONNECT_TIMEOUT"]);
const MODEL_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;

export const discard = (response) => void response?.body?.cancel?.().catch(() => {});
const timeoutError = () => Object.assign(new Error("request timed out"), { name: "TimeoutError" });

/** Whether a failed send provably never reached the upstream. */
// proxyAwareFetch refuses a strict connection egress (no usable proxy, or a
// relay that cannot carry the request) before anything is sent.
const PRE_SEND_PROXY_ERRORS = new Set([
  "[ProxyFetch] Proxy required but unavailable (strictProxy=true)",
  "[ProxyFetch] Configured HTTP relay does not support CONNECT transport",
]);
export const provenUnsent = (error) => error?.notSent === true || PRE_CONNECT_ERROR_CODES.has(error?.cause?.code ?? error?.code)
  || PRE_SEND_PROXY_ERRORS.has(error?.message);

/** A SenseNova model id of safe syntax: one path segment, no traversal, spaces, query or scheme. */
export const isSafeSensenovaModelId = (id) => isString(id) && MODEL_ID_RE.test(id) && id !== "." && id !== "..";

/**
 * One request bounded by the caller's signal and a deadline. The wait ends on
 * either even when a transport ignores its signal; a late answer is discarded.
 * Throws an AbortError tagged `notSent` when the caller left before the send.
 */
export async function boundedFetch(fetchImpl, url, init, { signal, timeoutMs }) {
  if (signal?.aborted) throw Object.assign(new Error("aborted before send"), { name: "AbortError", notSent: true });
  const deadline = new AbortController();
  const fetchSignal = signal ? AbortSignal.any([signal, deadline.signal]) : deadline.signal;
  let timedOut = false;
  let stopWaiting;
  const timer = setTimeout(() => {
    timedOut = true;
    deadline.abort(timeoutError());
  }, Math.max(1, timeoutMs));
  const bound = new Promise((_, rejectWait) => {
    stopWaiting = () => rejectWait(timedOut ? timeoutError() : fetchSignal.reason);
    fetchSignal.addEventListener("abort", stopWaiting, { once: true });
  });
  const pending = Promise.resolve().then(() => fetchImpl(url, { ...init, signal: fetchSignal }));
  let delivered = null;
  try {
    delivered = await Promise.race([pending, bound]);
    return delivered;
  } catch (error) {
    if (timedOut) throw timeoutError();
    throw error;
  } finally {
    clearTimeout(timer);
    fetchSignal.removeEventListener("abort", stopWaiting);
    bound.catch(() => {});
    if (!delivered) pending.then(discard, () => {});
  }
}

/** True for a redirect answer (followed or not). */
export const isRedirect = (response) =>
  response.type === "opaqueredirect" || (response.status >= 300 && response.status < 400) || response.redirected === true;

/** True when the answer came from another origin than the one asked. */
export function offOrigin(response, origin) {
  if (!response.url) return false;
  try {
    return new URL(response.url).origin !== origin;
  } catch {
    return true;
  }
}

/** Bounded text read; a timeout throws TimeoutError, an abort stays an abort. */
export const readText = (response, { signal, timeoutMs, maxBytes }) =>
  readBoundedResponseText(response, { signal, maxBytes, timeoutMs: Math.max(1, timeoutMs), throwOnTimeout: true });
