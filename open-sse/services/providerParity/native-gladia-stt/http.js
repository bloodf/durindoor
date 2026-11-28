// Transport for the staged Gladia transcription adapter: one
// bounded, abortable request to the fixed Gladia API origin through the connection's
// egress policy, redirect refusal, refused-answer mapping that never quotes the
// upstream body, and accepted-job accounting for work whose outcome is not
// known. See ./config.js for the source attribution.
//
// The source sends the upload and the job submit with no deadline (only the
// result_url poll has 15 s per call and a 120 s window), follows redirects on
// those two calls and returns Gladia's error text to the caller.
// Here every request is bounded by the caller's signal and a deadline, refuses
// redirects, is never retried when it could start billable work, and keeps
// only the HTTP status of a refusal.
import { createErrorResult, parseRateLimitEvidence, readBoundedResponseText } from "../../../utils/error.js";
import { HTTP_STATUS } from "../../../config/runtimeConfig.js";
import { mediaAccounting } from "../../../handlers/mediaAccounting.js";
import { proxyAwareFetch } from "../../../utils/proxyFetch.js";
import { resolveCredentialProxyOptions } from "../../oauthCredentialManager.js";
import { isRecord, isString } from "../../../../src/shared/utils/typeChecks.js";
import { GLADIA_MAX_JSON_BYTES, GLADIA_PROVIDER_ID } from "./config.js";

const MAX_ERROR_BYTES = 16 * 1024;
// Transport failures that happen before a connection exists: nothing was sent.
const PRE_CONNECT_ERROR_CODES = new Set(["ENOTFOUND", "EAI_AGAIN", "ECONNREFUSED", "UND_ERR_CONNECT_TIMEOUT"]);

export const discard = (response) => void response?.body?.cancel?.().catch(() => {});

/** The selected connection's key, or null when it is missing or unusable as a header. */
export function gladiaToken(credentials) {
  const token = credentials?.apiKey || credentials?.accessToken;
  return isString(token) && token.trim() && !/[\r\n]/.test(token) ? token : null;
}

export const gladiaSecrets = (credentials) => ({ apiKey: credentials?.apiKey, accessToken: credentials?.accessToken });

/** Accounting for work Gladia may have done (and may bill) whose outcome is not known. */
export function gladiaAcceptedJob(modality, jobState = "accepted", jobId = null) {
  return {
    ...mediaAccounting(null, GLADIA_PROVIDER_ID, modality),
    costSource: "accepted-job",
    meta: { jobState, ...(jobId ? { jobId } : null) },
  };
}

export const withAcceptedJob = (result, modality, jobState = "accepted", jobId = null) =>
  ({ ...result, acceptedJob: gladiaAcceptedJob(modality, jobState, jobId) });

/** A caller input error: never the account's fault. */
export const invalid = (message) => ({ ...createErrorResult(HTTP_STATUS.BAD_REQUEST, message), local: true });

const timeoutError = () => Object.assign(new Error("request timed out"), { name: "TimeoutError" });

/**
 * One request bounded by the caller's signal and a deadline. The wait ends on
 * either even when a transport ignores its signal; a late answer is discarded.
 * Throws an AbortError tagged `notSent` when the caller left before the send.
 * `noTransportReplay` asks the default transport (proxyAwareFetch) never to
 * resend the body directly after a proxy failure; an injected `fetchImpl`
 * receives the same init either way.
 */
export async function boundedSend(url, init, { fetchImpl, credentials, signal, timeoutMs, noTransportReplay = false }) {
  const transport = fetchImpl ?? ((target, options, proxyOptions) =>
    proxyAwareFetch(target, noTransportReplay ? { ...options, noTransportReplay: true } : options, proxyOptions));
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
    transport(url, { ...init, redirect: "manual", signal: fetchSignal }, resolveCredentialProxyOptions(credentials)));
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

/** Whether a failed send provably never reached Gladia. */
export const provenUnsent = (error) => error?.notSent === true || PRE_CONNECT_ERROR_CODES.has(error?.cause?.code ?? error?.code);

/** A redirect is refused, never followed with the key. */
export function redirected(response) {
  if (response.type === "opaqueredirect" || response.redirected || (response.status >= 300 && response.status < 400)) {
    discard(response);
    return true;
  }
  return false;
}

/**
 * Attach accepted-job accounting only when the step could have started
 * billable work (`billable`). The file upload stores audio but bills nothing.
 */
const maybeAccepted = (result, { billable, modality, jobState = "submit-unknown", jobId = null }) =>
  (billable ? withAcceptedJob(result, modality, jobState, jobId) : result);

/**
 * A refused answer, by HTTP status. Gladia's text is never quoted. Any 5xx,
 * 503 included, may have come after Gladia took the work: nothing here proves a
 * 503 was refused unprocessed. For a billable step the outcome is therefore
 * unknown and the result carries `acceptedJob` (`submit-unknown`, cost
 * unknown), so the account loop records it and never resends the audio.
 *
 * A 503 keeps its status; other 5xx become 502. 429 and 503 keep a usable
 * Retry-After (seconds or HTTP date, in the future and at most
 * MAX_RATE_LIMIT_COOLDOWN_MS ahead); any other value is dropped. A 429 is a
 * plain refusal with no `acceptedJob`, and so is every answer to a step with
 * `billable: false`.
 */
export function refusal(status, { modality, label, secrets, billable = true, retryAfter = null }) {
  if (status >= 500 && status !== 503) {
    return maybeAccepted(
      createErrorResult(HTTP_STATUS.BAD_GATEWAY, `Gladia ${label} failed with ${status}; whether it was processed is unknown`),
      { billable, modality },
    );
  }
  if (status === 402) {
    // Out of balance on this connection only.
    const failed = createErrorResult(HTTP_STATUS.PAYMENT_REQUIRED, `Gladia refused ${label}: insufficient balance on this account`, undefined, undefined, null, secrets);
    return { ...failed, quotaExhausted: true };
  }
  if (status === 401 || status === 403) {
    return createErrorResult(status, `Gladia refused the API key for ${label}`, undefined, undefined, null, secrets);
  }
  if (status === 429 || status === 503) {
    const evidence = parseRateLimitEvidence({ status: 429, headers: new Headers({ "retry-after": retryAfter ?? "" }), now: Date.now() });
    const usable = evidence?.source === "retry_after" && Number.isFinite(evidence.resetAtMs) ? evidence : null;
    const failed = createErrorResult(status, `Gladia ${status === 429 ? "rate limited" : "is unavailable for"} ${label}`, usable?.resetAtMs, undefined, usable, secrets);
    return status === 503 ? maybeAccepted(failed, { billable, modality }) : failed;
  }
  const passed = status >= 400 && status < 500 ? status : HTTP_STATUS.BAD_GATEWAY;
  return createErrorResult(passed, `Gladia refused the ${label} request with ${status}`, undefined, undefined, null, secrets);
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
 * Send one request and classify everything that is not a readable 2xx. Never
 * retried. `billable` says whether an uncertain outcome may have started work
 * Gladia bills (the pre-recorded job submit) or not (the file upload).
 * `noTransportReplay` is passed to boundedSend for the billable submit.
 *
 * @returns {Promise<{ response, fetchSignal, clear, timedOut } | { failure: object }>}
 */
export async function sendOnce(url, init, { modality, label, credentials, signal, timeoutMs, fetchImpl, billable = true, noTransportReplay = false }) {
  const secrets = gladiaSecrets(credentials);
  let sent;
  try {
    sent = await boundedSend(url, init, { fetchImpl, credentials, signal, timeoutMs, noTransportReplay });
  } catch (error) {
    if (provenUnsent(error)) {
      return { failure: signal?.aborted
        ? { ...createErrorResult(499, `Gladia ${label} request aborted; nothing was sent`), local: true }
        : createErrorResult(HTTP_STATUS.BAD_GATEWAY, `Gladia ${label} could not connect`) };
    }
    if (signal?.aborted) {
      return { failure: maybeAccepted(createErrorResult(499, `Gladia ${label} request aborted after it was sent`), { billable, modality }) };
    }
    if (error?.name === "TimeoutError") {
      return { failure: maybeAccepted(createErrorResult(HTTP_STATUS.GATEWAY_TIMEOUT, `Gladia ${label} timed out; whether it was processed is unknown`), { billable, modality }) };
    }
    return { failure: maybeAccepted(createErrorResult(HTTP_STATUS.BAD_GATEWAY, `Gladia ${label} failed after it was sent; whether it was processed is unknown`), { billable, modality }) };
  }
  const { response } = sent;
  if (redirected(response)) {
    sent.clear();
    return { failure: maybeAccepted(createErrorResult(HTTP_STATUS.BAD_GATEWAY, `Gladia ${label} was redirected; the redirect was not followed`), { billable, modality }) };
  }
  if (!response.ok) {
    const failure = await refusedAnswer(response, { signal, modality, label, secrets, billable });
    sent.clear();
    return { failure };
  }
  return sent;
}

/** Read a bounded JSON object from a 2xx answer; null when it is not one. Never quotes the body. */
export async function readJsonObject(response, { signal, maxBytes = GLADIA_MAX_JSON_BYTES, timeoutMs = 10_000 }) {
  const type = (response.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (type && !/(^application\/json$|\+json$)/.test(type)) {
    discard(response);
    return null;
  }
  let text;
  try {
    text = await readBoundedResponseText(response, { signal, maxBytes, timeoutMs, throwOnTimeout: true });
  } catch {
    discard(response);
    return null;
  }
  try {
    const value = JSON.parse(text);
    return isRecord(value) ? value : null;
  } catch {
    // The parser's message quotes the body, so it is dropped.
    return null;
  }
}

/** A 2xx whose body could not be used: Gladia did (or is doing) the work, the result is lost. */
export const lostResult = (modality, label, message, status = HTTP_STATUS.BAD_GATEWAY, jobState = "accepted", jobId = null) =>
  withAcceptedJob(createErrorResult(status, `Gladia ${label} ${message}`), modality, jobState, jobId);
