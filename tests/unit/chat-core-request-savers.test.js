import { beforeEach, describe, expect, it, vi } from "vitest";
import { FORMATS } from "../../open-sse/translator/formats.js";

const mocks = vi.hoisted(() => ({ seam: vi.fn(), pxpipe: vi.fn(), identity: vi.fn() }));
vi.mock("../../open-sse/handlers/chatCore/compressionHook.js", () => ({ runCompressionSeam: mocks.seam }));
vi.mock("../../open-sse/rtk/pxpipe.js", () => ({
  compressWithPxpipe: mocks.pxpipe,
  normalizePxpipeResult: (result) => result || { summary: { applied: false } },
}));
vi.mock("../../open-sse/services/identitySanitizer.js", () => ({ sanitizeIdentity: mocks.identity }));
import { applyRequestSavers, compressRtkGated } from "../../open-sse/handlers/chatCore/requestSavers.js";

function context(overrides = {}) {
  return {
    translatedBody: { messages: [{ role: "user", content: "Hello" }] },
    provider: "openai", runRtk: false, tokenSaverEnabled: false,
    finalFormat: FORMATS.OPENAI, sourceFormat: FORMATS.OPENAI,
    headroomDiagnostics: {}, comboPrompts: [],
    effectiveModelCapabilities: { contextWindow: 100000 }, executor: {}, requestContext: {},
    log: { info: vi.fn(), warn: vi.fn() }, cleanModel: "test", cleanUpstreamModel: "test",
    ...overrides,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.identity.mockImplementation(body => body);
  mocks.seam.mockImplementation(async body => ({ body, headerValue: null }));
  mocks.pxpipe.mockResolvedValue({ summary: { applied: false } });
});

describe("final-body request savers", () => {
  it("returns the original body and inactive telemetry when savers are disabled", async () => {
    const ctx = context();
    const result = await applyRequestSavers(ctx);
    expect(result).toEqual({ translatedBody: ctx.translatedBody, xf: [], rtkStats: null,
      compressionHeaderValue: null, compressionStats: null, pxpipeSummary: null });
    expect(result.translatedBody).toBe(ctx.translatedBody);
    expect(mocks.seam).not.toHaveBeenCalled();
    expect(compressRtkGated(ctx.translatedBody, false)).toBeNull();
  });

  it("returns replacement body, savings, cursor RTK and headroom events in order", async () => {
    const events = [];
    const compressed = { messages: [{ role: "user", content: "short" }] };
    mocks.seam.mockImplementation(async () => { events.push("stack"); return { body: compressed, headerValue: "dedup" }; });
    const ctx = context({ provider: "cursor", tokenSaverEnabled: true, compressionEnabled: true,
      translatedBody: { messages: [{ role: "user", content: "long ".repeat(100) }] },
      preTranslateRtk: { hits: ["tool"], bytesBefore: 100, bytesAfter: 40 },
      headroomStats: { tokens_before: 100, tokens_after: 50, tokens_saved: 50 },
      headroomDiagnostics: { before: { bodyBytes: 200 }, after: { bodyBytes: 100 } },
      headroomDurationMs: 4, onHeadroomEvent: event => { events.push(event); },
      executor: { resolveEffectiveOutputReservation: vi.fn(() => 50) },
    });
    const result = await applyRequestSavers(ctx);
    expect(events[0]).toMatchObject({ applied: true, tokensSaved: 50, bodyBytesBefore: 200, durationMs: 4 });
    expect(events[1]).toBe("stack");
    expect(result.translatedBody).toBe(compressed);
    expect(result.rtkStats).toBe(ctx.preTranslateRtk);
    expect(result.xf).toEqual(["RTK −60B(60%)", "HEADROOM −50tok(50.0%)", "COMPRESS:dedup"]);
    expect(result.compressionStats.tokensSaved).toBeGreaterThan(0);
    expect(mocks.seam.mock.calls[0][2].adaptive.requestMaxTokens).toBe(50);
  });

  it("keeps RTK failure in place and returns no stats", () => {
    const ctx = context({ translatedBody: { messages: [], uncloneable: () => {} } });
    const body = ctx.translatedBody;
    expect(compressRtkGated(body, true, null, ctx.log)).toBeNull();
    expect(ctx.translatedBody).toBe(body);
    expect(body.uncloneable).toBeTypeOf("function");
    expect(ctx.log.warn).toHaveBeenCalled();
  });

  it("preserves rejection when the pre-stack snapshot cannot be cloned", async () => {
    const ctx = context({ tokenSaverEnabled: true, compressionEnabled: true,
      translatedBody: { messages: [], uncloneable: () => {} } });
    await expect(applyRequestSavers(ctx)).rejects.toThrow();
    expect(mocks.seam).not.toHaveBeenCalled();
  });

  it("restores the pre-stack snapshot after a catastrophic stack error", async () => {
    mocks.seam.mockImplementation(async body => { body.messages = []; throw new Error("broken"); });
    const ctx = context({ tokenSaverEnabled: true, compressionEnabled: true });
    const snapshot = structuredClone(ctx.translatedBody);
    const result = await applyRequestSavers(ctx);
    expect(result.translatedBody).toEqual(snapshot);
    expect(result.translatedBody).not.toBe(ctx.translatedBody);
    expect(result.compressionHeaderValue).toBeNull();
    expect(result.compressionStats).toBeNull();
    expect(ctx.log.warn).toHaveBeenCalledWith("COMPRESS", "stack failed, passthrough: broken");
  });

  it("keeps no-header compression unadvertised and ignores headroom callback errors", async () => {
    const ctx = context({ tokenSaverEnabled: true, compressionEnabled: true, headroomEnabled: true,
      headroomDiagnostics: { reason: "unavailable" }, onHeadroomEvent: vi.fn(() => { throw Error("observer"); }) });
    const result = await applyRequestSavers(ctx);
    expect(ctx.onHeadroomEvent).toHaveBeenCalledWith(expect.objectContaining({ applied: false }));
    expect(ctx.log.warn).toHaveBeenCalledWith("HEADROOM", "skipped: unavailable");
    expect(result.compressionHeaderValue).toBeNull();
    expect(result.xf).toEqual([]);
  });

  it("ignores applied-headroom observer errors", async () => {
    const result = await applyRequestSavers(context({ headroomStats: {}, onHeadroomEvent: () => { throw Error("observer"); } }));
    expect(result.xf).toEqual(["HEADROOM −0tok(0%)"]);
  });

  it("injects text style and global/combo prompts into the returned body", async () => {
    const ctx = context({ tokenSaverEnabled: true, cavemanEnabled: true, cavemanLevel: "lite",
      ponytailEnabled: true, ponytailLevel: "lite", customPromptEnabled: true, customPrompt: "Global instruction",
      comboPrompts: ["Combo instruction"] });
    const result = await applyRequestSavers(ctx);
    expect(JSON.stringify(result.translatedBody)).toContain("Global instruction");
    expect(JSON.stringify(result.translatedBody)).toContain("Combo instruction");
    expect(result.xf).toEqual(["CAVEMAN-PROMPT:lite", "PONYTAIL:lite", "CUSTOMPROMPT:18c"]);
  });

  it("skips style prompts for media but preserves routing instructions", async () => {
    const ctx = context({ tokenSaverEnabled: true, cavemanEnabled: true, cavemanLevel: "lite",
      ponytailEnabled: true, ponytailLevel: "lite", comboPrompts: ["Route policy"],
      translatedBody: { messages: [{ role: "user", content: [{ type: "image_url", image_url: { url: "data:image/png;base64,AA" } }] }] } });
    const result = await applyRequestSavers(ctx);
    expect(result.xf).toEqual([]);
    expect(JSON.stringify(result.translatedBody)).toContain("Route policy");
  });

  it("combines Kiro global and combo instructions in outer-to-inner order", async () => {
    const ctx = context({ tokenSaverEnabled: true, customPromptEnabled: true, customPrompt: "GLOBAL",
      comboPrompts: ["OUTER", "INNER"], finalFormat: FORMATS.KIRO,
      translatedBody: { conversationState: { currentMessage: { userInputMessage: { content: "question" } } } } });
    const result = await applyRequestSavers(ctx);
    const content = result.translatedBody.conversationState.currentMessage.userInputMessage.content;
    expect(content.indexOf("GLOBAL")).toBeLessThan(content.indexOf("OUTER"));
    expect(content.indexOf("OUTER")).toBeLessThan(content.indexOf("INNER"));
    expect(result.xf).toEqual([]);
  });

  it.each([true, false])("reports PXPIPE applied=%s and ignores observer errors before identity replacement", async applied => {
    const summary = { applied, imageCount: applied ? 1 : 0 };
    mocks.pxpipe.mockResolvedValue({ summary });
    const sanitized = { messages: [{ role: "user", content: "sanitized" }] };
    mocks.identity.mockReturnValue(sanitized);
    const ctx = context({ tokenSaverEnabled: true, pxpipeEnabled: true,
      onPxpipeEvent: vi.fn(() => { throw Error("observer"); }) });
    const result = await applyRequestSavers(ctx);
    expect(ctx.onPxpipeEvent).toHaveBeenCalledWith({ provider: "openai", model: "test", ...summary });
    expect(result.pxpipeSummary).toEqual(summary);
    expect(result.translatedBody).toBe(sanitized);
    expect(result.xf).toEqual([...(applied ? ["PXPIPE:1img"] : []), "IDENTITY"]);
  });

  it("fails open when PXPIPE rejects", async () => {
    mocks.pxpipe.mockRejectedValue(Error("offline"));
    const ctx = context({ tokenSaverEnabled: true, pxpipeEnabled: true });
    const result = await applyRequestSavers(ctx);
    expect(result.translatedBody).toBe(ctx.translatedBody);
    expect(result.pxpipeSummary).toEqual({ applied: false });
    expect(ctx.log.warn).toHaveBeenCalled();
  });
});
