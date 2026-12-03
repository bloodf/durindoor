import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  mask: vi.fn(), mode: vi.fn(), search: vi.fn(), nlp: vi.fn(), audio: vi.fn(),
  strip: vi.fn(), media: vi.fn(), eligible: vi.fn(), discover: vi.fn(), withModalities: vi.fn(),
  prefetch: vi.fn(), ids: vi.fn(), salvage: vi.fn(), repair: vi.fn(), logger: vi.fn(),
}));
vi.mock("../../open-sse/services/contentMasking.js", () => ({ maskRequestContent: mocks.mask, normalizeMaskingMode: mocks.mode }));
vi.mock("../../open-sse/translator/concerns/searchRouting.js", () => ({ validateSearchRoute: mocks.search }));
vi.mock("../../open-sse/executors/nlpcloud.js", () => ({ chatbotRequest: mocks.nlp }));
vi.mock("../../open-sse/translator/validate.js", () => ({ validateInputAudio: mocks.audio }));
vi.mock("../../open-sse/utils/requestLogger.js", () => ({ createRequestLogger: mocks.logger }));
vi.mock("../../open-sse/translator/concerns/modality.js", () => ({ stripUnsupportedModalities: mocks.strip, hasMediaBlocks: mocks.media }));
vi.mock("../../open-sse/providers/nodeModalities.js", () => ({ getNodeReportedModalities: mocks.discover, hasStripEligibleMedia: mocks.eligible, withNodeModalities: mocks.withModalities }));
vi.mock("../../open-sse/translator/concerns/prefetch.js", () => ({ prefetchRemoteImages: mocks.prefetch }));
vi.mock("../../open-sse/translator/concerns/toolCall.js", () => ({ ensureToolCallIds: mocks.ids, salvageOrphanedToolResults: mocks.salvage, fixMissingToolResponses: mocks.repair }));

import { normalizeIngressRequest } from "../../open-sse/handlers/chatCore/requestNormalization.js";
import { FORMATS } from "../../open-sse/translator/formats.js";

let ctx;
let logger;
beforeEach(() => {
  vi.resetAllMocks();
  logger = { logClientRawRequest: vi.fn(), logRawRequest: vi.fn() };
  mocks.logger.mockResolvedValue(logger);
  mocks.mode.mockImplementation(mode => ["off", "warn", "mask"].includes(mode) ? mode : null);
  mocks.mask.mockImplementation(body => ({ body, total: 0, counts: {} }));
  mocks.prefetch.mockResolvedValue(0);
  ctx = {
    body: { messages: [{ role: "user", content: "hello" }] },
    clientRawRequest: { body: { messages: [] }, endpoint: "/v1/chat/completions", headers: { session: "one" } },
    log: { warn: vi.fn(), debug: vi.fn() }, finishTimeline: vi.fn(),
    createErrorResult: vi.fn((status, message) => ({ status, message })),
    sourceFormat: FORMATS.OPENAI, targetFormat: FORMATS.CLAUDE,
    cleanModel: "model", cleanUpstreamModel: "upstream", stream: true,
    provider: "test", credentials: {}, passthrough: false,
    effectiveModelCapabilities: { vision: true, audioInput: true, pdf: true },
    buildChatProxyOptions: vi.fn(() => ({ proxy: true })), abortSignal: new AbortController().signal,
  };
});

async function expectEarly(status, message, timeline = ["error", "error", message]) {
  expect(await normalizeIngressRequest(ctx)).toEqual({ result: { status, message } });
  expect(ctx.finishTimeline).toHaveBeenCalledWith(...timeline);
  expect(mocks.ids).not.toHaveBeenCalled();
}

describe("request normalization stage", () => {
  it("returns the replacement body and logger, preserving logging, discovery and tool repair order", async () => {
    const masked = { messages: [{ role: "user", content: "masked" }] };
    const rawMasked = { messages: [{ role: "user", content: "raw masked" }] };
    ctx.contentMasking = { mode: "mask" };
    mocks.mask.mockReturnValueOnce({ body: masked, total: 1, counts: { secret: 1 } })
      .mockReturnValueOnce({ body: rawMasked });
    ctx.effectiveModelCapabilities.vision = false;
    mocks.eligible.mockReturnValue(true);
    mocks.discover.mockResolvedValue({ vision: true });
    const caps = { vision: true };
    mocks.withModalities.mockReturnValue(caps);
    mocks.strip.mockReturnValue(true);
    mocks.prefetch.mockResolvedValue(2);
    mocks.ids.mockImplementation(body => { body.ids = true; });
    mocks.salvage.mockImplementation(body => { expect(body.ids).toBe(true); body.salvaged = true; });
    mocks.repair.mockImplementation(body => { expect(body.salvaged).toBe(true); body.repaired = true; });
    const result = await normalizeIngressRequest(ctx);
    expect(result).toEqual({ body: masked, reqLogger: logger });
    expect(result.body.repaired).toBe(true);
    expect(ctx.credentials.rawHeaders).toBe(ctx.clientRawRequest.headers);
    expect(logger.logClientRawRequest).toHaveBeenCalledWith(ctx.clientRawRequest.endpoint, rawMasked, ctx.clientRawRequest.headers);
    expect(logger.logRawRequest).toHaveBeenCalledWith(masked);
    expect(mocks.logger).toHaveBeenCalledWith(ctx.sourceFormat, ctx.targetFormat, "model");
    expect(mocks.strip).toHaveBeenCalledWith(masked, ctx.sourceFormat, caps);
    expect(mocks.discover).toHaveBeenCalledWith("test", "model", ctx.credentials, { proxyOptions: { proxy: true }, signal: ctx.abortSignal });
    expect(mocks.ids).toHaveBeenCalledWith(masked, ctx.targetFormat);
    expect(mocks.prefetch.mock.invocationCallOrder[0]).toBeLessThan(mocks.ids.mock.invocationCallOrder[0]);
    expect(logger.logRawRequest.mock.invocationCallOrder[0]).toBeLessThan(mocks.search.mock.invocationCallOrder[0]);
  });

  it("warns on unknown masking mode and skips masking", async () => {
    ctx.contentMasking = { mode: "unknown" };
    await normalizeIngressRequest(ctx);
    expect(ctx.log.warn).toHaveBeenCalledWith("MASKING", expect.stringContaining("unknown"));
    expect(mocks.mask).not.toHaveBeenCalled();
  });

  it("fails closed when masking throws", async () => {
    ctx.contentMasking = { mode: "mask" };
    mocks.mask.mockImplementation(() => { throw new Error("mask failure"); });
    await expectEarly(500, "Content masking failed; request not sent", ["error", "error", "content masking failed"]);
    expect(mocks.logger).not.toHaveBeenCalled();
  });

  it("fails open when warning detection throws", async () => {
    ctx.contentMasking = { mode: "warn" };
    mocks.mask.mockImplementation(() => { throw new Error("mask failure"); });
    expect(await normalizeIngressRequest(ctx)).toEqual({ body: ctx.body, reqLogger: logger });
    expect(ctx.log.warn).toHaveBeenCalledWith("MASKING", "failed: mask failure");
  });

  it("detects in warn mode without masking the raw log snapshot", async () => {
    ctx.contentMasking = { mode: "warn" };
    mocks.mask.mockReturnValue({ body: ctx.body, total: 1, counts: { email: 1 } });
    await normalizeIngressRequest(ctx);
    expect(mocks.mask).toHaveBeenCalledTimes(1);
    expect(logger.logClientRawRequest).toHaveBeenCalledWith(ctx.clientRawRequest.endpoint, ctx.clientRawRequest.body, ctx.clientRawRequest.headers);
    expect(ctx.log.warn).toHaveBeenCalledWith("MASKING", "detected 1 (email:1)");
  });

  it("rejects search routing errors before changing credentials", async () => {
    mocks.search.mockReturnValue("search unsupported");
    await expectEarly(400, "search unsupported");
    expect(ctx.credentials).toEqual({});
    expect(mocks.audio).not.toHaveBeenCalled();
  });

  it.each(["media", "tools", "functions"])("rejects NLP Cloud %s before stripping", async kind => {
    ctx.provider = "nlpcloud";
    if (kind === "media") mocks.media.mockReturnValue(true);
    else ctx.body[kind] = [{}];
    await expectEarly(400, "NLP Cloud supports text conversations only");
    expect(mocks.nlp).not.toHaveBeenCalled();
    expect(mocks.strip).not.toHaveBeenCalled();
  });

  it("returns NLP Cloud validation errors", async () => {
    ctx.provider = "nlpcloud";
    mocks.nlp.mockImplementation(() => { throw new Error("invalid text"); });
    await expectEarly(400, "invalid text");
    expect(mocks.nlp).toHaveBeenCalledWith(ctx.body, true);
  });

  it("continues after valid NLP Cloud input", async () => {
    ctx.provider = "nlpcloud";
    expect((await normalizeIngressRequest(ctx)).body).toBe(ctx.body);
    expect(mocks.nlp).toHaveBeenCalledWith(ctx.body, true);
  });

  it("rejects original audio before stripping", async () => {
    mocks.audio.mockReturnValue("unsupported audio");
    await expectEarly(400, "unsupported audio");
    expect(mocks.audio).toHaveBeenCalledWith(ctx.body, ctx.sourceFormat, ctx.targetFormat, "upstream");
    expect(mocks.strip).not.toHaveBeenCalled();
  });

  it.each([false, true])("returns aborted prefetch (signal aborted: %s)", async aborted => {
    const controller = new AbortController();
    ctx.abortSignal = controller.signal;
    if (aborted) controller.abort();
    mocks.prefetch.mockRejectedValue(Object.assign(new Error("fetch"), { name: aborted ? "Error" : "AbortError" }));
    await expectEarly(499, "Request aborted", ["aborted", "abort", "image prefetch aborted"]);
  });

  it("warns and continues after other prefetch failures", async () => {
    mocks.prefetch.mockRejectedValue(new Error("fetch failed"));
    expect((await normalizeIngressRequest(ctx)).body).toBe(ctx.body);
    expect(ctx.log.warn).toHaveBeenCalledWith("MODALITY", "image prefetch failed: fetch failed");
    expect(mocks.repair).toHaveBeenCalledWith(ctx.body);
  });

  it.each(["ollama", "ollama-local"])("uses base64 image target for %s", async provider => {
    ctx.provider = provider;
    await normalizeIngressRequest(ctx);
    expect(mocks.prefetch).toHaveBeenCalledWith(ctx.body, ctx.sourceFormat, FORMATS.OLLAMA, { signal: ctx.abortSignal });
  });

  it("skips modality work for passthrough while retaining tool repair", async () => {
    ctx.passthrough = true;
    ctx.clientRawRequest = null;
    ctx.credentials = null;
    expect(await normalizeIngressRequest(ctx)).toEqual({ body: ctx.body, reqLogger: logger });
    expect(logger.logClientRawRequest).not.toHaveBeenCalled();
    expect(mocks.strip).not.toHaveBeenCalled();
    expect(mocks.prefetch).not.toHaveBeenCalled();
    expect(mocks.repair).toHaveBeenCalledWith(ctx.body);
  });

  it("propagates logger and discovery failures without manufacturing an early response", async () => {
    mocks.logger.mockRejectedValueOnce(new Error("logger failed"));
    await expect(normalizeIngressRequest(ctx)).rejects.toThrow("logger failed");
    ctx.effectiveModelCapabilities.pdf = false;
    mocks.eligible.mockReturnValue(true);
    mocks.discover.mockRejectedValue(new Error("discovery failed"));
    await expect(normalizeIngressRequest(ctx)).rejects.toThrow("discovery failed");
    expect(ctx.finishTimeline).not.toHaveBeenCalled();
    expect(mocks.ids).not.toHaveBeenCalled();
  });
});
