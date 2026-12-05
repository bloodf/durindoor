// #1128: opt-in OpenTelemetry routing traces over OTLP/HTTP JSON.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const repo = vi.hoisted(() => ({
  startTrace: vi.fn(() => null),
  record: vi.fn(),
  finishTrace: vi.fn(),
}));
vi.mock("@/lib/db/repos/proxyTimelineRepo.js", () => repo);

const otel = await import("../../open-sse/services/otelTracing.js");
const timeline = await import("../../open-sse/handlers/chatCore/proxyTimeline.js");
const { formatRequestLine } = await import("../../src/sse/utils/logger.js");
const { resolveConnectionTimeoutMs } = await import("../../src/lib/providers/requestTimeout.js");
const { resolveProviderPrefix } = await import("../../src/shared/utils/providerPrefix.js");
const { assertChatCoreRuntime } = await import("../../open-sse/handlers/chatCore/runtime.js");

// The chat core reaches the timeline seam, the persistence layer, the settings
// and the logger only through an injected runtime
// (open-sse/handlers/chatCore/runtime.js): the seam asserts that runtime
// before it touches the timeline repo or the OTel exporter. The OTel port
// (#1128) predates that boundary, so this suite binds the runtime itself
// instead of the seam reaching into the app.
//
// The shape mirrors the app binding in src/sse/services/chatCoreRuntime.js:
// the tracing members forward to the timeline repo, the logging and policy
// members are the app's own implementations, and the SQLite-backed members are
// explicit in-memory stand-ins, which keeps this unit test off the DB layer.
// The optional refreshRuntime member stays absent on purpose: it carries the
// credential-refresh callbacks the timeline seam never reaches.
const pendingRequests = new Map();
const activeSessions = new Map();
const requestDetails = [];
const usageEvents = [];
const connections = new Map();

const runtime = Object.freeze({
  // Tracing: the app adapter forwards these straight to the timeline repo.
  startTimelineTrace: (...args) => repo.startTrace(...args),
  recordTimelineEvent: (...args) => repo.record(...args),
  finishTimelineTrace: (...args) => repo.finishTrace(...args),
  // Logging and policy: the app's own implementations.
  formatRequestLine,
  resolveConnectionTimeoutMs,
  resolveProviderPrefix,
  // Persistence and settings: in-memory stand-ins for the SQLite-backed
  // members. They count in-flight requests, close a dashboard session, buffer
  // the request-detail and usage rows, patch a stored connection and resolve
  // the stored settings, exactly as the contract describes them.
  trackPendingRequest: (model, provider, connectionId, started, error = false, session = null) => {
    if (!started) {
      const requestId = session?.requestId;
      return requestId ? pendingRequests.delete(requestId) : false;
    }
    const requestId = session?.requestId || `pending-${pendingRequests.size + 1}`;
    pendingRequests.set(requestId, { model, provider, connectionId, error });
    if (session) activeSessions.set(requestId, { ...session, requestId, status: "pending" });
    return requestId;
  },
  finishActiveSession: ({ requestId, status = "done" } = {}) => {
    const session = requestId ? activeSessions.get(requestId) : null;
    if (!session) return;
    session.status = status;
    session.completedAt = Date.now();
  },
  // The app's log line is derived from the usage history, so this member is a
  // no-op there too (src/lib/db/repos/usage/reporting.js).
  appendRequestLog: async () => {},
  saveRequestDetail: async (detail) => { requestDetails.push(detail); },
  saveRequestUsage: async (entry) => { usageEvents.push(entry); return true; },
  updateProviderConnection: async (id, data) => {
    const stored = connections.get(id);
    if (!stored) return null;
    const updated = { ...stored, ...data };
    connections.set(id, updated);
    return updated;
  },
  getSettings: async () => ({}),
  // The app's resolver merges the stored settings into the compression view the
  // core destructures. This suite never calls it and the app's settings schema
  // is DB-bound, so the member returns the stored view unchanged.
  resolveCompressionConfig: (settings = {}) => ({ ...settings }),
});

// The seam asserts only the members it calls. The contract's own validator
// checks the whole runtime once, so this fixture cannot silently fall behind a
// contract change.
assertChatCoreRuntime(runtime);

const REQUEST_ID = "0f8fad5b-d9cb-469f-a165-70867728950e";
const FIELDS = {
  provider: "openai", model: "gpt-4o", connection_id: "conn-secret-1", api_key_id: null,
  endpoint: "/v1/chat/completions?key=sk-leak", client_format: "openai", provider_format: "openai",
};

let fetchMock;
const posted = () => fetchMock.mock.calls.map(([url, init]) => ({ url, init, body: JSON.parse(init.body) }));
const spansOf = (call) => call.body.resourceSpans[0].scopeSpans[0].spans;
const attrs = (span) => Object.fromEntries(span.attributes.map((a) => [a.key, a.value.stringValue ?? a.value.intValue ?? a.value.doubleValue]));

beforeEach(() => {
  vi.clearAllMocks();
  repo.startTrace.mockImplementation(() => null);
  fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);
  otel.resetOtelForTests({ DURINDOOR_OTEL_ENDPOINT: "http://collector:4318", OTEL_EXPORTER_OTLP_HEADERS: "authorization=Bearer%20abc,bad key=x" });
});
afterEach(() => {
  vi.unstubAllGlobals();
  otel.resetOtelForTests({});
});

describe("configuration", () => {
  it("is off without an endpoint and when OTEL_SDK_DISABLED=true", () => {
    otel.resetOtelForTests({});
    expect(otel.isOtelEnabled()).toBe(false);
    otel.resetOtelForTests({ OTEL_EXPORTER_OTLP_ENDPOINT: "http://c:4318", OTEL_SDK_DISABLED: "true" });
    expect(otel.isOtelEnabled()).toBe(false);
    otel.resetOtelForTests({ OTEL_EXPORTER_OTLP_ENDPOINT: "file:///tmp/x" });
    expect(otel.isOtelEnabled()).toBe(false);
  });

  it("appends /v1/traces to a base endpoint and uses the traces endpoint as-is", async () => {
    for (const [env, url] of [
      [{ OTEL_EXPORTER_OTLP_ENDPOINT: "https://c:4318/" }, "https://c:4318/v1/traces"],
      [{ DURINDOOR_OTEL_ENDPOINT: "https://c/v1/traces" }, "https://c/v1/traces"],
      [{ OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: "https://c/custom" }, "https://c/custom"],
    ]) {
      otel.resetOtelForTests(env);
      fetchMock.mockClear();
      otel.otelStart("a", FIELDS);
      otel.otelFinish("a", { status: "ok" });
      await otel.flushOtel();
      expect(fetchMock.mock.calls[0][0]).toBe(url);
    }
  });

  it("disabled tracing leaves the timeline seam untouched", () => {
    otel.resetOtelForTests({});
    repo.startTrace.mockReturnValue("repo-id");
    expect(timeline.startTrace(FIELDS, { requestId: REQUEST_ID }, runtime)).toBe("repo-id");
    expect(repo.startTrace).toHaveBeenCalledWith(FIELDS);
    timeline.startTrace(FIELDS, {}, runtime);
    repo.startTrace.mockReturnValue(null);
    expect(timeline.startTrace(FIELDS, {}, runtime)).toBeNull();
  });
});

describe("routing spans", () => {
  it("exports one allowlisted span per attempt with TTFT, outcome and request-scoped trace id", async () => {
    const id = timeline.startTrace(FIELDS, { requestId: REQUEST_ID }, runtime);
    expect(id).toBeTruthy();
    timeline.record(id, { type: "route", summary: "openai to openai" }, runtime);
    timeline.record(id, { type: "error", summary: "prompt says: my password is hunter2" }, runtime);
    timeline.record(id, { type: "sse_chunk", payload: { content: "secret answer" } }, runtime);
    timeline.finishTrace(id, { status: "error" }, runtime);
    await otel.flushOtel();

    const [call] = posted();
    expect(call.init.headers).toMatchObject({ authorization: "Bearer abc", "Content-Type": "application/json" });
    expect(call.init.headers["bad key"]).toBeUndefined();
    const [span] = spansOf(call);
    expect(span.traceId).toBe(REQUEST_ID.replace(/-/g, ""));
    expect(span.spanId).toMatch(/^[0-9a-f]{16}$/);
    expect(span.status.code).toBe(2);
    expect(span.events.map((e) => e.name)).toEqual(["route", "error"]);
    const a = attrs(span);
    expect(a).toMatchObject({
      "gen_ai.provider.name": "openai", "gen_ai.request.model": "gpt-4o", "gen_ai.operation.name": "chat",
      "durindoor.endpoint": "/v1/chat/completions", "durindoor.outcome": "error",
    });
    expect(a["durindoor.ttft_ms"]).toBeDefined();
    const wire = call.init.body;
    for (const leak of ["hunter2", "secret answer", "conn-secret-1", "sk-leak", "openai to openai"]) {
      expect(wire).not.toContain(leak);
    }
  });

  it("fallback attempts of one request share the trace id but not the span id", async () => {
    for (const status of ["error", "ok"]) {
      const id = timeline.startTrace(FIELDS, { requestId: REQUEST_ID }, runtime);
      timeline.finishTrace(id, { status }, runtime);
    }
    await otel.flushOtel();
    const spans = spansOf(posted()[0]);
    expect(spans).toHaveLength(2);
    expect(new Set(spans.map((s) => s.traceId)).size).toBe(1);
    expect(new Set(spans.map((s) => s.spanId)).size).toBe(2);
    expect(spans.map((s) => s.status.code)).toEqual([2, 1]);
  });

  it("OTel-only ids never reach the timeline repo and skip SSE framing", () => {
    const id = timeline.startTrace(FIELDS, { requestId: REQUEST_ID }, runtime);
    const tap = timeline.attachClientFrameTap(id, "sse-lines", runtime);
    tap.onClientBytes(new TextEncoder().encode("data: {}\n\n"));
    timeline.record(id, { type: "route" }, runtime);
    timeline.finishTrace(id, { status: "ok" }, runtime);
    expect(repo.record).not.toHaveBeenCalled();
    expect(repo.finishTrace).not.toHaveBeenCalled();
  });

  it("repo-backed ids still persist to the timeline", () => {
    repo.startTrace.mockReturnValue("repo-1");
    const id = timeline.startTrace(FIELDS, {}, runtime);
    timeline.record(id, { type: "route" }, runtime);
    timeline.finishTrace(id, { status: "ok" }, runtime);
    expect(id).toBe("repo-1");
    expect(repo.record).toHaveBeenCalledWith("repo-1", { type: "route" });
    expect(repo.finishTrace).toHaveBeenCalledWith("repo-1", { status: "ok" });
  });
});

describe("failure isolation and bounds", () => {
  it("collector failures never throw and are dropped after repeated failures", async () => {
    fetchMock.mockRejectedValue(new Error("ECONNREFUSED"));
    otel.otelStart("x", FIELDS);
    otel.otelFinish("x", { status: "ok" });
    for (let i = 0; i < 6; i++) await expect(otel.flushOtel()).resolves.toBeUndefined();
    const s = otel.getOtelStats();
    expect(s.failures).toBe(5);
    expect(s.dropped).toBe(1);
    expect(s.buffered).toBe(0);
  });

  it("a non-2xx collector response counts as a failure", async () => {
    fetchMock.mockResolvedValue(new Response("nope", { status: 503 }));
    otel.otelStart("y", FIELDS);
    otel.otelFinish("y", {});
    await otel.flushOtel();
    expect(otel.getOtelStats()).toMatchObject({ failures: 1, exported: 0, buffered: 1 });
  });

  it("bounds the export buffer and drops oldest", () => {
    fetchMock.mockImplementation(() => new Promise(() => {})); // collector hangs
    for (let i = 0; i < 700; i++) {
      otel.otelStart(`s${i}`, FIELDS);
      otel.otelFinish(`s${i}`, {});
    }
    const s = otel.getOtelStats();
    expect(s.buffered).toBeLessThanOrEqual(512);
    expect(s.dropped).toBeGreaterThan(0);
  });

  it("shutdown flushes pending spans", async () => {
    otel.otelStart("z", FIELDS);
    otel.otelFinish("z", { status: "ok" });
    await otel.shutdownOtel();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(otel.getOtelStats().exported).toBe(1);
  });

  it("unknown ids and malformed events are ignored", () => {
    expect(() => {
      otel.otelEvent("missing", { type: "route" });
      otel.otelFinish("missing", {});
      otel.otelStart(null, FIELDS);
    }).not.toThrow();
    expect(otel.getOtelStats().buffered).toBe(0);
  });
});

describe("review fixes", () => {
  it("abandoned OTel-only ids are bounded by the active-span cap", () => {
    for (let i = 0; i < 2100; i++) timeline.startTrace(FIELDS, {}, runtime); // never finished (throw paths)
    expect(otel.getOtelStats().active).toBeLessThanOrEqual(2000);
  });

  it("otelFirstByte never throws", () => {
    expect(() => otel.otelFirstByte(undefined)).not.toThrow();
  });
});
