import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { exchangeTokens } from "../../src/lib/oauth/providers.js";
import iflow from "../../open-sse/providers/registry/iflow.js";

// The public handler block needs the Next.js response helper and the outbound
// network seams. Transport behaviour is supplied per test; nothing here
// reaches the network.
vi.mock("next/server", () => ({ NextResponse: { json: (body, init = {}) => Response.json(body, init) } }));
vi.mock("@/lib/network/initOutboundProxy", () => ({ ensureOutboundProxyInitialized: async () => {} }));
vi.mock("@/lib/network/proxyTest", async (original) => ({ ...(await original()), testProxyUrl: async () => ({ ok: true }) }));

const TOKEN = iflow.oauth.tokenUrl;
const PROFILE = iflow.oauth.userInfoUrl;
const REDIRECT = "http://localhost/callback";
// A short marker that survives V8's JSON parse error snippet, so the raw
// parser text would really carry it if the upstream body were surfaced.
const SECRET_MARKER = "sk-2034";

/**
 * A body that never produces a chunk: the bounded reader waits on it until the
 * read deadline or the caller's cancellation, then disposes it.
 *
 * `onReaderAttached` fires when the bounded reader takes the stream, which is
 * the point where a cancellation disposes it.
 */
function stalledBody(onReaderAttached) {
  let cancelled = false;
  const stream = new ReadableStream({
    pull() {
      // Never resolve: the pending read stays open until it is cancelled.
      return new Promise(() => {});
    },
    cancel() { cancelled = true; }
  });
  const response = new Response(stream);
  const getReader = stream.getReader.bind(stream);
  stream.getReader = (...args) => {
    onReaderAttached?.();
    return getReader(...args);
  };
  return { response, wasCancelled: () => cancelled };
}

/** Drive fake timers until the promise settles, then return its outcome. */
async function settleWithFakeTimers(promise, maxMs = 60_000) {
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

describe("iFlow bounded OAuth reads", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("stops a stalled token body at the read deadline and disposes the stream", async () => {
    vi.useFakeTimers();
    const stalled = stalledBody();
    const fetch = vi.fn(async (url) => {
      if (url === TOKEN) return stalled.response;
      throw new Error("Unexpected outbound request");
    });
    vi.stubGlobal("fetch", fetch);

    const outcome = await settleWithFakeTimers(
      exchangeTokens("iflow", "fake-code", REDIRECT)
    );

    expect(outcome.ok).toBe(false);
    expect(outcome.error.message).toBe("iFlow token exchange response timed out");
    expect(outcome.error.message).not.toContain(SECRET_MARKER);
    expect(stalled.wasCancelled()).toBe(true);
    // A failed token exchange must not ask for the profile.
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("stops a stalled profile body at the read deadline and disposes the stream", async () => {
    vi.useFakeTimers();
    const stalled = stalledBody();
    const fetch = vi.fn(async (url) => {
      if (url === TOKEN) return Response.json({ access_token: "fake-access" });
      if (url.startsWith(PROFILE)) return stalled.response;
      throw new Error("Unexpected outbound request");
    });
    vi.stubGlobal("fetch", fetch);

    const outcome = await settleWithFakeTimers(
      exchangeTokens("iflow", "fake-code", REDIRECT)
    );

    expect(outcome.ok).toBe(false);
    expect(outcome.error.message).toBe("iFlow user info response timed out");
    expect(stalled.wasCancelled()).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("cancels an in-flight token exchange and disposes the stream", async () => {
    const controller = new AbortController();
    let attached = null;
    const readerAttached = new Promise((resolve) => { attached = resolve; });
    const stalled = stalledBody(() => attached());
    const fetch = vi.fn(async (url) => {
      if (url === TOKEN) return stalled.response;
      throw new Error("Unexpected outbound request");
    });
    vi.stubGlobal("fetch", fetch);

    const promise = exchangeTokens("iflow", "fake-code", REDIRECT, null, null, null, null, controller.signal);
    await readerAttached;
    controller.abort();
    const error = await promise.catch((caught) => caught);

    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe("OAuthCancelledError");
    expect(error.code).toBe("OAUTH_CANCELLED");
    expect(stalled.wasCancelled()).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("cancels an in-flight profile exchange and disposes the stream", async () => {
    const controller = new AbortController();
    let attached = null;
    const readerAttached = new Promise((resolve) => { attached = resolve; });
    const stalled = stalledBody(() => attached());
    const fetch = vi.fn(async (url) => {
      if (url === TOKEN) return Response.json({ access_token: "fake-access" });
      if (url.startsWith(PROFILE)) return stalled.response;
      throw new Error("Unexpected outbound request");
    });
    vi.stubGlobal("fetch", fetch);

    const promise = exchangeTokens("iflow", "fake-code", REDIRECT, null, null, null, null, controller.signal);
    await readerAttached;
    controller.abort();
    const error = await promise.catch((caught) => caught);

    expect(error.name).toBe("OAuthCancelledError");
    expect(error.code).toBe("OAUTH_CANCELLED");
    expect(stalled.wasCancelled()).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("reports malformed token JSON without leaking the upstream body", async () => {
    const fetch = vi.fn(async (url) => {
      if (url === TOKEN) return new Response(`${SECRET_MARKER} oops`, { status: 200 });
      throw new Error("Unexpected outbound request");
    });
    vi.stubGlobal("fetch", fetch);

    const error = await exchangeTokens("iflow", "fake-code", REDIRECT).catch((caught) => caught);

    expect(error.message).toBe("Invalid JSON in iFlow token exchange response");
    expect(error.message).not.toContain(SECRET_MARKER);
    expect(error.message).not.toContain("oops");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("reports malformed profile JSON without leaking the upstream body", async () => {
    const fetch = vi.fn(async (url) => {
      if (url === TOKEN) return Response.json({ access_token: "fake-access" });
      if (url.startsWith(PROFILE)) return new Response(`${SECRET_MARKER} oops`, { status: 200 });
      throw new Error("Unexpected outbound request");
    });
    vi.stubGlobal("fetch", fetch);

    const error = await exchangeTokens("iflow", "fake-code", REDIRECT).catch((caught) => caught);

    expect(error.message).toBe("Invalid JSON in iFlow user info response");
    expect(error.message).not.toContain(SECRET_MARKER);
    expect(error.message).not.toContain("oops");
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("rejects a successful body that is not a JSON object", async () => {
    const fetch = vi.fn(async (url) => {
      if (url === TOKEN) return Response.json(["fake-access"]);
      throw new Error("Unexpected outbound request");
    });
    vi.stubGlobal("fetch", fetch);

    const error = await exchangeTokens("iflow", "fake-code", REDIRECT).catch((caught) => caught);

    expect(error.message).toBe("Invalid iFlow token exchange response");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("does not request the profile after a rejected token exchange", async () => {
    const fetch = vi.fn(async (url) => {
      if (url === TOKEN) return new Response(`${SECRET_MARKER} denied`, { status: 400 });
      throw new Error("Unexpected outbound request");
    });
    vi.stubGlobal("fetch", fetch);

    const error = await exchangeTokens("iflow", "fake-code", REDIRECT).catch((caught) => caught);

    expect(error.message).toBe("iFlow token exchange failed");
    expect(error.message).not.toContain(SECRET_MARKER);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("releases the request deadline after a successful exchange", async () => {
    vi.useFakeTimers();
    const fetch = vi.fn(async (url) => {
      if (url === TOKEN) return Response.json({ access_token: "fake-access" });
      if (url.startsWith(PROFILE)) return Response.json({ success: true, data: { apiKey: "fake-key", email: "a@example.invalid" } });
      throw new Error("Unexpected outbound request");
    });
    vi.stubGlobal("fetch", fetch);

    const result = await exchangeTokens("iflow", "fake-code", REDIRECT);

    expect(result).toMatchObject({ accessToken: "fake-access", apiKey: "fake-key", email: "a@example.invalid" });
    // Both request deadlines were disposed, so nothing keeps the flow alive.
    expect(vi.getTimerCount()).toBe(0);
  });

  it("releases the request deadline after a failed exchange", async () => {
    vi.useFakeTimers();
    const fetch = vi.fn(async (url) => {
      if (url === TOKEN) return new Response("denied", { status: 400 });
      throw new Error("Unexpected outbound request");
    });
    vi.stubGlobal("fetch", fetch);

    await expect(exchangeTokens("iflow", "fake-code", REDIRECT)).rejects.toThrow("iFlow token exchange failed");

    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("iFlow bounded OAuth public handler", () => {
  let dir;
  let previousDataDir;
  let db;
  let oauth;
  let calls;
  let behaviour;

  const transport = async (input, init = {}) => {
    const url = String(input);
    calls.push({ url, method: init.method || "GET" });
    if (url === TOKEN) {
      if (behaviour.token) return behaviour.token();
      return Response.json({ access_token: "access-1", refresh_token: "refresh-1", expires_in: 3600 });
    }
    if (url.startsWith(PROFILE)) {
      if (behaviour.profile) return behaviour.profile();
      return Response.json({ success: true, data: { apiKey: "key-1", email: "a@example.invalid" } });
    }
    throw new Error(`Unexpected outbound request: ${url}`);
  };

  const post = (action, body, signal) => oauth.POST(
    new Request(`http://localhost/api/oauth/iflow/${action}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal
    }),
    { params: Promise.resolve({ provider: "iflow", action }) },
  );

  const begin = async (body = {}) => {
    const response = await post("authorize", { redirectUri: "http://localhost:20128/callback", ...body });
    expect(response.status).toBe(200);
    return response.json();
  };

  const rows = () => db.getProviderConnections({ provider: "iflow" });

  beforeAll(async () => {
    previousDataDir = process.env.DATA_DIR;
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "iflow-bounded-oauth-"));
    process.env.DATA_DIR = dir;
    delete global._dbAdapter;
    db = await import("@/lib/localDb");
    oauth = await import("@/app/api/oauth/[provider]/[action]/route.js");
  });

  beforeEach(() => {
    calls = [];
    behaviour = {};
    vi.stubGlobal("fetch", transport);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  afterAll(async () => {
    await global._dbAdapter?.instance?.close?.();
    delete global._dbAdapter;
    if (previousDataDir === undefined) delete process.env.DATA_DIR;
    else process.env.DATA_DIR = previousDataDir;
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("stores nothing and skips the profile when the token exchange is rejected", async () => {
    behaviour.token = () => new Response(`${SECRET_MARKER} denied`, { status: 400 });
    const flow = await begin({ proxyMode: "direct" });

    const response = await post("exchange", { code: "rejected", state: flow.state, flowId: flow.flowId });

    expect(response.status).toBe(502);
    expect(calls.filter((call) => call.url.startsWith(PROFILE))).toHaveLength(0);
    expect(await rows()).toHaveLength(0);
  });

  it("stores nothing when the caller aborts the exchange during the profile read", async () => {
    const controller = new AbortController();
    let attached = null;
    const readerAttached = new Promise((resolve) => { attached = resolve; });
    const stalled = stalledBody(() => attached());
    behaviour.profile = () => stalled.response;
    const flow = await begin({ proxyMode: "direct" });

    const pending = post("exchange", { code: "aborted", state: flow.state, flowId: flow.flowId }, controller.signal);
    await readerAttached;
    controller.abort();
    const response = await pending;

    expect(response.status).toBe(499);
    expect(stalled.wasCancelled()).toBe(true);
    expect(await rows()).toHaveLength(0);
  });

  it("stores nothing when the profile body is malformed", async () => {
    behaviour.profile = () => new Response(`${SECRET_MARKER} oops`, { status: 200 });
    const flow = await begin({ proxyMode: "direct" });

    const response = await post("exchange", { code: "malformed", state: flow.state, flowId: flow.flowId });
    const body = await response.json();

    expect(response.status).toBe(502);
    expect(body.error).not.toContain(SECRET_MARKER);
    expect(body.error).not.toContain("oops");
    expect(await rows()).toHaveLength(0);
  });
});
