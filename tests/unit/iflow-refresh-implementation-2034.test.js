// Bounded iFlow refresh transport (#2034).
//
// The shared refresh path (open-sse/services/tokenRefresh/providers.js) still
// reads a successful iFlow refresh body with an unbounded `response.json()`.
// The bounded transport lives in its own module for now
// (open-sse/services/tokenRefresh/iflowBounded.js) and is not wired into the
// dispatch yet.
//
// These tests exercise the real helper, the real `dedupRefresh` wrapper and
// the real `proxyAwareFetch` transport with the network seam mocked. No
// provider, account, credential or browser is used.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { refreshIflowTokenBounded } from "../../open-sse/services/tokenRefresh/iflowBounded.js";
import { __clearRefreshDedupCacheForTesting } from "../../open-sse/services/tokenRefresh/dedup.js";
import { __setOriginalFetchForTesting } from "../../open-sse/utils/proxyFetch.js";
import iflow from "../../open-sse/providers/registry/iflow.js";

const TOKEN_URL = iflow.oauth.tokenUrl;
const CLIENT_ID = iflow.oauth.clientId;
const CLIENT_SECRET = iflow.oauth.clientSecret;
// The bounds the module adopts: a 1 MiB body cap, a 30 s read deadline and a
// 45 s request deadline.
const MAX_BODY_BYTES = 1024 * 1024;
const READ_DEADLINE_MS = 30_000;
const REQUEST_DEADLINE_MS = 45_000;
// A short marker that survives V8's JSON parse error snippet, so raw upstream
// or parser text would really carry it if it ever reached a log or a result.
const SECRET_MARKER = "sk-2034";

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
  vi.useRealTimers();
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

/** Every string a log entry carries, so a leak check can scan all of them. */
function logText(entries) {
  return JSON.stringify(entries);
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

/** A body that never produces a chunk: the read stays pending until it is cancelled. */
function stalledBody() {
  let cancelled = false;
  const stream = new ReadableStream({
    pull() {
      // Never resolve: the pending read stays open until it is cancelled.
      return new Promise(() => {});
    },
    cancel() { cancelled = true; }
  });
  return { response: new Response(stream), wasCancelled: () => cancelled };
}

/** Drive fake timers until the promise settles, then return its outcome. */
async function settleWithFakeTimers(promise, maxMs = 90_000) {
  let settled = false;
  const outcome = promise.then(
    (value) => { settled = true; return { ok: true, value }; },
    (error) => { settled = true; return { ok: false, error }; }
  );
  for (let elapsed = 0; elapsed < maxMs && !settled; elapsed += 1_000) {
    await vi.advanceTimersByTimeAsync(1_000);
  }
  return outcome;
}

describe("iFlow bounded refresh transport", () => {
  it("keeps the Basic client authentication and the documented form on a successful refresh", async () => {
    const requests = installTransport(() => Response.json({
      access_token: "new-access",
      refresh_token: "rotated-refresh",
      expires_in: 3600
    }));

    const result = await refreshIflowTokenBounded("refresh-form-2034");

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

    const result = await refreshIflowTokenBounded("refresh-rotate-2034");

    expect(result).toEqual({ accessToken: "new-access", refreshToken: "refresh-rotate-2034", expiresIn: 60 });
  });

  it("returns null when the upstream refresh is rejected", async () => {
    const requests = installTransport(() => new Response("refresh denied", { status: 400 }));

    const result = await refreshIflowTokenBounded("refresh-denied-2034");

    expect(result).toBeNull();
    expect(requests).toHaveLength(1);
    expect(requests[0].url).toBe(TOKEN_URL);
  });

  it("fails closed instead of falling back to direct networking on a strict proxy route", async () => {
    const requests = installTransport(() => Response.json({ access_token: "new-access" }));

    await expect(refreshIflowTokenBounded("refresh-strict-2034", null, {
      strictProxy: true,
      disableEnvProxy: true,
      connectionProxyEnabled: false
    })).rejects.toThrow(/Proxy required but unavailable/);

    expect(requests).toHaveLength(0);
  });

  it("shares one upstream request between concurrent refreshes on the same route", async () => {
    const requests = installTransport(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      return Response.json({ access_token: "new-access", expires_in: 60 });
    });

    const [first, second] = await Promise.all([
      refreshIflowTokenBounded("refresh-dedup-2034", null, { disableEnvProxy: true, strictProxy: false }),
      refreshIflowTokenBounded("refresh-dedup-2034", null, { disableEnvProxy: true, strictProxy: false })
    ]);

    expect(first).toMatchObject({ accessToken: "new-access" });
    expect(second).toEqual(first);
    expect(requests).toHaveLength(1);
  });

  it("does not share a refresh result across proxy routes", async () => {
    const requests = installTransport(() => Response.json({ access_token: "new-access", expires_in: 60 }));

    // The two routing contracts the dashboard produces for an iFlow
    // connection: legacy (ambient proxy allowed) and direct.
    const legacy = await refreshIflowTokenBounded("refresh-routes-2034", null, { disableEnvProxy: false, strictProxy: false });
    const direct = await refreshIflowTokenBounded("refresh-routes-2034", null, { disableEnvProxy: true, strictProxy: false });

    expect(legacy).toMatchObject({ accessToken: "new-access" });
    expect(direct).toMatchObject({ accessToken: "new-access" });
    expect(requests).toHaveLength(2);
    expect(requests.every((request) => request.url === TOKEN_URL)).toBe(true);
  });

  it("rejects a refresh body that exceeds the iFlow size bound and disposes the stream", async () => {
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

    const result = await refreshIflowTokenBounded("refresh-oversized-2034");

    // No usable credentials survive an oversized body, and the stream is
    // disposed by the bounded reader instead of being buffered.
    expect(result).toBeNull();
    expect(body.wasCancelled()).toBe(true);
  });

  it("stops a stalled refresh body at the read deadline and disposes the stream", async () => {
    vi.useFakeTimers();
    const body = stalledBody();
    installTransport(() => body.response);

    const outcome = await settleWithFakeTimers(refreshIflowTokenBounded("refresh-stall-2034"));

    expect(outcome.ok).toBe(true);
    expect(outcome.value).toBeNull();
    expect(body.wasCancelled()).toBe(true);
  });

  it("aborts an in-flight refresh at the request deadline", async () => {
    vi.useFakeTimers();
    let observedSignal = null;
    const requests = installTransport((url, options = {}) => new Promise((_, reject) => {
      observedSignal = options.signal ?? null;
      const signal = options.signal;
      if (!signal) return;
      if (signal.aborted) {
        reject(signal.reason);
        return;
      }
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    }));

    const outcome = await settleWithFakeTimers(refreshIflowTokenBounded("refresh-deadline-2034"));

    expect(outcome.ok).toBe(true);
    expect(outcome.value).toBeNull();
    expect(requests).toHaveLength(1);
    expect(observedSignal?.aborted).toBe(true);
  });

  it("cancels a stalled body when the request deadline aborts the read", async () => {
    vi.useFakeTimers();
    const body = stalledBody();
    // The response arrives late enough that the request deadline, not the read
    // deadline, lands while the body is still pending.
    installTransport(async () => {
      await new Promise((resolve) => setTimeout(resolve, REQUEST_DEADLINE_MS - 5_000));
      return body.response;
    });

    const outcome = await settleWithFakeTimers(refreshIflowTokenBounded("refresh-cancel-2034"));

    expect(outcome.ok).toBe(true);
    expect(outcome.value).toBeNull();
    expect(body.wasCancelled()).toBe(true);
  });

  it("reports a malformed body without leaking the upstream text into the log", async () => {
    const log = recordingLog();
    installTransport(() => new Response(`${SECRET_MARKER} oops`, { status: 200 }));

    const result = await refreshIflowTokenBounded("refresh-malformed-2034", log);

    expect(result).toBeNull();
    expect(logText(log.entries)).not.toContain(SECRET_MARKER);
    expect(logText(log.entries)).not.toContain("oops");
  });

  it("returns no credentials for a successful body that is not a JSON object", async () => {
    const log = recordingLog();
    installTransport(() => Response.json(["fake-access-2034"]));

    const result = await refreshIflowTokenBounded("refresh-nonobject-2034", log);

    expect(result).toBeNull();
    expect(logText(log.entries)).not.toContain("fake-access-2034");
  });

  it("returns no credentials for a successful body without an access token", async () => {
    const log = recordingLog();
    installTransport(() => Response.json({ refresh_token: "rotated-2034", expires_in: 60 }));

    const result = await refreshIflowTokenBounded("refresh-noaccess-2034", log);

    expect(result).toBeNull();
    expect(logText(log.entries)).not.toContain("rotated-2034");
  });

  it("reaches the provider again after a null failure", async () => {
    let attempt = 0;
    const requests = installTransport(() => {
      attempt += 1;
      if (attempt === 1) return new Response("refresh denied", { status: 400 });
      return Response.json({ access_token: "new-access", expires_in: 60 });
    });

    const failed = await refreshIflowTokenBounded("refresh-retry-2034");
    const retried = await refreshIflowTokenBounded("refresh-retry-2034");

    expect(failed).toBeNull();
    expect(retried).toMatchObject({ accessToken: "new-access" });
    expect(requests).toHaveLength(2);
  });

  it("releases the request deadline after the refresh resolves", async () => {
    vi.useFakeTimers();
    const requests = installTransport(() => Response.json({ access_token: "new-access", expires_in: 60 }));

    const result = await refreshIflowTokenBounded("refresh-release-2034");

    expect(result).toMatchObject({ accessToken: "new-access" });
    const signal = requests[0].options.signal;
    expect(signal.aborted).toBe(false);
    // Past the request deadline the signal must still be live: a leaked timer
    // would abort it here.
    await vi.advanceTimersByTimeAsync(REQUEST_DEADLINE_MS + 15_000);
    expect(signal.aborted).toBe(false);
  });

  it("releases the request deadline after a failed refresh", async () => {
    vi.useFakeTimers();
    const requests = installTransport(() => new Response("refresh denied", { status: 400 }));

    await refreshIflowTokenBounded("refresh-release-fail-2034");

    const signal = requests[0].options.signal;
    expect(signal.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(REQUEST_DEADLINE_MS + 15_000);
    expect(signal.aborted).toBe(false);
  });
});
