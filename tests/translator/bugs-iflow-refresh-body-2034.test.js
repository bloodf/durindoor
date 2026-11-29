// iFlow refresh response-body contract (#2034).
//
// The iFlow OAuth handshake (src/lib/oauth/providers.js) reads its token and
// profile bodies through readBoundedResponseText since commit 1d2e541c33:
// a 1 MiB cap, a 30 s read deadline, and a stream that is disposed instead
// of being buffered. The refresh leg of the same flow lives in
// open-sse/services/tokenRefresh/providers.js and still calls
// `response.json()`, which buffers the whole upstream body with no byte cap
// and no disposal.
//
// KNOWN BUG = it.fails (open-sse/services/tokenRefresh/providers.js:725).
//
// Only the iFlow refresh path is exercised here: the real exported
// refreshIflowToken, the real dedupRefresh wrapper and the real
// proxyAwareFetch transport, with the network seam mocked.

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { refreshIflowToken } from "../../open-sse/services/tokenRefresh/providers.js";
import { __clearRefreshDedupCacheForTesting } from "../../open-sse/services/tokenRefresh/dedup.js";
import { __setOriginalFetchForTesting } from "../../open-sse/utils/proxyFetch.js";
import iflow from "../../open-sse/providers/registry/iflow.js";

const TOKEN_URL = iflow.oauth.tokenUrl;
const CLIENT_ID = iflow.oauth.clientId;
const CLIENT_SECRET = iflow.oauth.clientSecret;
// The bound adopted for the iFlow OAuth reads in the handshake fix.
const MAX_BODY_BYTES = 1024 * 1024;

let restoreTransport = null;

beforeEach(() => {
  // The dedup cache is process-wide; clear it so no route/token combination
  // from another row can satisfy a refresh here.
  __clearRefreshDedupCacheForTesting();
});

afterEach(() => {
  restoreTransport?.();
  restoreTransport = null;
  __clearRefreshDedupCacheForTesting();
});

/** Replace the outbound transport and record every request it sees. */
function installTransport(handler) {
  const requests = [];
  restoreTransport = __setOriginalFetchForTesting(async (url, options = {}) => {
    requests.push({ url: String(url), options });
    return handler(String(url), options);
  });
  return requests;
}

function recordingLog() {
  const entries = [];
  const record = (level) => (event, message, meta) => {
    entries.push({ level, event, message, meta });
  };
  return { entries, info: record("info"), warn: record("warn"), error: record("error") };
}

/**
 * An open body with a finite delayed end.
 *
 * The source stays open until the reader asks for more, so a cancellation is
 * observable (the underlying `cancel` fires) instead of the body being
 * pre-closed before the reader ever touches it.
 */
function openBody(bytes, { endDelayMs = 20 } = {}) {
  let cancelled = false;
  let ended = false;
  const stream = new ReadableStream({
    start(controller) { controller.enqueue(bytes); },
    pull(controller) {
      return new Promise((resolve) => setTimeout(() => {
        if (!cancelled) {
          ended = true;
          controller.close();
        }
        resolve();
      }, endDelayMs));
    },
    cancel() { cancelled = true; }
  });
  const response = new Response(stream);
  return {
    response,
    wasCancelled: () => cancelled,
    wasEnded: () => ended,
    wasConsumed: () => response.bodyUsed
  };
}

function jsonBytes(value) {
  return new TextEncoder().encode(JSON.stringify(value));
}

describe("iFlow refresh response bodies", () => {
  it("keeps the Basic client authentication and the documented form on a successful refresh", async () => {
    const requests = installTransport(() => Response.json({
      access_token: "new-access",
      refresh_token: "rotated-refresh",
      expires_in: 3600
    }));

    const result = await refreshIflowToken("refresh-form-2034");

    expect(result).toEqual({ accessToken: "new-access", refreshToken: "rotated-refresh", expiresIn: 3600 });
    expect(requests).toHaveLength(1);
    const [request] = requests;
    expect(request.url).toBe(TOKEN_URL);
    expect(request.options.method).toBe("POST");
    expect(request.options.headers.Authorization).toBe(`Basic ${btoa(`${CLIENT_ID}:${CLIENT_SECRET}`)}`);
    expect(request.options.headers["Content-Type"]).toBe("application/x-www-form-urlencoded");
    expect(request.options.headers.Accept).toBe("application/json");
    expect(request.options.body.get("grant_type")).toBe("refresh_token");
    expect(request.options.body.get("refresh_token")).toBe("refresh-form-2034");
    expect(request.options.body.get("client_id")).toBe(CLIENT_ID);
    expect(request.options.body.get("client_secret")).toBe(CLIENT_SECRET);
  });

  it("keeps the incoming refresh token when the response does not rotate it", async () => {
    installTransport(() => Response.json({ access_token: "new-access", expires_in: 60 }));

    const result = await refreshIflowToken("refresh-rotate-2034");

    expect(result).toEqual({ accessToken: "new-access", refreshToken: "refresh-rotate-2034", expiresIn: 60 });
  });

  it("returns null when the upstream refresh is rejected", async () => {
    const requests = installTransport(() => new Response("refresh denied", { status: 400 }));

    const result = await refreshIflowToken("refresh-denied-2034");

    expect(result).toBeNull();
    expect(requests).toHaveLength(1);
    expect(requests[0].url).toBe(TOKEN_URL);
  });

  it("disposes a finite successful body once the refresh completes", async () => {
    const body = openBody(jsonBytes({ access_token: "new-access", expires_in: 60 }));
    installTransport(() => body.response);

    const result = await refreshIflowToken("refresh-finite-2034");

    expect(result).toMatchObject({ accessToken: "new-access" });
    // The finite end was reached and the body was consumed, so nothing is
    // left open after the refresh resolves.
    expect(body.wasEnded()).toBe(true);
    expect(body.wasConsumed()).toBe(true);
    expect(body.wasCancelled()).toBe(false);
  });

  it("does not share a refresh result across proxy routes", async () => {
    const requests = installTransport(() => Response.json({ access_token: "new-access", expires_in: 60 }));

    // The two routing contracts the dashboard produces for an iFlow
    // connection: legacy (ambient proxy allowed) and direct.
    const legacy = await refreshIflowToken("refresh-routes-2034", null, { disableEnvProxy: false, strictProxy: false });
    const direct = await refreshIflowToken("refresh-routes-2034", null, { disableEnvProxy: true, strictProxy: false });

    expect(legacy).toMatchObject({ accessToken: "new-access" });
    expect(direct).toMatchObject({ accessToken: "new-access" });
    expect(requests).toHaveLength(2);
    expect(requests.every((request) => request.url === TOKEN_URL)).toBe(true);
  });

  it("fails closed instead of falling back to direct networking on a strict proxy route", async () => {
    const requests = installTransport(() => Response.json({ access_token: "new-access" }));

    await expect(refreshIflowToken("refresh-strict-2034", null, {
      strictProxy: true,
      disableEnvProxy: true,
      connectionProxyEnabled: false
    })).rejects.toThrow(/Proxy required but unavailable/);

    expect(requests).toHaveLength(0);
  });

  it.fails("rejects a refresh body that exceeds the iFlow OAuth size bound and disposes the stream", async () => {
    const payload = JSON.stringify({
      access_token: "fake-access-2034",
      refresh_token: "fake-rotated-2034",
      expires_in: 3600,
      padding: "x".repeat(2 * 1024 * 1024)
    });
    const bytes = new TextEncoder().encode(payload);
    expect(bytes.byteLength).toBeGreaterThan(MAX_BODY_BYTES);

    const body = openBody(bytes);
    installTransport(() => body.response);

    const outcome = await refreshIflowToken("refresh-oversized-2034").then(
      (value) => ({ value, error: null }),
      (error) => ({ value: null, error })
    );

    // A rejection and a null result are both "no usable credentials", so the
    // assertion only asks that no access token survives the oversized body.
    expect({
      usableCredentials: Boolean(outcome.value?.accessToken),
      disposed: body.wasCancelled()
    }).toEqual({ usableCredentials: false, disposed: true });
  });
});
