import { chatCoreRuntime } from "../../src/sse/services/chatCoreRuntime.js";
// #2266 / #2034: the Kiro work-marker tap must use the shared SSE reader.
// Network and persistence are synthetic. Selection, the Kiro executor, translation
// and the account loop are production code. No live provider is called.
import "../translator/registerAll.js";
import { existsSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_PENDING_SSE_LINE_BYTES } from "../../open-sse/utils/pendingSseLine.js";

const FROZEN_FIELD_LINE = "const FIELD = /(?:startsWith|indexOf)\\(\\s*[\"'`](?:data|event):|\\/\\^(?:\\\\s\\*)?(?:data|event):|sseLineData\\(/;";
const FROZEN_SPLIT_LINE = "const SPLIT = /\\.split\\(\\s*(?:[\"'`](?:\\\\r)?\\\\n|\\/[^/\\n]*\\\\[rn])|(?:indexOf|lastIndexOf)\\(\\s*[\"'`](?:\\\\r)?\\\\n|\\/\\\\r\\?\\\\n\\\\r\\?\\\\n\\/|\\(\\?:\\\\r\\\\n\\|/;";

const encoder = new TextEncoder();
const trustedError = {
  message: "Kiro stream ended before messageStopEvent",
  type: "stream_error",
};

function bytesOf(text) {
  return encoder.encode(text);
}

function frameText(payload, eol = "\n") {
  return `data: ${JSON.stringify(payload)}${eol}${eol}`;
}

function trustedFrame(eol = "\n", extra = {}) {
  return frameText({ error: trustedError, upstreamPartialOutput: true, ...extra }, eol);
}

function concatBytes(parts) {
  const size = parts.reduce((sum, part) => sum + part.byteLength, 0);
  const out = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

function sameBytes(left, right) {
  if (left.byteLength !== right.byteLength) return false;
  for (let index = 0; index < left.byteLength; index += 1) {
    if (left[index] !== right[index]) return false;
  }
  return true;
}

function cutBytes(bytes, cuts) {
  const points = [...new Set([0, ...cuts, bytes.length])].sort((left, right) => left - right);
  const parts = [];
  for (let index = 0; index < points.length - 1; index += 1) {
    if (points[index] === points[index + 1]) continue;
    parts.push(bytes.subarray(points[index], points[index + 1]));
  }
  return parts;
}

function openStream(chunks, hooks = {}) {
  let index = 0;
  return new ReadableStream({
    pull(controller) {
      if (hooks.errorAt != null && index === hooks.errorAt) {
        controller.error(hooks.error);
        return;
      }
      if (index >= chunks.length) {
        if (!hooks.hold) controller.close();
        return;
      }
      controller.enqueue(chunks[index]);
      index += 1;
    },
    cancel(reason) {
      hooks.onCancel?.(reason);
    },
  });
}

async function readTap(chunks, hooks) {
  const { tapExecutorOutcomeFrames } = await import("../../open-sse/handlers/chatCore/streamingHandler.js");
  const evidence = { partialOutput: false };
  const source = chunks.map((chunk) => (chunk instanceof Uint8Array ? chunk : bytesOf(chunk)));
  const output = [];
  let failure = null;
  const body = tapExecutorOutcomeFrames(openStream(source, hooks), evidence);
  const reader = body.getReader();
  try {
    while (true) {
      const step = await reader.read();
      if (step.done) break;
      output.push(step.value);
    }
  } catch (error) {
    failure = error;
  }
  return { evidence, output, failure, source };
}

function expectForwarded(result) {
  expect(result.failure).toBeNull();
  expect(sameBytes(concatBytes(result.output), concatBytes(result.source))).toBe(true);
}

const mocks = vi.hoisted(() => ({
  saveRequestUsage: vi.fn(async () => {}),
  saveRequestDetail: vi.fn(async () => {}),
  network: vi.fn(),
  rows: [],
  settings: {},
  getProviderConnections: vi.fn(),
  getProviderConnectionById: vi.fn(),
  updateProviderConnection: vi.fn(),
  getSettings: vi.fn(),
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
  trackPendingRequest: vi.fn(),
  finishActiveSession: vi.fn(),
  appendRequestLog: vi.fn(async () => {}),
  saveRequestDetail: mocks.saveRequestDetail,
  saveRequestUsage: mocks.saveRequestUsage,
  recordTokenSaverEvent: vi.fn(async () => {}),
}));

describe("Kiro outcome tap uses the central SSE reader (#2266)", () => {
  const handlerUrl = new URL("../../open-sse/handlers/chatCore/streamingHandler.js", import.meta.url);
  const inventoryUrl = new URL("./review-x-sse-final.test.js", import.meta.url);

  it("keeps the inventory detectors and no longer excepts the streaming handler", () => {
    const inventory = readFileSync(inventoryUrl, "utf8");
    const handler = readFileSync(handlerUrl, "utf8");
    const fieldLine = inventory.split("\n").find((line) => line.startsWith("const FIELD = "));
    const splitLine = inventory.split("\n").find((line) => line.startsWith("const SPLIT = "));
    expect(fieldLine).toBe(FROZEN_FIELD_LINE);
    expect(splitLine).toBe(FROZEN_SPLIT_LINE);
    const field = new Function(`return ${fieldLine.slice("const FIELD = ".length, -1)}`)();
    const split = new Function(`return ${splitLine.slice("const SPLIT = ".length, -1)}`)();
    expect(field.test(handler) && split.test(handler)).toBe(false);
    expect(handler).toContain('from "../../utils/sseFrames.js"');
    expect(handler).toContain("createSseFrameReader()");
    expect(inventory).not.toContain('"handlers/chatCore/streamingHandler.js"');
    for (const key of [
      "utils/stream.js",
      "utils/ollamaTransform.js",
      "transformer/streamToJsonConverter.js",
      "handlers/chatCore/proxyTimelineFrame.js",
      "translator/response/kiro-to-openai.js",
      "utils/kiroCreateResponse.js",
      "utils/emptyStreamTerminal.js",
      "utils/streamTerminal.js",
    ]) {
      expect(inventory).toContain(`"${key}"`);
    }
    expect(inventory).toContain('delete ALLOWED["executors/codebuddy-protocol.js"]');
    expect(inventory).toContain("inner-ai kiro lmarena");
    expect(inventory).toContain("executors/${name}.js");
    for (const name of [
      "kiro-credit-cooldown-2664.test.js",
      "provider-retry-delay-settings-2895.test.js",
      "kiro-exception-terminal-19723.test.js",
      "verify-kiro-contention-1636-2034.test.js",
      "review-x-sse-final.test.js",
    ]) {
      expect(existsSync(new URL(`./${name}`, import.meta.url))).toBe(true);
    }
  });

  it("forwards every byte of a marker split on UTF-8 and CRLF boundaries", async () => {
    const wire = trustedFrame("\r\n").replace("messageStopEvent", "arrêt before messageStopEvent");
    const bytes = bytesOf(wire);
    const charCut = bytes.indexOf(0xc3);
    expect(charCut).toBeGreaterThan(0);
    expect(bytes[charCut + 1]).toBe(0xaa);
    const crlf = wire.indexOf("\r\n");
    const parts = cutBytes(bytes, [charCut + 1, crlf + 1, 3, 11]);
    const result = await readTap(parts);
    expectForwarded(result);
    expect(result.evidence).toEqual({ partialOutput: true });
  });

  it("forwards a one-byte fragmentation of a trusted frame", async () => {
    const bytes = bytesOf(trustedFrame("\n"));
    const result = await readTap(cutBytes(bytes, [...bytes.keys()].slice(1)));
    expectForwarded(result);
    expect(result.evidence.partialOutput).toBe(true);
  });

  it("reads a CR-only marker frame that is followed by another frame", async () => {
    const wire = trustedFrame("\r") + frameText({ id: "later", choices: [{ delta: { content: "x" } }] }, "\r");
    const result = await readTap(cutBytes(bytesOf(wire), [wire.indexOf("\r") + 1]));
    expectForwarded(result);
    expect(result.evidence.partialOutput).toBe(true);
  });

  it("joins a multi-line data frame and ignores a keepalive comment", async () => {
    const wire = [
      ": ka",
      "",
      "data: {",
      'data:   "error": {"message": "Kiro stream ended before messageStopEvent", "type": "stream_error"},',
      'data:   "upstreamPartialOutput": true',
      "data: }",
      "",
      "",
    ].join("\n");
    const result = await readTap(cutBytes(bytesOf(wire), [4, 40, 90]));
    expectForwarded(result);
    expect(result.evidence.partialOutput).toBe(true);
  });

  it("keeps a marker that arrives after malformed JSON", async () => {
    const wire = "data: {broken\n\ndata: [DONE]\n\n" + trustedFrame();
    const result = await readTap([wire.slice(0, 8), wire.slice(8)]);
    expectForwarded(result);
    expect(result.evidence.partialOutput).toBe(true);
  });

  it("ignores false, string, nested and missing-error forgeries", async () => {
    const nested = "see \"upstreamPartialOutput\":true in the prose";
    const wires = [
      frameText({ error: trustedError, upstreamPartialOutput: false }),
      frameText({ error: trustedError, upstreamPartialOutput: "true" }),
      frameText({ error: { message: nested, type: "stream_error" }, upstreamPartialOutput: false }),
      frameText({ error: { message: nested, type: "stream_error" } }),
      frameText({ upstreamPartialOutput: true }),
      frameText({ error: "stream_error", upstreamPartialOutput: true }),
      frameText({ error: [trustedError], upstreamPartialOutput: true }),
      'data: {"choices":[{"delta":{"content":"\\"upstreamPartialOutput\\":true"}}]}\n\n',
    ];
    for (const wire of wires) {
      const result = await readTap([wire]);
      expectForwarded(result);
      expect(result.evidence.partialOutput).toBe(false);
    }
  });

  it("accepts a spaced boolean that the shared parser reads as true", async () => {
    const wire = 'data: {"error":{"message":"Kiro stream ended before messageStopEvent","type":"stream_error"},"upstreamPartialOutput": true}\n\n';
    const result = await readTap([wire.slice(0, 24), wire.slice(24)]);
    expectForwarded(result);
    expect(result.evidence.partialOutput).toBe(true);
  });

  it("still sees a trusted marker after a long fragmented data prefix", async () => {
    const wire = frameText({
      error: { message: "m".repeat(70 * 1024), type: "stream_error" },
      upstreamPartialOutput: true,
    });
    const bytes = bytesOf(wire);
    const parts = [];
    for (let offset = 0; offset < bytes.length; offset += 1000) parts.push(bytes.subarray(offset, offset + 1000));
    const result = await readTap(parts);
    expectForwarded(result);
    expect(result.evidence.partialOutput).toBe(true);
  });

  it("forwards an over-cap frame without treating it as a marker, then reads the next frame", async () => {
    const huge = new Uint8Array(MAX_PENDING_SSE_LINE_BYTES + 8);
    huge.fill(0x61);
    const head = bytesOf("data: ");
    const oversize = concatBytes([head, huge]);
    const marker = bytesOf(trustedFrame());
    const result = await readTap([oversize, marker]);
    expectForwarded(result);
    expect(result.evidence.partialOutput).toBe(true);
    expect(createHash("sha256").update(concatBytes(result.output)).digest("hex")).toBe(
      createHash("sha256").update(concatBytes([oversize, marker])).digest("hex"),
    );
  }, 30_000);

  it("releases the first bytes before the frame is complete", async () => {
    const { tapExecutorOutcomeFrames } = await import("../../open-sse/handlers/chatCore/streamingHandler.js");
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    let pulls = 0;
    const source = new ReadableStream({
      async pull(controller) {
        pulls += 1;
        if (pulls === 1) {
          controller.enqueue(bytesOf('data: {"error":{"message":"'));
          await gate;
          controller.enqueue(bytesOf('Kiro","type":"stream_error"},"upstreamPartialOutput":true}\n\n'));
          return;
        }
        controller.close();
      },
    });
    const evidence = { partialOutput: false };
    const reader = tapExecutorOutcomeFrames(source, evidence).getReader();
    const first = await reader.read();
    expect(pulls).toBe(1);
    expect(new TextDecoder().decode(first.value)).toBe('data: {"error":{"message":"');
    expect(evidence.partialOutput).toBe(false);
    release();
    const rest = [];
    while (true) {
      const step = await reader.read();
      if (step.done) break;
      rest.push(step.value);
    }
    expect(new TextDecoder().decode(concatBytes(rest))).toBe('Kiro","type":"stream_error"},"upstreamPartialOutput":true}\n\n');
    expect(evidence.partialOutput).toBe(true);
  });

  it("forwards cancel to the provider body", async () => {
    const reason = new DOMException("client gone", "AbortError");
    let seen;
    const { tapExecutorOutcomeFrames } = await import("../../open-sse/handlers/chatCore/streamingHandler.js");
    const evidence = { partialOutput: false };
    const source = openStream([bytesOf("data: {\"hold\":1}\n")], {
      hold: true,
      onCancel(value) { seen = value; },
    });
    const reader = tapExecutorOutcomeFrames(source, evidence).getReader();
    const first = await reader.read();
    expect(first.done).toBe(false);
    await reader.cancel(reason);
    expect(seen).toBe(reason);
    expect(evidence.partialOutput).toBe(false);
  });

  it("does not swallow a provider body error", async () => {
    const error = new Error("upstream body failed");
    error.code = "ECONNRESET";
    const result = await readTap([bytesOf(frameText({ id: "chunk" }))], { errorAt: 1, error });
    expect(result.failure).toBe(error);
    expect(result.output).toHaveLength(1);
    expect(result.evidence.partialOutput).toBe(false);
  });
});

describe("streaming handler holder (#2034)", () => {
  async function run(provider, chunks, body = { messages: [] }) {
    const { buildOnStreamComplete, handleStreamingResponse } = await import("../../open-sse/handlers/chatCore/streamingHandler.js");
    const { createStreamController } = await import("../../open-sse/utils/streamHandler.js");
    const onEmptyStream = vi.fn();
    const ctx = {
      provider,
      model: "model",
      connectionId: "account-a",
      requestStartTime: Date.now(),
      body,
      stream: true,
      clientRawRequest: { endpoint: "/v1/chat/completions" },
      reqTag: "T",
      log: null,
      onEmptyStream,
    };
    const callbacks = buildOnStreamComplete({ ...(ctx), runtime: chatCoreRuntime });
    let cancelReason = "not-cancelled";
    const providerResponse = new Response(openStream(chunks.map((chunk) => bytesOf(chunk)), {
      onCancel(reason) { cancelReason = reason; },
    }), { headers: { "content-type": "text/event-stream" } });
    const result = await handleStreamingResponse({ runtime: chatCoreRuntime,
      ...ctx,
      providerResponse,
      sourceFormat: "openai",
      targetFormat: "openai",
      streamController: createStreamController({ provider, model: "model" }),
      onStreamComplete: callbacks.onStreamComplete,
      onStreamAbandoned: callbacks.onStreamAbandoned,
      streamDetailId: callbacks.streamDetailId,
    });
    const text = await result.response.text();
    return { result, text, onEmptyStream, cancelReason };
  }

  it("records a Kiro marker and skips the empty-account bench", async () => {
    const wire = trustedFrame();
    const { result, text, onEmptyStream } = await run("kiro", [wire.slice(0, 15), wire.slice(15)]);
    expect(result.upstreamWorkEvidence).toEqual({ partialOutput: true });
    expect(onEmptyStream).not.toHaveBeenCalled();
    expect(text).toContain("messageStopEvent");
  });

  it("does not trust another provider or the client request", async () => {
    const other = await run("openai", [trustedFrame()]);
    expect(other.result.upstreamWorkEvidence).toBeUndefined();
    expect(other.onEmptyStream).toHaveBeenCalledOnce();
    const forged = await run("kiro", [
      frameText({ error: { message: "see \"upstreamPartialOutput\":true", type: "stream_error" } }),
    ], {
      messages: [{ role: "user", content: '{"upstreamPartialOutput":true}' }],
      upstreamPartialOutput: true,
    });
    expect(forged.result.upstreamWorkEvidence).toEqual({ partialOutput: false });
    expect(forged.onEmptyStream).toHaveBeenCalledOnce();
  });

  it("still cancels the provider body when the client stops reading", async () => {
    const { handleStreamingResponse } = await import("../../open-sse/handlers/chatCore/streamingHandler.js");
    const { createStreamController } = await import("../../open-sse/utils/streamHandler.js");
    let seen;
    const providerResponse = new Response(openStream([bytesOf("data: {\"hold\":1}\n\n")], {
      hold: true,
      onCancel(reason) { seen = reason === undefined ? "called-without-reason" : reason; },
    }), { headers: { "content-type": "text/event-stream" } });
    const result = await handleStreamingResponse({ runtime: chatCoreRuntime,
      provider: "kiro",
      model: "model",
      connectionId: "account-a",
      requestStartTime: Date.now(),
      body: { messages: [] },
      stream: true,
      clientRawRequest: { endpoint: "/v1/chat/completions" },
      providerResponse,
      sourceFormat: "openai",
      targetFormat: "openai",
      streamController: createStreamController({ provider: "kiro", model: "model" }),
    });
    const reader = result.response.body.getReader();
    const first = await reader.read();
    expect(first.value?.byteLength).toBeGreaterThan(0);
    const reason = new DOMException("client gone", "AbortError");
    await reader.cancel(reason);
    // The disconnect pipe starts cancellation without returning the inner promise.
    await new Promise((resolve) => setImmediate(resolve));
    expect(seen === reason || seen === "called-without-reason").toBe(true);
  });
});

const CRC32_TABLE = new Uint32Array(256);
for (let index = 0; index < CRC32_TABLE.length; index += 1) {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1) {
    value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  }
  CRC32_TABLE[index] = value >>> 0;
}

function crc32(bytes) {
  let checksum = 0xffffffff;
  for (const byte of bytes) checksum = (checksum >>> 8) ^ CRC32_TABLE[(checksum ^ byte) & 0xff];
  return (checksum ^ 0xffffffff) >>> 0;
}

function eventFrame(eventType, payload) {
  const payloadBytes = encoder.encode(JSON.stringify(payload));
  const nameBytes = encoder.encode(":event-type");
  const valueBytes = encoder.encode(eventType);
  const headerLength = 1 + nameBytes.length + 1 + 2 + valueBytes.length;
  const totalLength = 12 + headerLength + payloadBytes.length + 4;
  const bytes = new Uint8Array(totalLength);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, totalLength, false);
  view.setUint32(4, headerLength, false);
  view.setUint32(8, crc32(bytes.subarray(0, 8)), false);
  let offset = 12;
  bytes[offset] = nameBytes.length;
  offset += 1;
  bytes.set(nameBytes, offset);
  offset += nameBytes.length;
  bytes[offset] = 7;
  offset += 1;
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

describe("real Kiro pipeline through the central reader (#2034)", () => {
  const NOW = Date.parse("2026-11-27T23:49:25.752Z");
  let MODEL;
  let ROLE;

  function row(id, priority) {
    return {
      id,
      provider: "kiro",
      authType: "apikey",
      apiKey: `synthetic-${id}`,
      isActive: true,
      priority,
      backoffLevel: 0,
      providerSpecificData: {
        authMethod: "api_key",
        connectionProxyEnabled: true,
        connectionProxyUrl: `http://${id}.invalid:8080`,
      },
    };
  }

  beforeEach(async () => {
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
    ({ getDefaultModel: MODEL } = await import("../../open-sse/config/providerModels.js"));
    MODEL = MODEL("kiro");
    ({ ROLE } = await import("../../open-sse/translator/schema/index.js"));
  });

  afterEach(async () => {
    const { __clearRefreshDedupCacheForTesting } = await import("../../open-sse/services/tokenRefresh/dedup.js");
    __clearRefreshDedupCacheForTesting();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  async function runChat({ format, frames, bodyExtra = {} }) {
    const { handleSingleModelChat } = await import("../../src/sse/handlers/chat/singleModel.js");
    mocks.network.mockImplementation(async (url, init) => {
      if (String(url).includes("getUsageLimits")) return Response.json({ usageBreakdownList: [] });
      if (init?.headers?.Authorization === "Bearer synthetic-account-b") {
        return response([
          eventFrame("assistantResponseEvent", { content: "sibling completed" }),
          eventFrame("messageStopEvent", {}),
        ]);
      }
      return response(frames);
    });
    const requestBody = {
      model: `kiro/${MODEL}`,
      messages: [{ role: ROLE.USER, content: "test" }],
      stream: true,
      ...bodyExtra,
      ...(format === "claude" ? { system: "Synthetic test" } : {}),
    };
    const result = await handleSingleModelChat(
      requestBody,
      `kiro/${MODEL}`,
      null,
      new Request(`http://gateway.invalid/v1/${format === "claude" ? "messages" : "chat/completions"}`),
      null,
      null,
      null,
      { settings: mocks.settings, preResolvedCapabilities: {} },
    );
    const text = await result.text();
    const sends = mocks.network.mock.calls.filter(([url]) => String(url).includes("generateAssistantResponse"));
    return { result, text, sends };
  }

  function expectTerminal(outcome, { flagged }) {
    expect(outcome.sends).toHaveLength(1);
    expect(outcome.sends[0][1].headers.Authorization).toBe("Bearer synthetic-account-a");
    // Metered work has no client text, so the early-EOF peek would replay it
    // unless the holder flags the response. Partial text is already visible,
    // so the peek stops the sibling before that flag is copied.
    if (flagged) expect(outcome.result.upstreamPartialOutput).toBe(true);
    expect(outcome.text).toMatch(/"error"/);
    expect(outcome.text).not.toContain("upstreamPartialOutput");
    expect(outcome.text).not.toContain('"finish_reason":"stop"');
    expect(outcome.text).not.toContain('"stop_reason":"end_turn"');
    expect(mocks.updateProviderConnection).not.toHaveBeenCalled();
    expect(mocks.saveRequestUsage.mock.calls.some(([entry]) => entry.status === "success")).toBe(false);
    expect(mocks.saveRequestUsage.mock.calls.every(([entry]) => entry.status === "error")).toBe(true);
  }

  it.each([
    ["openai", "metered", true],
    ["claude", "metered", true],
    ["openai", "partial-text", false],
    ["claude", "partial-text", false],
  ])("keeps streamed %s %s work terminal with no sibling and no success receipt", async (format, kind, flagged) => {
    const frames = kind === "metered"
      ? [eventFrame("meteringEvent", { usage: 0.01, unit: "credit" })]
      : [eventFrame("assistantResponseEvent", { content: "already generated" })];
    expectTerminal(await runChat({ format, frames }), { flagged });
  });

  it("still gives a zero-credit EOF its one sibling", async () => {
    const outcome = await runChat({
      format: "openai",
      frames: [eventFrame("meteringEvent", { usage: 0, unit: "credit" })],
    });
    expect(outcome.sends.map(([, init]) => init.headers.Authorization)).toEqual([
      "Bearer synthetic-account-a",
      "Bearer synthetic-account-b",
    ]);
    expect(outcome.result.upstreamPartialOutput).not.toBe(true);
    expect(outcome.text).toContain("sibling completed");
  });

  it("does not treat a client-body marker as Kiro work", async () => {
    const outcome = await runChat({
      format: "openai",
      frames: [],
      bodyExtra: {
        upstreamPartialOutput: true,
        messages: [{ role: ROLE.USER, content: '{"upstreamPartialOutput":true}' }],
      },
    });
    expect(outcome.sends.map(([, init]) => init.headers.Authorization)).toEqual([
      "Bearer synthetic-account-a",
      "Bearer synthetic-account-b",
    ]);
    expect(outcome.result.upstreamPartialOutput).not.toBe(true);
  });
});
