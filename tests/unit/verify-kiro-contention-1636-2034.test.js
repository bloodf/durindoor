import { chatCoreRuntime } from "../../src/sse/services/chatCoreRuntime.js";
// Runtime evidence for #2034. Network and persistence are synthetic; selection,
// classification, quota parsing, retry and refresh coordination are production code.
import "../translator/registerAll.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  saveRequestUsage: vi.fn(async () => {}), network: vi.fn(), rows: [], settings: {},
  getProviderConnections: vi.fn(), getProviderConnectionById: vi.fn(),
  updateProviderConnection: vi.fn(), getSettings: vi.fn(),
}));
vi.mock("../../open-sse/utils/proxyFetch.js", async () => {
  const { runProviderAttemptDispatch } = await import("../../open-sse/services/providerAttemptContext.js");
  return { proxyAwareFetch: (...args) => runProviderAttemptDispatch(() => mocks.network(...args)) };
});
vi.mock("@/lib/localDb", () => ({
  getProviderConnections: mocks.getProviderConnections,
  getProviderConnectionById: mocks.getProviderConnectionById,
  updateProviderConnection: mocks.updateProviderConnection,
  getSettings: mocks.getSettings,
  getProxyPools: vi.fn(async () => []),
  getQuotaFetchState: vi.fn(async () => null),
  getQuotaReservationPressure: vi.fn(async () => new Map()),
  getApiKeyProviderConnectionIds: vi.fn(async () => []),
  validateApiKey: vi.fn(),
  getModelAliases: vi.fn(async () => ({})),
  getProviderNodes: vi.fn(async () => []),
  getCustomModels: vi.fn(async () => []),
  getSyncedModelCatalog: vi.fn(async () => null),
  getSyncedModelCatalogs: vi.fn(async () => []),
  listProviderQuotaSnapshots: vi.fn(async () => []),
}));
vi.mock("@/shared/services/providerRateLimitEvidence", () => ({
  recordProviderRateLimitEvidence: vi.fn(async () => {}),
  allocateProviderAttemptTimestamp: vi.fn(() => Date.now()),
  clearProviderRateLimitEvidence: vi.fn(async () => {}),
}));

vi.mock("@/lib/usageDb.js", () => ({
  trackPendingRequest: vi.fn(), finishActiveSession: vi.fn(),
  appendRequestLog: vi.fn(async () => {}), saveRequestDetail: vi.fn(async () => {}),
  saveRequestUsage: mocks.saveRequestUsage, recordTokenSaverEvent: vi.fn(async () => {}),
}));

const { KiroExecutor } = await import("../../open-sse/executors/kiro.js");
const { getProviderCredentials, markAccountUnavailable } = await import("../../src/sse/services/auth.js");
const { refreshKiroToken } = await import("../../open-sse/services/tokenRefresh/providers.js");
const { __clearRefreshDedupCacheForTesting } = await import("../../open-sse/services/tokenRefresh/dedup.js");
const { runWithProviderAttemptContext } = await import("../../open-sse/services/providerAttemptContext.js");
const { providerReadiness } = await import("../../src/shared/services/providerReadiness.js");
const { OPENAI_BLOCK, ROLE } = await import("../../open-sse/translator/schema/index.js");

const CRC32_TABLE = new Uint32Array(256);
for (let index = 0; index < CRC32_TABLE.length; index++) {
  let value = index;
  for (let bit = 0; bit < 8; bit++) {
    value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  }
  CRC32_TABLE[index] = value >>> 0;
}

function crc32(bytes) {
  let checksum = 0xffffffff;
  for (const byte of bytes) {
    checksum = (checksum >>> 8) ^ CRC32_TABLE[(checksum ^ byte) & 0xff];
  }
  return (checksum ^ 0xffffffff) >>> 0;
}

function frame(eventType, payload) {
  const payloadBytes = new TextEncoder().encode(JSON.stringify(payload));
  const nameBytes = new TextEncoder().encode(":event-type");
  const valueBytes = new TextEncoder().encode(eventType);
  const headerLength = 1 + nameBytes.length + 1 + 2 + valueBytes.length;
  const totalLength = 12 + headerLength + payloadBytes.length + 4;
  const bytes = new Uint8Array(totalLength);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, totalLength, false);
  view.setUint32(4, headerLength, false);
  view.setUint32(8, crc32(bytes.subarray(0, 8)), false);
  let offset = 12;
  bytes[offset++] = nameBytes.length;
  bytes.set(nameBytes, offset);
  offset += nameBytes.length;
  bytes[offset++] = 7;
  view.setUint16(offset, valueBytes.length, false);
  offset += 2;
  bytes.set(valueBytes, offset);
  offset += valueBytes.length;
  bytes.set(payloadBytes, offset);
  view.setUint32(totalLength - 4, crc32(bytes.subarray(0, totalLength - 4)), false);
  return bytes;
}

function response(frames) {
  return new Response(new ReadableStream({
    start(controller) {
      for (const event of frames) controller.enqueue(event);
      controller.close();
    },
  }), { status: 200 });
}


const NOW = Date.parse("2026-11-27T23:49:25.752Z");
const { getDefaultModel } = await import("../../open-sse/config/providerModels.js");
const MODEL = getDefaultModel("kiro");
function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}
function row(id, priority) {
  return {
    id, provider: "kiro", authType: "apikey", apiKey: `synthetic-${id}`,
    isActive: true, priority, backoffLevel: 0,
    providerSpecificData: {
      authMethod: "api_key", connectionProxyEnabled: true,
      connectionProxyUrl: `http://${id}.invalid:8080`,
    },
  };
}
function args(credentials, extra = {}) {
  return { model: MODEL, body: {}, stream: false, credentials, ...extra };
}
function select(exclude = null, extra = {}) {
  return getProviderCredentials("kiro", exclude, MODEL, {
    now: Date.now(), quotaSnapshotsLoader: async () => [], ...extra,
  });
}
function quotaResponse(reset) {
  return Response.json({ nextDateReset: new Date(reset).toISOString(), usageBreakdownList: [
    { resourceType: "AGENTIC_REQUEST", currentUsageWithPrecision: 100, usageLimitWithPrecision: 100 },
  ] });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  vi.clearAllMocks();
  mocks.network.mockReset();
  mocks.rows = [row("account-a", 1), row("account-b", 2)];
  mocks.settings = {};
  mocks.getSettings.mockImplementation(async () => mocks.settings);
  mocks.getProviderConnections.mockImplementation(async () => mocks.rows.map((item) => ({ ...item })));
  mocks.getProviderConnectionById.mockImplementation(async (id) => mocks.rows.find((item) => item.id === id));
  mocks.updateProviderConnection.mockImplementation(async (id, patch) => {
    const item = mocks.rows.find((candidate) => candidate.id === id);
    Object.assign(item, patch);
    return { ...item };
  });
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Unexpected real network"); }));
});
afterEach(() => {
  __clearRefreshDedupCacheForTesting();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Kiro contention disposition runtime evidence (#1636, #2034)", () => {
  it("uses a depleted quota reset only for confirmed credit exhaustion, then selects the sibling", async () => {
    const selected = await select();
    const executor = new KiroExecutor();
    const proxy = { connectionProxyEnabled: true, connectionProxyUrl: "http://account-a.invalid:8080" };
    const reset = NOW + 3_600_000;
    mocks.network.mockResolvedValueOnce(quotaResponse(reset));
    const classified = await executor.parseError(new Response("", { status: 402 }), JSON.stringify({
      cause: { name: "ServiceQuotaExceededException", reason: "MONTHLY_REQUEST_COUNT" },
    }), selected, proxy);
    expect(classified).toEqual({ status: 402, message: "Kiro monthly credit limit reached", resetsAtMs: reset });
    expect(mocks.network).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("getUsageLimits"),
      expect.objectContaining({ headers: expect.objectContaining({ Authorization: "Bearer synthetic-account-a", tokentype: "API_KEY" }) }), proxy);
    await markAccountUnavailable(selected.connectionId, classified.status, classified.message, "kiro", MODEL, classified.resetsAtMs);
    expect((await select()).connectionId).toBe("account-b");
    expect(mocks.rows[1].backoffLevel).toBe(0);
    vi.setSystemTime(reset + 1);
    expect((await select()).connectionId).toBe("account-a");
  });

  it.each([402, 429])("keeps ambiguous HTTP %s off the quota API and honors Kiro's configured delay in selection", async (status) => {
    mocks.settings = { retryDelayByProvider: { kiro: 123 } };
    const selected = await select();
    const classified = await new KiroExecutor().parseError(new Response("", { status }), "ambiguous upstream failure", selected);
    expect(classified).toEqual({ status, message: "ambiguous upstream failure" });
    expect(mocks.network).not.toHaveBeenCalled();
    await markAccountUnavailable(selected.connectionId, status, classified.message, "kiro", MODEL);
    expect((await select()).connectionId).toBe("account-b");
    vi.setSystemTime(NOW + 122_999);
    expect((await select()).connectionId).toBe("account-b");
    vi.setSystemTime(NOW + 123_001);
    expect((await select()).connectionId).toBe("account-a");
  });

  it("does not grant same-host 429 retries while two selected accounts use separate routes concurrently", async () => {
    const [a, b] = await Promise.all([select(), select(new Set(["account-a"]))]);
    const entered = deferred();
    const release = deferred();
    let calls = 0;
    mocks.network.mockImplementation(async () => {
      if (++calls === 2) entered.resolve();
      await release.promise;
      return new Response("rate limited", { status: 429 });
    });
    const executor = new KiroExecutor();
    expect(executor.config.retry[429]).toBe(0);
    const runs = [a, b].map((credentials) => executor.execute(args(credentials, { proxyOptions: credentials.providerSpecificData })));
    await entered.promise;
    release.resolve();
    const results = await Promise.all(runs);
    expect(results.map((result) => result.response.status)).toEqual([429, 429]);
    for (const credentials of [a, b]) {
      const callsForAccount = mocks.network.mock.calls.filter(([, init]) => init.headers.Authorization === `Bearer ${credentials.apiKey}`);
      expect(callsForAccount.length).toBeGreaterThan(0);
      expect(new Set(callsForAccount.map(([url]) => url)).size).toBe(callsForAccount.length);
      for (const [, , proxy] of callsForAccount) expect(proxy.connectionProxyUrl).toBe(credentials.providerSpecificData.connectionProxyUrl);
    }
  });

  it("shares a pending refresh only for the identical token and proxy route", async () => {
    const pending = [deferred(), deferred(), deferred()];
    const entered = deferred();
    mocks.network.mockImplementation((_url, _init) => {
      const index = mocks.network.mock.calls.length - 1;
      if (index === 2) entered.resolve();
      return pending[index].promise;
    });
    const data = { authMethod: "social", profileArn: "arn:aws:codewhisperer:us-east-1:123:profile/test" };
    const a = { connectionProxyEnabled: true, connectionProxyUrl: "http://a.invalid:8080" };
    const b = { connectionProxyEnabled: true, connectionProxyUrl: "http://b.invalid:8080" };
    const runs = [
      refreshKiroToken("synthetic-shared", data, null, a),
      refreshKiroToken("synthetic-shared", data, null, a),
      refreshKiroToken("synthetic-shared", data, null, b),
      refreshKiroToken("synthetic-other-account", data, null, a),
    ];
    await entered.promise;
    expect(mocks.network).toHaveBeenCalledTimes(3);
    pending.forEach((item, index) => item.resolve(Response.json({ accessToken: `fresh-${index}`, expiresIn: 3600 })));
    const results = await Promise.all(runs);
    expect(results.map((result) => result.accessToken)).toEqual(["fresh-0", "fresh-0", "fresh-1", "fresh-2"]);
    expect(mocks.network.mock.calls.map((call) => call[2])).toEqual([a, b, a]);
  });

  it("aborts a retry wait despite a stalled discarded-body cancellation and settles its dispatch ticket", async () => {
    const cancelled = deferred();
    const cancel = vi.fn(() => { cancelled.resolve(); return new Promise(() => {}); });
    const ticket = { tracked: true, settle: vi.fn(async () => ({ changed: true })), release: vi.fn() };
    const beginQuotaDispatch = vi.fn(async () => ticket);
    mocks.network.mockResolvedValue({ status: 502, ok: false, headers: new Headers(), body: { cancel } });
    const executor = new KiroExecutor();
    // Exercise an explicit local retry policy, never an upstream eight-attempt assumption.
    executor.config = { ...executor.config, retry: { 502: { attempts: 1, delayMs: 60_000 } } };
    const controller = new AbortController();
    const run = runWithProviderAttemptContext(() => NOW,
      () => executor.execute(args({ apiKey: "synthetic", providerSpecificData: { authMethod: "api_key" } }, { signal: controller.signal })),
      { beginQuotaDispatch });
    const rejection = expect(run).rejects.toMatchObject({ name: "AbortError" });
    await cancelled.promise;
    controller.abort();
    await rejection;
    await vi.advanceTimersByTimeAsync(120_000);
    expect(cancel).toHaveBeenCalledOnce();
    expect(ticket.settle).toHaveBeenCalledExactlyOnceWith({ success: false, reason: "fallback" });
    expect(beginQuotaDispatch).toHaveBeenCalledOnce();
    expect(mocks.network).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("cancels a queued selector without releasing its predecessor's selection turn", async () => {
    const entered = deferred();
    const release = deferred();
    mocks.getProviderConnections.mockImplementationOnce(async () => {
      entered.resolve(); await release.promise; return mocks.rows;
    });
    const first = select();
    await entered.promise;
    const controller = new AbortController();
    const queued = select(null, { signal: controller.signal });
    const rejection = expect(queued).rejects.toMatchObject({ name: "AbortError" });
    controller.abort();
    await rejection;
    const third = select(new Set(["account-a"]));
    expect(mocks.getProviderConnections).toHaveBeenCalledOnce();
    release.resolve();
    expect((await first).connectionId).toBe("account-a");
    expect((await third).connectionId).toBe("account-b");
  });

  it("keeps static readiness unknown for authentication and inference after mocked runtime success", async () => {
    mocks.network.mockResolvedValueOnce(new Response(new Uint8Array(), { status: 200 }));
    const selected = await select();
    const result = await new KiroExecutor().execute(args(selected));
    await result.response.text();
    expect(providerReadiness("kiro")).toMatchObject({
      catalog: "LISTED", chatDispatch: "CONFIGURED",
      authentication: { status: "UNKNOWN" }, inference: { status: "UNKNOWN" },
    });
  });
});


describe("Kiro output ownership through the executor and account-loop post-processing", () => {
  it("does not repair/replay a malformed wrapper after partial assistant text", async () => {
    mocks.network.mockResolvedValueOnce(response([
      frame("assistantResponseEvent", { content: "already generated" }),
      frame("toolUseEvent", { toolUseId: "bad", name: OPENAI_BLOCK.TOOL_CALL, input: { arguments: {} } }),
      frame("messageStopEvent", {}),
    ]));
    const selected = await select();
    const result = await new KiroExecutor().execute(args(selected, { stream: true }));
    const output = await result.response.text();
    expect(output).toContain("already generated");
    expect(output).toContain("invalid_kiro_tool_call");
    expect(mocks.network).toHaveBeenCalledOnce();
  });

  it("surfaces an incomplete metered turn as failure without a second physical send", async () => {
    mocks.network.mockResolvedValueOnce(response([
      frame("meteringEvent", { usage: 0.01, unit: "credit" }),
      // EOF without application terminal: some work may have been billed.
    ]));
    const result = await new KiroExecutor().execute(args(await select(), { stream: true }));
    const output = await result.response.text();
    expect(output).toContain("Kiro stream ended before messageStopEvent");
    expect(output).not.toContain("[DONE]");
    expect(mocks.network).toHaveBeenCalledOnce();
  });

  it("returns a partial-output failure terminally before cooldown or sibling selection", async () => {
    const { processAttemptResult } = await import("../../src/sse/handlers/chat/singleModel/postProcess.js");
    const { createLoopState } = await import("../../src/sse/handlers/chat/singleModel/context.js");
    const credentials = await select();
    const ctx = { provider: "kiro", model: MODEL, body: {}, settings: {}, request: null, requestSignal: null };
    const state = await createLoopState(ctx);
    const failedResponse = new Response("partial generation failed", { status: 502 });
    const outcome = await processAttemptResult(ctx, state, { credentials }, {
      success: false, status: 502, upstreamPartialOutput: true, response: failedResponse,
    });
    expect(outcome).toEqual({ kind: "terminal", response: failedResponse });
    expect(outcome.response.upstreamPartialOutput).toBe(true);
    expect(state.excludeConnectionIds.size).toBe(0);
    expect(mocks.updateProviderConnection).not.toHaveBeenCalled();
    expect(mocks.getProviderConnections).toHaveBeenCalledOnce();
  });
});


it("runs the real account loop from a rate-limited Kiro account to its sibling", async () => {
  const { handleSingleModelChat } = await import("../../src/sse/handlers/chat/singleModel.js");
  mocks.settings = { retryDelayByProvider: { kiro: 123 } };
  mocks.network.mockImplementation(async (url, init) => {
    if (String(url).includes("getUsageLimits")) return Response.json({ usageBreakdownList: [] });
    if (init.headers.Authorization === "Bearer synthetic-account-a") return new Response("rate limited", { status: 429 });
    return response([frame("assistantResponseEvent", { content: "sibling completed" }), frame("messageStopEvent", {})]);
  });
  const result = await handleSingleModelChat({ model: `kiro/${MODEL}`, messages: [{ role: ROLE.USER, content: "test" }], stream: false },
    `kiro/${MODEL}`, null, new Request("http://gateway.invalid/v1/chat/completions"), null, null, null, { settings: mocks.settings, preResolvedCapabilities: {} });
  expect(result.status).toBe(200);
  expect(await result.text()).toContain("sibling completed");
  const sends = mocks.network.mock.calls.filter(([url]) => String(url).includes("generateAssistantResponse"));
  expect(sends.map(([, init]) => init.headers.Authorization)).toEqual(["Bearer synthetic-account-a", "Bearer synthetic-account-b"]);
  expect((await select()).connectionId).toBe("account-b");
});

it("does not replay uncertain billable work through the real account loop after a metered incomplete turn", async () => {
  const { handleSingleModelChat } = await import("../../src/sse/handlers/chat/singleModel.js");
  mocks.network.mockImplementation(async (url) => {
    if (String(url).includes("getUsageLimits")) return Response.json({ usageBreakdownList: [] });
    return response([frame("meteringEvent", { usage: 0.01, unit: "credit" })]);
  });
  const result = await handleSingleModelChat({ model: `kiro/${MODEL}`, messages: [{ role: ROLE.USER, content: "test" }], stream: false },
    `kiro/${MODEL}`, null, new Request("http://gateway.invalid/v1/chat/completions"), null, null, null,
    { settings: mocks.settings, preResolvedCapabilities: {} });
  expect(result.status).toBeGreaterThanOrEqual(400);
  const sends = mocks.network.mock.calls.filter(([url]) => String(url).includes("generateAssistantResponse"));
  expect(sends).toHaveLength(1);
  expect(mocks.updateProviderConnection).not.toHaveBeenCalled();
});

it("releases an in-flight dispatch lease on caller cancellation without retrying", async () => {
  const entered = deferred();
  const controller = new AbortController();
  const ticket = { tracked: true, release: vi.fn(async () => ({ changed: true })), settle: vi.fn() };
  mocks.network.mockImplementation((_url, init) => new Promise((_resolve, reject) => {
    init.signal.addEventListener("abort", () => reject(init.signal.reason), { once: true });
    entered.resolve();
  }));
  const credentials = await select();
  const run = runWithProviderAttemptContext(() => NOW,
    () => new KiroExecutor().execute(args(credentials, { signal: controller.signal })),
    { beginQuotaDispatch: async () => ticket });
  const rejection = expect(run).rejects.toMatchObject({ name: "AbortError" });
  await entered.promise;
  controller.abort();
  await rejection;
  await vi.advanceTimersByTimeAsync(120_000);
  expect(ticket.release).toHaveBeenCalledExactlyOnceWith("abort");
  expect(ticket.settle).not.toHaveBeenCalled();
  expect(mocks.network).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});

it("does not replay partial assistant text through the real account loop", async () => {
  const { handleSingleModelChat } = await import("../../src/sse/handlers/chat/singleModel.js");
  mocks.network.mockImplementation(async (url) => {
    if (String(url).includes("getUsageLimits")) return Response.json({ usageBreakdownList: [] });
    return response([frame("assistantResponseEvent", { content: "already generated" })]);
  });
  const result = await handleSingleModelChat({ model: `kiro/${MODEL}`, messages: [{ role: ROLE.USER, content: "test" }], stream: false },
    `kiro/${MODEL}`, null, new Request("http://gateway.invalid/v1/chat/completions"), null, null, null,
    { settings: mocks.settings, preResolvedCapabilities: {} });
  expect(result.status).toBeGreaterThanOrEqual(400);
  const sends = mocks.network.mock.calls.filter(([url]) => String(url).includes("generateAssistantResponse"));
  expect(sends).toHaveLength(1);
  expect(result.upstreamPartialOutput).toBe(true);
  expect(mocks.updateProviderConnection).not.toHaveBeenCalled();
});

// Exercise the actual client projections: neither buffered conversion nor streaming
// may turn provider work followed by EOF into success or a sibling generation.
it.each([
  ["openai", false, "metered"], ["openai", false, "partial-text"],
  ["claude", false, "metered"], ["claude", false, "partial-text"],
  ["openai", true, "metered"], ["openai", true, "partial-text"],
  ["claude", true, "metered"], ["claude", true, "partial-text"],
])("keeps %s stream=%s %s incomplete turns failed", async (format, stream, kind) => {
  const { handleSingleModelChat } = await import("../../src/sse/handlers/chat/singleModel.js");
  mocks.network.mockImplementation(async (url) => {
    if (String(url).includes("getUsageLimits")) return Response.json({ usageBreakdownList: [] });
    return response([kind === "metered"
      ? frame("meteringEvent", { usage: 0.01, unit: "credit" })
      : frame("assistantResponseEvent", { content: "already generated" })]);
  });
  const requestBody = { model: `kiro/${MODEL}`, messages: [{ role: ROLE.USER, content: "test" }], stream,
    ...(format === "claude" ? { system: "Synthetic test" } : {}) };
  const result = await handleSingleModelChat(requestBody, `kiro/${MODEL}`, null,
    new Request(`http://gateway.invalid/v1/${format === "claude" ? "messages" : "chat/completions"}`),
    null, null, null, { settings: mocks.settings, preResolvedCapabilities: {} });
  const text = await result.text();
  expect(mocks.saveRequestUsage.mock.calls.every(([row]) => row.status === "error")).toBe(true);
  expect(text).toMatch(/"error"/);
  expect(text).not.toContain('"finish_reason":"stop"');
  expect(text).not.toContain('"stop_reason":"end_turn"');
  if (!stream) expect(result.status).toBeGreaterThanOrEqual(400);
  expect(mocks.network.mock.calls.filter(([url]) => String(url).includes("generateAssistantResponse"))).toHaveLength(1);
  expect(mocks.updateProviderConnection).not.toHaveBeenCalled();
});

// The streamed metering repair trusts only executor-authored frames. These cases pin
// the boundary: no-work EOF keeps its single sibling, a marker split across chunks
// still counts, other providers' frames are not trusted, and no marker reaches clients.
it("still gives a streamed Kiro EOF without output or metering its one sibling", async () => {
  const { handleSingleModelChat } = await import("../../src/sse/handlers/chat/singleModel.js");
  mocks.network.mockImplementation(async (url, init) => {
    if (String(url).includes("getUsageLimits")) return Response.json({ usageBreakdownList: [] });
    if (init.headers.Authorization === "Bearer synthetic-account-a") return response([]);
    return response([frame("assistantResponseEvent", { content: "sibling completed" }), frame("messageStopEvent", {})]);
  });
  const result = await handleSingleModelChat({ model: `kiro/${MODEL}`, messages: [{ role: ROLE.USER, content: "test" }], stream: true },
    `kiro/${MODEL}`, null, new Request("http://gateway.invalid/v1/chat/completions"), null, null, null,
    { settings: mocks.settings, preResolvedCapabilities: {} });
  const text = await result.text();
  expect(text).toContain("sibling completed");
  expect(result.upstreamPartialOutput).not.toBe(true);
  const sends = mocks.network.mock.calls.filter(([url]) => String(url).includes("generateAssistantResponse"));
  expect(sends.map(([, init]) => init.headers.Authorization)).toEqual(["Bearer synthetic-account-a", "Bearer synthetic-account-b"]);
});

it.each(["openai", "claude"])("keeps the internal work marker out of %s streamed client bytes", async (format) => {
  const { handleSingleModelChat } = await import("../../src/sse/handlers/chat/singleModel.js");
  mocks.network.mockImplementation(async (url) => {
    if (String(url).includes("getUsageLimits")) return Response.json({ usageBreakdownList: [] });
    return response([frame("meteringEvent", { usage: 0.01, unit: "credit" })]);
  });
  const result = await handleSingleModelChat({ model: `kiro/${MODEL}`, messages: [{ role: ROLE.USER, content: "test" }], stream: true,
    ...(format === "claude" ? { system: "Synthetic test" } : {}) }, `kiro/${MODEL}`, null,
  new Request(`http://gateway.invalid/v1/${format === "claude" ? "messages" : "chat/completions"}`), null, null, null,
  { settings: mocks.settings, preResolvedCapabilities: {} });
  const text = await result.text();
  expect(result.upstreamPartialOutput).toBe(true);
  expect(text).toMatch(/"error"/);
  expect(text).not.toContain("upstreamPartialOutput");
  expect([...result.headers.keys()].join(",")).not.toMatch(/partial/i);
});

describe("streaming handler work-evidence tap", () => {
  const encoder = new TextEncoder();
  const marker = 'data: {"error":{"message":"Kiro stream ended before messageStopEvent","type":"stream_error"},"upstreamPartialOutput":true}\n\n';
  async function run(provider, chunks) {
    const { buildOnStreamComplete, handleStreamingResponse } = await import("../../open-sse/handlers/chatCore/streamingHandler.js");
    const { createStreamController } = await import("../../open-sse/utils/streamHandler.js");
    const onEmptyStream = vi.fn();
    const ctx = { provider, model: MODEL, connectionId: "account-a", requestStartTime: Date.now(), body: { messages: [] },
      stream: true, clientRawRequest: { endpoint: "/v1/chat/completions" }, reqTag: "T", log: null, onEmptyStream };
    const callbacks = buildOnStreamComplete({ ...(ctx), runtime: chatCoreRuntime });
    const providerResponse = new Response(new ReadableStream({ start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    } }), { headers: { "content-type": "text/event-stream" } });
    const result = await handleStreamingResponse({ runtime: chatCoreRuntime, ...ctx, providerResponse, sourceFormat: "openai", targetFormat: "openai",
      streamController: createStreamController({ provider, model: MODEL }), onStreamComplete: callbacks.onStreamComplete,
      onStreamAbandoned: callbacks.onStreamAbandoned, streamDetailId: callbacks.streamDetailId });
    const text = await result.response.text();
    return { result, text, onEmptyStream };
  }

  it("records a Kiro marker split across provider chunks and skips the empty-account bench", async () => {
    const split = marker.indexOf("Partial");
    const { result, onEmptyStream } = await run("kiro", [marker.slice(0, split), marker.slice(split)]);
    expect(result.upstreamWorkEvidence).toEqual({ partialOutput: true });
    expect(onEmptyStream).not.toHaveBeenCalled();
  });

  it("does not trust the marker from a provider whose frames come from upstream", async () => {
    const { result, onEmptyStream } = await run("openai", [marker]);
    expect(result.upstreamWorkEvidence).toBeUndefined();
    expect(onEmptyStream).toHaveBeenCalledOnce();
  });

  it("leaves a Kiro failure without the marker as ordinary empty-stream evidence", async () => {
    const { result, onEmptyStream } = await run("kiro", [marker.replace("true}", "false}")]);
    expect(result.upstreamWorkEvidence).toEqual({ partialOutput: false });
    expect(onEmptyStream).toHaveBeenCalledOnce();
  });
});
