// Transport for the staged Hyperbolic speech adapter: one bounded, abortable
// POST to the fixed Hyperbolic origin through the connection's egress policy,
// redirect refusal, refused-answer mapping that never quotes the upstream body,
// and accepted-job accounting for answers whose outcome is not known. Modeled on
// the staged deAPI speech transport (native-deapi-tts-stt/http.js); see
// refusal() for how a 503 is classified here. The one request this module sends
// is the billable speech submit. See ./config.js for the source attribution.
//
// The source (handleHyperbolicSpeech) sends the request once with no deadline,
// follows redirects and returns Hyperbolic's error text to the caller. Here the
// request is sent once, never retried or replayed, is bounded by the caller's
// signal and a deadline, refuses redirects, and keeps only the HTTP status of
// a refusal.
import { createErrorResult, parseRateLimitEvidence, readBoundedResponseText } from "../../../utils/error.js";
import { HTTP_STATUS } from "../../../config/runtimeConfig.js";
import { mediaAccounting } from "../../../handlers/mediaAccounting.js";
import { proxyAwareFetch } from "../../../utils/proxyFetch.js";
import { resolveCredentialProxyOptions } from "../../oauthCredentialManager.js";
import { isString } from "../../../../src/shared/utils/typeChecks.js";
import { HYPERBOLIC_PROVIDER_ID } from "./config.js";

const MAX_ERROR_BYTES = 16 * 1024;
// Transport failures that happen before a connection exists: nothing was sent.
const PRE_CONNECT_ERROR_CODES = new Set(["ENOTFOUND", "EAI_AGAIN", "ECONNREFUSED", "UND_ERR_CONNECT_TIMEOUT"]);

export const discard = (response) => void response?.body?.cancel?.().catch(() => {});

/** The selected connection's key, or null when it is missing or unusable as a header. */
export function hyperbolicToken(credentials) {
  const token = credentials?.apiKey || credentials?.accessToken;
  return isString(token) && token.trim() && !/[\r\n]/.test(token) ? token : null;
}

export const hyperbolicSecrets = (credentials) => ({ apiKey: credentials?.apiKey, accessToken: credentials?.accessToken });

/** Accounting for work Hyperbolic may have done (and may bill) whose outcome is not known. */
export function hyperbolicAcceptedJob(modality, jobState = "accepted") {
  return { ...mediaAccounting(null, HYPERBOLIC_PROVIDER_ID, modality), costSource: "accepted-job", meta: { jobState } };
}

export const withAcceptedJob = (result, modality, jobState = "accepted") => ({ ...result, acceptedJob: hyperbolicAcceptedJob(modality, jobState) });

/** A caller input error: never the account's fault. */
export const invalid = (message) => ({ ...createErrorResult(HTTP_STATUS.BAD_REQUEST, message), local: true });

// The default transport. A billable send whose outcome is unknown must never be
// resent directly after a proxy failure. An injected fetchImpl gets the plain init.
const defaultSend = (url, init, proxyOptions) => proxyAwareFetch(url, { ...init, noTransportReplay: true }, proxyOptions);

const timeoutError = () =>Object.assign(new Error("request timed out"), { name: "TimeoutError" });

/**
 * One POST bounded by the caller's signal and a deadline. The wait ends on
 * either even when a transport ignores its signal; a late answer is discarded.
 * Throws an AbortError tagged `notSent` when the caller left before the send.
 */
export async function boundedSend(url, init, { fetchImpl = defaultSend, credentials, signal, timeoutMs }) {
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
  const pending = Promise.resolve().then(() =>
    fetchImpl(url, { ...init, redirect: "manual", signal: fetchSignal }, resolveCredentialProxyOptions(credentials)));
  let delivered = null;
  try {
    delivered = await Promise.race([pending, bound]);
    return { response: delivered, fetchSignal, timedOut: () => timedOut, clear: () => clearTimeout(timer) };
  } catch (error) {
    clearTimeout(timer);
    if (timedOut) throw timeoutError();
    throw error;
  } finally {
    fetchSignal.removeEventListener("abort", stopWaiting);
    bound.catch(() => {});
    if (!delivered) pending.then(discard, () => {});
  }
}

/** Whether a failed send provably never reached Hyperbolic. */
// proxyAwareFetch refuses a strict connection egress (no usable proxy, or a
// relay that cannot carry the request) before anything is sent.
const PRE_SEND_PROXY_ERRORS = new Set([
  "[ProxyFetch] Proxy required but unavailable (strictProxy=true)",
  "[ProxyFetch] Configured HTTP relay does not support CONNECT transport",
]);
export const provenUnsent = (error) => error?.notSent === true || PRE_CONNECT_ERROR_CODES.has(error?.cause?.code ?? error?.code)
  || PRE_SEND_PROXY_ERRORS.has(error?.message);

/** A redirect is refused, never followed with the key. */
export function redirected(response) {
  if (response.type === "opaqueredirect" || response.redirected || (response.status >= 300 && response.status < 400)) {
    discard(response);
    return true;
  }
  return false;
}

/**
 * Classify a refused answer to the billable speech submit by its HTTP status.
 * Hyperbolic's text is never quoted.
 *
 * Any 5xx, including 503, may have come after Hyperbolic did the work, so its
 * outcome is unknown: the result carries `acceptedJob` (`submit-unknown`, unknown
 * cost), which makes the account loop record it on the selected connection and
 * stop instead of resubmitting on another one. A 503 keeps its status and any
 * bounded `Retry-After`; every other 5xx becomes a 502. A 429 keeps its bounded
 * `Retry-After` and, like the other 4xx refusals, carries no `acceptedJob`.
 */
export function refusal(status, { modality, label, secrets, retryAfter = null }) {
  if (status >= 500 && status !== 503) {
    return withAcceptedJob(
      createErrorResult(HTTP_STATUS.BAD_GATEWAY, `Hyperbolic ${label} failed with ${status}; whether it was processed is unknown`),
      modality,
      "submit-unknown"
    );
  }
  if (status === 402) {
    // Out of balance on this connection only.
    const failed = createErrorResult(HTTP_STATUS.PAYMENT_REQUIRED, `Hyperbolic refused ${label}: insufficient balance on this account`, undefined, undefined, null, secrets);
    return { ...failed, quotaExhausted: true };
  }
  if (status === 401 || status === 403) {
    return createErrorResult(status, `Hyperbolic refused the API key for ${label}`, undefined, undefined, null, secrets);
  }
  if (status === 429 || status === 503) {
    const evidence = parseRateLimitEvidence({ status: 429, headers: new Headers({ "retry-after": retryAfter ?? "" }), now: Date.now() });
    const usable = evidence?.source === "retry_after" && Number.isFinite(evidence.resetAtMs) ? evidence : null;
    const failed = createErrorResult(status, `Hyperbolic ${status === 429 ? "rate limited" : "is unavailable for"} ${label}`, usable?.resetAtMs, undefined, usable, secrets);
    return status === 503 ? withAcceptedJob(failed, modality, "submit-unknown") : failed;
  }
  const passed = status >= 400 && status < 500 ? status : HTTP_STATUS.BAD_GATEWAY;
  return createErrorResult(passed, `Hyperbolic refused the ${label} request with ${status}`, undefined, undefined, null, secrets);
}

/** A non-2xx, non-redirect answer. The body is drained unread past a bounded size. */
export async function refusedAnswer(response, { signal, ...context }) {
  try {
    await readBoundedResponseText(response, { signal, maxBytes: MAX_ERROR_BYTES, timeoutMs: 2_000 });
  } catch {
    discard(response);
  }
  return refusal(response.status, { ...context, retryAfter: response.headers.get("retry-after") });
}

/**
 * Send one request and classify everything that is not a readable 2xx.
 *
 * @returns {Promise<{ response, fetchSignal, clear } | { failure: object }>}
 */
export async function sendOnce(url, init, { modality, label, credentials, signal, timeoutMs, fetchImpl }) {
  const secrets = hyperbolicSecrets(credentials);
  let sent;
  try {
    sent = await boundedSend(url, init, { fetchImpl, credentials, signal, timeoutMs });
  } catch (error) {
    if (provenUnsent(error)) {
      return { failure: signal?.aborted
        ? { ...createErrorResult(499, `Hyperbolic ${label} request aborted; nothing was sent`), local: true }
        : createErrorResult(HTTP_STATUS.BAD_GATEWAY, `Hyperbolic ${label} could not connect`) };
    }
    if (signal?.aborted) return { failure: withAcceptedJob(createErrorResult(499, `Hyperbolic ${label} request aborted after it was sent`), modality, "submit-unknown") };
    if (error?.name === "TimeoutError") {
      return { failure: withAcceptedJob(createErrorResult(HTTP_STATUS.GATEWAY_TIMEOUT, `Hyperbolic ${label} timed out; whether it was processed is unknown`), modality, "submit-unknown") };
    }
    return { failure: withAcceptedJob(createErrorResult(HTTP_STATUS.BAD_GATEWAY, `Hyperbolic ${label} failed after it was sent; whether it was processed is unknown`), modality, "submit-unknown") };
  }
  const { response } = sent;
  if (redirected(response)) {
    sent.clear();
    return { failure: withAcceptedJob(createErrorResult(HTTP_STATUS.BAD_GATEWAY, `Hyperbolic ${label} was redirected; the redirect was not followed`), modality, "submit-unknown") };
  }
  if (!response.ok) {
    const failure = await refusedAnswer(response, { signal, modality, label, secrets });
    sent.clear();
    return { failure };
  }
  return sent;
}

/** A 2xx whose body could not be used: Hyperbolic did the work, the result is lost. */
export const lostResult = (modality, label, message, status = HTTP_STATUS.BAD_GATEWAY) =>
  withAcceptedJob(createErrorResult(status, `Hyperbolic ${label} ${message}`), modality, "accepted");
