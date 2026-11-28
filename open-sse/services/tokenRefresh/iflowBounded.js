// Bounded iFlow OAuth refresh transport (#2034).
//
// This module is the isolated stage of the iFlow refresh correction. It is
// NOT wired into the shared refresh dispatch yet: `open-sse/services/tokenRefresh/providers.js`
// still serves the public `refreshIflowToken`, whose successful body is read
// with an unbounded `response.json()`. Nothing here changes that public path.
//
// Why an isolated module: the shared providers module is imported by the
// dispatch barrel, the credential manager and the dashboard refresh service.
// Importing it from here would create a cycle once this module is wired, so
// every dependency below is imported directly from its owning module.
//
// Behaviour that is preserved from the public path:
//   - the Basic client authentication and the documented refresh form
//     (grant_type, refresh_token, client_id, client_secret);
//   - the selected proxy contract and the strict-egress boundary;
//   - a `null` result for a rejected upstream refresh;
//   - the successful mapping (accessToken, refreshToken, expiresIn) and the
//     rotated-refresh fallback (the incoming token is kept when the response
//     does not rotate it);
//   - the real `dedupRefresh` wrapper, including its per-route isolation.
//
// What is added: the successful body is read through `readBoundedResponseText`
// under a 1 MiB cap and a 30 s read deadline, and the whole request runs under
// a finite 45 s deadline. An oversized, stalled, malformed or non-object body
// yields no credentials. No upstream body text and no parser text reaches the
// caller or the log.

import { isRecord, isString } from "../../../src/shared/utils/typeChecks.js";
import { OAUTH_ENDPOINTS } from "../../config/appConstants.js";
import { PROVIDERS } from "../../config/providers.js";
import { proxyAwareFetch } from "../../utils/proxyFetch.js";
import { readBoundedResponseText } from "../../utils/error.js";
import { dedupRefresh } from "./dedup.js";

// The bounds the iFlow OAuth handshake already adopted for its own reads
// (src/lib/oauth/providers.js): a 1 MiB body cap, a 30 s read deadline and a
// 45 s request deadline. The request deadline is longer than the read deadline
// so a stalled body reports the read deadline, not the request one.
const IFLOW_REFRESH_MAX_BODY_BYTES = 1024 * 1024;
const IFLOW_REFRESH_READ_TIMEOUT_MS = 30_000;
const IFLOW_REFRESH_REQUEST_TIMEOUT_MS = 45_000;

/**
 * Resolve the client binding used for both the Basic header and the form.
 *
 * @returns {{clientId: string, clientSecret: string}|null} null when the
 * registry carries no usable binding.
 */
function iflowRefreshClientBinding() {
  const clientId = PROVIDERS.iflow?.clientId;
  const clientSecret = PROVIDERS.iflow?.clientSecret;
  if (!isString(clientId) || !clientId) return null;
  if (!isString(clientSecret) || !clientSecret) return null;
  return { clientId, clientSecret };
}

/**
 * Bound one iFlow refresh request.
 *
 * The local deadline aborts the request and the body read when the upstream
 * never answers. `dispose()` always releases the timer, so a finished refresh
 * leaves no pending timer behind.
 */
function iflowRefreshRequestDeadline() {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(new DOMException("iFlow token refresh request timed out", "TimeoutError"));
  }, IFLOW_REFRESH_REQUEST_TIMEOUT_MS);
  timer?.unref?.();
  return {
    signal: controller.signal,
    // The local deadline aborted the request; nothing else did.
    timedOut: () => controller.signal.aborted && controller.signal.reason?.name === "TimeoutError",
    dispose: () => clearTimeout(timer)
  };
}

/** Release a response body that will not be read. */
function disposeResponseBody(response) {
  try {
    void response?.body?.cancel?.()?.catch?.(() => {});
  } catch {
    // The body was already released.
  }
}

/**
 * Read one successful iFlow refresh body under a hard size and time bound.
 *
 * The body is JSON only, so upstream payload text and parser text never reach
 * the caller: a malformed, oversized or stalled response reports a fixed
 * message instead. An oversized or stalled body is disposed by the bounded
 * reader before this returns.
 *
 * @returns {Promise<object|null>} the parsed body, or null when the body is
 * unusable. Never throws for a body-level failure.
 */
async function readIflowRefreshJson(response, request, log) {
  let text = "";
  try {
    text = await readBoundedResponseText(response, {
      signal: request.signal,
      maxBytes: IFLOW_REFRESH_MAX_BODY_BYTES,
      timeoutMs: IFLOW_REFRESH_READ_TIMEOUT_MS,
      throwOnTimeout: true
    });
  } catch {
    // The bounded reader disposed the stream on a read timeout or an abort.
    log?.error?.("TOKEN_REFRESH", request.timedOut() ?
      "iFlow token refresh request timed out" :
      "iFlow token refresh response could not be read");
    return null;
  }
  // An empty body and a body above the byte cap both land here. The bounded
  // reader already disposed the oversized stream.
  if (!text) {
    log?.error?.("TOKEN_REFRESH", "iFlow token refresh response was empty or exceeded the size limit");
    return null;
  }
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    log?.error?.("TOKEN_REFRESH", "Invalid JSON in iFlow token refresh response");
    return null;
  }
  if (!isRecord(data)) {
    log?.error?.("TOKEN_REFRESH", "Invalid iFlow token refresh response");
    return null;
  }
  return data;
}

/**
 * Refresh an iFlow OAuth token under bounded reads.
 *
 * The successful response body is capped at 1 MiB and read under a 30 s read
 * deadline; the request runs under a finite 45 s deadline. An oversized,
 * stalled, malformed or non-object body yields no credentials. A rejected
 * upstream yields `null`, matching the public refresh path. Transport failures
 * that the public path also surfaces — a strict route without a usable proxy,
 * an unreachable upstream — still reject, so the egress boundary stays
 * observable to the caller.
 *
 * @param {string} refreshToken The stored iFlow refresh token.
 * @param {object|null} log Optional logger.
 * @param {object|null} proxyOptions The caller's egress contract.
 * @returns {Promise<object|null>} `{ accessToken, refreshToken, expiresIn }`, or
 * null when the refresh produced no usable credentials.
 */
export async function refreshIflowTokenBounded(refreshToken, log, proxyOptions = null) {
  if (!refreshToken) return null;
  return dedupRefresh("iflow", refreshToken, async () => {
    const binding = iflowRefreshClientBinding();
    if (!binding) {
      log?.error?.("TOKEN_REFRESH", "iFlow client binding is not configured");
      return null;
    }
    let basicAuth = "";
    try {
      basicAuth = btoa(`${binding.clientId}:${binding.clientSecret}`);
    } catch {
      log?.error?.("TOKEN_REFRESH", "iFlow client binding could not be encoded");
      return null;
    }

    const request = iflowRefreshRequestDeadline();
    try {
      let response;
      try {
        response = await proxyAwareFetch(OAUTH_ENDPOINTS.iflow.token, {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            Accept: "application/json",
            Authorization: `Basic ${basicAuth}`
          },
          body: new URLSearchParams({
            grant_type: "refresh_token",
            refresh_token: refreshToken,
            client_id: binding.clientId,
            client_secret: binding.clientSecret
          }),
          // The token endpoint is fixed: a redirect would carry the Basic
          // client credential to another host.
          redirect: "error",
          signal: request.signal
        }, proxyOptions);
      } catch (error) {
        if (request.timedOut()) {
          log?.error?.("TOKEN_REFRESH", "iFlow token refresh request timed out");
          return null;
        }
        // Strict-proxy refusals and transport failures keep the rejection the
        // public refresh path surfaces.
        throw error;
      }

      if (!response?.ok) {
        disposeResponseBody(response);
        log?.error?.("TOKEN_REFRESH", "Failed to refresh iFlow token", { status: response?.status ?? null });
        return null;
      }

      const data = await readIflowRefreshJson(response, request, log);
      if (!data) return null;

      const accessToken = data.access_token;
      if (!isString(accessToken) || !accessToken) {
        log?.error?.("TOKEN_REFRESH", "iFlow token refresh response carried no access token");
        return null;
      }
      // Rotation fallback: a response that does not rotate the refresh token
      // keeps the incoming one.
      const rotated = isString(data.refresh_token) && data.refresh_token ? data.refresh_token : refreshToken;

      log?.info?.("TOKEN_REFRESH", "Successfully refreshed iFlow token", {
        hasNewAccessToken: true,
        hasNewRefreshToken: isString(data.refresh_token) && Boolean(data.refresh_token),
        expiresIn: data.expires_in
      });

      return {
        accessToken,
        refreshToken: rotated,
        expiresIn: data.expires_in
      };
    } finally {
      request.dispose();
    }
  }, log, proxyOptions);
}
