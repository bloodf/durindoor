// #2757 — quota JSON producers must bound the body read, not only the headers.
//
// `fetchWithTimeout` clears its deadline once headers arrive, so a provider that
// answered 200 promptly and then stalled the JSON body hung the quota producer
// forever (and, for Antigravity, pinned the weekly-summary inflight entry). The
// five producers below now read through the real shared `fetchReadWithTimeout`,
// whose deadline is absolute across headers + body. Only the transport
// (`proxyAwareFetch`) is mocked; responses are inert in-memory objects, and the
// fake clock fakes only setTimeout/clearTimeout so it drives nothing but the
// helper deadlines.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const proxyAwareFetch = vi.fn();
vi.mock("../../open-sse/utils/proxyFetch.js", () => ({ proxyAwareFetch }));

const { getClinepassUsage } = await import("../../open-sse/services/usage/clinepass.js");
const { getDeepRelayUsage } = await import("../../open-sse/services/usage/deeprelay.js");
const { getOpenCodeGoUsage, OPENCODE_GO_USAGE_URL } = await import("../../open-sse/services/usage/opencode-go.js");
const { getSyntheticUsage } = await import("../../open-sse/services/usage/synthetic.js");
const { getGeminiUsage, getAntigravityUsage } = await import("../../open-sse/services/usage/google.js");

const PROXY = { connectionProxyEnabled: true, connectionProxyUrl: "http://proxy.invalid:3128" };
const FUTURE = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();

const CLINE_URL = "https://api.cline.bot/api/v1/users/me/plan/usage-limits";
const DEEPRELAY_BALANCE = "https://api.deeprelay.ai/v1/billing/balance";
const DEEPRELAY_USAGE = "https://api.deeprelay.ai/v1/usage?bucket=day";
const SYNTHETIC_URL = "https://api.synthetic.new/v2/quotas";
const GEMINI_QUOTA = "https://cloudcode-pa.googleapis.com/v1internal:retrieveUserQuota";
const LOAD_CODE_ASSIST = "https://cloudcode-pa.googleapis.com/v1internal:loadCodeAssist";
const AG_MODELS = "https://cloudcode-pa.googleapis.com/v1internal:fetchAvailableModels";
const AG_WEEKLY = "https://cloudcode-pa.googleapis.com/v1internal:retrieveUserQuotaSummary";

/** Headers arrive at once; the body never finishes. Records reads and cancels. */
function stalled(status = 200) {
  const never = () => new Promise(() => {});
  return {
    ok: status >= 200 && status < 300,
    status,
    json: vi.fn(never),
    text: vi.fn(never),
    body: { cancel: vi.fn(async () => {}) },
  };
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
}

/** Route mocked transport by exact URL; each value is a response or a factory. */
function route(table) {
  proxyAwareFetch.mockImplementation(async (url) => {
    if (!(url in table)) throw new Error(`unexpected url ${url}`);
    const entry = table[url];
    return typeof entry === "function" ? entry() : entry;
  });
}

function callsTo(url) {
  return proxyAwareFetch.mock.calls.filter(([u]) => u === url);
}

/** Start a producer and report whether it has settled; never awaits real time. */
function track(promise) {
  const state = { settled: false, value: undefined };
  promise.then((value) => {state.settled = true;state.value = value;});
  return state;
}

/** Prove the producer is still pending just before `ms` and settled exactly at `ms`. */
async function expectSettlesAt(state, ms) {
  await vi.advanceTimersByTimeAsync(ms - 1);
  expect(state.settled).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  expect(state.settled).toBe(true);
  return state.value;
}

/** Shared deadline proof: signal aborted, pending body cancelled, proxy opts kept. */
function expectAbortedRead(url, res) {
  const [call] = callsTo(url);
  expect(call[1].signal).toBeInstanceOf(AbortSignal);
  expect(call[1].signal.aborted).toBe(true);
  expect(call[2]).toBe(PROXY);
  expect(res.json).toHaveBeenCalledTimes(1);
  expect(res.body.cancel).toHaveBeenCalledTimes(1);
}

beforeEach(() => {
  proxyAwareFetch.mockReset();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("prompt 200 headers + never-ending JSON body is bounded by the absolute deadline", () => {
  it("ClinePass settles at 10s with its request-failed message", async () => {
    const res = stalled();
    route({ [CLINE_URL]: res });
    const state = track(getClinepassUsage(null, "cline-key", PROXY));
    expect(await expectSettlesAt(state, 10000)).toEqual({ message: "ClinePass usage request failed." });
    expectAbortedRead(CLINE_URL, res);
  });

  it("DeepRelay balance settles at 10s with its request-failed message", async () => {
    const res = stalled();
    route({ [DEEPRELAY_BALANCE]: res });
    const state = track(getDeepRelayUsage("deeprelay_key", PROXY));
    expect(await expectSettlesAt(state, 10000)).toEqual({ message: "DeepRelay request failed." });
    expectAbortedRead(DEEPRELAY_BALANCE, res);
    expect(callsTo(DEEPRELAY_USAGE)).toHaveLength(0);
  });

  it("DeepRelay spend history stalls only its own 5s budget and keeps the balance row", async () => {
    const res = stalled();
    route({
      [DEEPRELAY_BALANCE]: () => json({ balance_cents: 445, balance_dollars: 4.45, burn_cents_per_hour: 0 }),
      [DEEPRELAY_USAGE]: res,
    });
    const state = track(getDeepRelayUsage("deeprelay_key", PROXY));
    const result = await expectSettlesAt(state, 5000);
    expect(result).toEqual({
      plan: "DeepRelay",
      quotas: {
        "Balance ($)": { used: 0, total: 4.45, remainingPercentage: 100, resetAt: null, unlimited: false, unit: "USD" },
      },
    });
    expectAbortedRead(DEEPRELAY_USAGE, res);
  });

  it("OpenCode Go settles at 10s and reports the abort, not a hang", async () => {
    const res = stalled();
    route({ [OPENCODE_GO_USAGE_URL]: res });
    const state = track(getOpenCodeGoUsage("go-key", PROXY));
    const result = await expectSettlesAt(state, 10000);
    expect(result.message).toMatch(/^OpenCode Go usage fetch failed: /);
    expectAbortedRead(OPENCODE_GO_USAGE_URL, res);
  });

  it("Synthetic settles at 10s through its error branch", async () => {
    const res = stalled();
    route({ [SYNTHETIC_URL]: res });
    const state = track(getSyntheticUsage("syn-key", PROXY));
    const result = await expectSettlesAt(state, 10000);
    expect(result.plan).toBe("Synthetic");
    expect(result.message).toMatch(/^Synthetic error: /);
    expectAbortedRead(SYNTHETIC_URL, res);
  });

  it("Gemini CLI quota settles at 10s with its error message", async () => {
    const res = stalled();
    route({ [GEMINI_QUOTA]: res });
    const state = track(getGeminiUsage("gem-token", { projectId: "proj-g" }, PROXY));
    const result = await expectSettlesAt(state, 10000);
    expect(result.message).toMatch(/^Gemini CLI error: /);
    expectAbortedRead(GEMINI_QUOTA, res);
  });

  it("Gemini CLI loadCodeAssist stall degrades to the missing-project message", async () => {
    const res = stalled();
    route({ [LOAD_CODE_ASSIST]: res });
    const state = track(getGeminiUsage("gem-token-2", null, PROXY));
    const result = await expectSettlesAt(state, 10000);
    expect(result.plan).toBe("Free");
    expect(result.message).toMatch(/^Gemini CLI project ID not available/);
    expectAbortedRead(LOAD_CODE_ASSIST, res);
    expect(callsTo(GEMINI_QUOTA)).toHaveLength(0);
  });

  it("Antigravity subscription stall falls back to null subscription info", async () => {
    const res = stalled();
    route({ [LOAD_CODE_ASSIST]: res, [AG_MODELS]: () => json({ models: {} }) });
    const state = track(getAntigravityUsage("ag-sub-stall", null, PROXY));
    const result = await expectSettlesAt(state, 10000);
    expect(result).toEqual({ plan: "Unknown", quotas: {}, subscriptionInfo: null });
    expectAbortedRead(LOAD_CODE_ASSIST, res);
    expect(callsTo(AG_WEEKLY)).toHaveLength(0); // no project → weekly RPC skipped, as before
  });

  it("Antigravity per-model quota stall settles at 10s with its error message", async () => {
    const res = stalled();
    route({
      [LOAD_CODE_ASSIST]: () => json({ paidTier: { id: "g1-pro-tier" }, currentTier: { name: "Pro" } }),
      [AG_MODELS]: res,
      [AG_WEEKLY]: () => json({ groups: [] }),
    });
    const state = track(getAntigravityUsage("ag-models-stall", { projectId: "proj-a" }, PROXY));
    const result = await expectSettlesAt(state, 10000);
    expect(result.message).toMatch(/^Antigravity error: /);
    expectAbortedRead(AG_MODELS, res);
  });
});

describe("Antigravity weekly inflight entry is released after a body-read deadline", () => {
  it("first call drops weekly rows at 10s; the next call retries and gets them", async () => {
    const token = "ag-weekly-retry";
    const sub = { paidTier: { id: "g1-pro-tier" }, currentTier: { name: "Pro" }, cloudaicompanionProject: "proj-w" };
    const models = { models: { "gemini-3-flash": { quotaInfo: { remainingFraction: 0.5, resetTime: FUTURE } } } };
    const weeklyStall = stalled();
    let weeklyCalls = 0;
    route({
      [LOAD_CODE_ASSIST]: () => json(sub),
      [AG_MODELS]: () => json(models),
      [AG_WEEKLY]: () => (++weeklyCalls === 1 ? weeklyStall : json({
        groups: [{ displayName: "Gemini Models", buckets: [{ bucketId: "gemini-weekly", displayName: "Weekly Quota", remainingFraction: 0.75, resetTime: FUTURE }] }],
      })),
    });

    const first = track(getAntigravityUsage(token, null, PROXY));
    const firstResult = await expectSettlesAt(first, 10000);
    expect(firstResult.plan).toBe("Pro");
    expect(firstResult.quotas["gemini-3-flash"]).toMatchObject({ used: 500, total: 1000, remainingPercentage: 50 });
    expect(firstResult.quotas.gemini_weekly).toBeUndefined();
    expectAbortedRead(AG_WEEKLY, weeklyStall);

    const second = track(getAntigravityUsage(token, null, PROXY));
    await vi.advanceTimersByTimeAsync(0);
    expect(second.settled).toBe(true);
    expect(weeklyCalls).toBe(2);
    expect(second.value.quotas.gemini_weekly).toMatchObject({ remainingPercentage: 75, displayName: "Gemini Weekly" });
    const weeklyCall = callsTo(AG_WEEKLY)[1];
    expect(JSON.parse(weeklyCall[1].body)).toEqual({ project: "proj-w" });
    expect(weeklyCall[1].headers).toMatchObject({ Authorization: `Bearer ${token}`, "X-Client-Name": "antigravity" });
    expect(weeklyCall[2]).toBe(PROXY);
  });
});

describe("non-OK statuses keep their original handling and never read a stalled body", () => {
  async function settledNow(promise) {
    const state = track(promise);
    await vi.advanceTimersByTimeAsync(0);
    expect(state.settled).toBe(true);
    return state.value;
  }

  it.each([
    ["ClinePass 401", CLINE_URL, 401, () => getClinepassUsage(null, "k", PROXY), { plan: "ClinePass", message: "ClinePass authentication expired. Please re-authorize." }],
    ["ClinePass 500", CLINE_URL, 500, () => getClinepassUsage(null, "k", PROXY), { plan: "ClinePass", message: "ClinePass usage API error (500)" }],
    ["DeepRelay 401", DEEPRELAY_BALANCE, 401, () => getDeepRelayUsage("k", PROXY), { plan: "DeepRelay", message: "DeepRelay authentication failed. Check the API key." }],
    ["DeepRelay 502", DEEPRELAY_BALANCE, 502, () => getDeepRelayUsage("k", PROXY), { plan: "DeepRelay", message: "DeepRelay balance API error (502)" }],
    ["OpenCode Go 401", OPENCODE_GO_USAGE_URL, 401, () => getOpenCodeGoUsage("k", PROXY), { message: "OpenCode Go API key invalid or expired." }],
    ["OpenCode Go 500", OPENCODE_GO_USAGE_URL, 500, () => getOpenCodeGoUsage("k", PROXY), { message: "OpenCode Go usage API error (500)." }],
    ["Synthetic 403", SYNTHETIC_URL, 403, () => getSyntheticUsage("k", PROXY), { plan: "Synthetic", message: "Synthetic authentication failed. Check the API key." }],
    ["Synthetic 500", SYNTHETIC_URL, 500, () => getSyntheticUsage("k", PROXY), { plan: "Synthetic", message: "Synthetic usage API error (500)" }],
    ["Gemini CLI 429", GEMINI_QUOTA, 429, () => getGeminiUsage("t", { projectId: "p" }, PROXY), { plan: "Free", message: "Gemini CLI quota error (429)." }],
  ])("%s", async (_name, url, status, run, expected) => {
    const res = stalled(status);
    route({ [url]: res });
    expect(await settledNow(run())).toEqual(expected);
    expect(res.json).not.toHaveBeenCalled();
    expect(res.body.cancel).not.toHaveBeenCalled();
    expect(callsTo(url)[0][2]).toBe(PROXY);
  });

  it("Antigravity 401/403 on the models call keep their messages without reading", async () => {
    for (const [status, message] of [
      [403, "Antigravity quota API access forbidden. Chat may still work."],
      [401, "Antigravity quota API authentication expired. Chat may still work."],
    ]) {
      proxyAwareFetch.mockReset();
      const res = stalled(status);
      route({ [LOAD_CODE_ASSIST]: () => json({}), [AG_MODELS]: res });
      expect(await settledNow(getAntigravityUsage(`ag-${status}`, null, PROXY))).toEqual({ message, quotas: {} });
      expect(res.json).not.toHaveBeenCalled();
    }
  });

  it("403 bodies that were read before are still read for diagnosis", async () => {
    route({ [DEEPRELAY_BALANCE]: () => json({ error: { code: "insufficient_scope" } }, 403) });
    expect(await settledNow(getDeepRelayUsage("k", PROXY))).toEqual({
      plan: "DeepRelay",
      message: "DeepRelay key is missing the billing:read scope needed to read the wallet.",
    });
    route({ [OPENCODE_GO_USAGE_URL]: () => json({ error: { type: "EntitlementError" } }, 403) });
    expect(await settledNow(getOpenCodeGoUsage("k", PROXY))).toEqual({
      plan: "OpenCode Go",
      message: "OpenCode Go subscription required for this API key.",
    });
  });

  it("a stalled 403 diagnosis body is itself bounded by the deadline", async () => {
    const res = stalled(403);
    route({ [OPENCODE_GO_USAGE_URL]: res });
    const state = track(getOpenCodeGoUsage("go-key", PROXY));
    const result = await expectSettlesAt(state, 10000);
    expect(result.message).toMatch(/^OpenCode Go usage fetch failed: /);
    expectAbortedRead(OPENCODE_GO_USAGE_URL, res);
  });
});

describe("successful reads keep endpoint, headers, proxy options and normalization", () => {
  it("ClinePass", async () => {
    route({ [CLINE_URL]: () => json({ success: true, data: { limits: [{ type: "weekly", percentUsed: 92, resetsAt: FUTURE }] } }) });
    const result = await getClinepassUsage(null, " cline-key ", PROXY);
    expect(result).toEqual({
      plan: "ClinePass",
      quotas: { "Weekly (7d)": { used: 92, total: 100, remainingPercentage: 8, resetAt: FUTURE } },
    });
    const [, opts, proxy] = callsTo(CLINE_URL)[0];
    expect(opts).toMatchObject({ method: "GET", redirect: "error", headers: { Accept: "application/json", Authorization: "Bearer cline-key" } });
    expect(proxy).toBe(PROXY);
  });

  it("ClinePass non-JSON 200 body keeps its message", async () => {
    route({ [CLINE_URL]: () => new Response("<html>", { status: 200 }) });
    expect(await getClinepassUsage(null, "k", PROXY)).toEqual({ message: "ClinePass usage response was not JSON." });
  });

  it("DeepRelay balance + spend history", async () => {
    route({
      [DEEPRELAY_BALANCE]: () => json({ balance_cents: 1000, burn_cents_per_hour: 250 }),
      [DEEPRELAY_USAGE]: () => json({ data: [{ cost_cents: 150, bucket_start: FUTURE }] }),
    });
    const result = await getDeepRelayUsage("deeprelay_key", PROXY);
    expect(result.plan).toBe("DeepRelay");
    expect(result.quotas["Balance ($)"]).toMatchObject({ total: 10, remainingPercentage: 100 });
    expect(result.quotas["Burn rate ($/h)"]).toMatchObject({ used: 2.5, unlimited: true });
    expect(result.quotas["Spend (30d)"]).toMatchObject({ used: 1.5, unlimited: true, windowStart: FUTURE });
    for (const url of [DEEPRELAY_BALANCE, DEEPRELAY_USAGE]) {
      const [, opts, proxy] = callsTo(url)[0];
      expect(opts).toMatchObject({ method: "GET", redirect: "error", headers: { Authorization: "Bearer deeprelay_key" } });
      expect(proxy).toBe(PROXY);
    }
  });

  it("OpenCode Go", async () => {
    route({ [OPENCODE_GO_USAGE_URL]: () => json({ usage: { weekly: { percent: 40, resetsAt: FUTURE } } }) });
    const result = await getOpenCodeGoUsage("go-key", PROXY);
    expect(result).toEqual({
      plan: "OpenCode Go",
      limitReached: false,
      quotas: { Weekly: { used: 40, total: 100, remainingPercentage: 60, resetAt: FUTURE, unlimited: false } },
    });
    const [, opts, proxy] = callsTo(OPENCODE_GO_USAGE_URL)[0];
    expect(opts.headers).toEqual({ Authorization: "Bearer go-key", Accept: "application/json" });
    expect(proxy).toBe(PROXY);
  });

  it("OpenCode Go non-JSON 200 body still fails through its catch", async () => {
    route({ [OPENCODE_GO_USAGE_URL]: () => new Response("nope", { status: 200 }) });
    expect((await getOpenCodeGoUsage("k", PROXY)).message).toMatch(/^OpenCode Go usage fetch failed: /);
  });

  it("Synthetic weekly credits, and non-JSON 200 falls back to {}", async () => {
    route({ [SYNTHETIC_URL]: () => json({ weeklyTokenLimit: { percentRemaining: 70, nextRegenAt: FUTURE } }) });
    const result = await getSyntheticUsage(" syn-key ", PROXY);
    expect(result.quotas.Weekly).toMatchObject({ used: 30, total: 100, remaining: 70, resetAt: FUTURE });
    const [, opts, proxy] = callsTo(SYNTHETIC_URL)[0];
    expect(opts).toMatchObject({ method: "GET", redirect: "error", headers: { Authorization: "Bearer syn-key" } });
    expect(proxy).toBe(PROXY);

    route({ [SYNTHETIC_URL]: () => new Response("x", { status: 200 }) });
    expect(await getSyntheticUsage("k", PROXY)).toEqual({ plan: "Synthetic", message: "Synthetic returned no subscription quota." });
  });

  it("Gemini CLI resolves project via loadCodeAssist and normalizes buckets", async () => {
    route({
      [LOAD_CODE_ASSIST]: () => json({ cloudaicompanionProject: "proj-x", currentTier: { name: "Standard" } }),
      [GEMINI_QUOTA]: () => json({ buckets: [{ modelId: "gemini-2.5-pro", remainingFraction: 0.25, resetTime: FUTURE }] }),
    });
    const result = await getGeminiUsage("gem-ok", null, PROXY);
    expect(result).toEqual({
      plan: "Standard",
      quotas: { "gemini-2.5-pro": { used: 750, total: 1000, resetAt: FUTURE, remainingPercentage: 25, unlimited: false } },
    });
    const [, opts, proxy] = callsTo(GEMINI_QUOTA)[0];
    expect(JSON.parse(opts.body)).toEqual({ project: "proj-x" });
    expect(opts.headers).toMatchObject({ Authorization: "Bearer gem-ok" });
    expect(proxy).toBe(PROXY);
  });
});
