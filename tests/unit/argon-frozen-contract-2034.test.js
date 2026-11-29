import "../translator/registerAll.js";
import net from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getCapabilitiesForModel } from "../../open-sse/providers/capabilities.js";
import { stripUnsupportedModalities } from "../../open-sse/translator/concerns/modality.js";
import { translateRequest } from "../../open-sse/translator/index.js";
import { ROLE, OPENAI_BLOCK } from "../../open-sse/translator/schema/index.js";
import { FORMATS } from "../../open-sse/translator/formats.js";
import { getDispatchUpstreamModelId, getModelUpstreamThinkingIntent, getProviderModels, resolveRequestedModelTier } from "../../open-sse/config/providerModels.js";
import { AntigravityExecutor } from "../../open-sse/executors/antigravity.js";

const wire = vi.hoisted(() => ({ send: null }));
vi.mock("../../open-sse/utils/proxyFetch.js", async (importOriginal) => ({
  ...(await importOriginal()),
  proxyAwareFetch: (url, init) => wire.send(url, init),
}));
beforeEach(() => {
  vi.spyOn(net.Socket.prototype, "connect").mockImplementation(() => { throw new Error("Network forbidden in Argon fixtures"); });
});
afterEach(() => vi.restoreAllMocks());

const MODEL = "gemini-4-argon";
const PDF = "JVBERi0xLjQK";
const request = () => ({ messages: [{ role: ROLE.USER, content: [
  { type: OPENAI_BLOCK.TEXT, text: "Read this PDF" },
  { type: OPENAI_BLOCK.FILE, file: { filename: "sample.pdf", file_data: `data:application/pdf;base64,${PDF}` } },
] }] });

function forward(model, caps = getCapabilitiesForModel("antigravity", model)) {
  const body = request();
  stripUnsupportedModalities(body, FORMATS.OPENAI, caps);
  const translated = translateRequest(FORMATS.OPENAI, FORMATS.ANTIGRAVITY, model, body, false, null, "antigravity");
  const wire = new AntigravityExecutor().transformRequest(model, translated, false, { projectId: "fixture-project", connectionId: "fixture" });
  return JSON.parse(JSON.stringify(wire));
}

describe("frozen 4934/4887 Argon request contract", () => {
  it("witnesses literal PDF loss with the old capability and forwards the actual bytes after repair", () => {
    expect(JSON.stringify(forward(MODEL, { ...getCapabilitiesForModel("antigravity", MODEL), pdf: false }))).not.toContain(PDF);
    expect(forward(MODEL).request.contents[0].parts).toContainEqual({ inlineData: { mimeType: "application/pdf", data: PDF } });
  });
  it("sends the PDF bytes through the real executor with a mocked transport", async () => {
    const body = request();
    stripUnsupportedModalities(body, FORMATS.OPENAI, getCapabilitiesForModel("antigravity", MODEL));
    const model = getDispatchUpstreamModelId("ag", MODEL, body);
    const translated = translateRequest(FORMATS.OPENAI, FORMATS.ANTIGRAVITY, model, body, false, null, "antigravity");
    wire.send = vi.fn(async () => new Response(JSON.stringify({ response: { candidates: [] } }), { status: 200 }));
    const result = await new AntigravityExecutor().execute({ model, body: translated, stream: false,
      credentials: { accessToken: "fixture-token", projectId: "fixture-project" } });
    expect(result.response.status).toBe(200);
    expect(wire.send).toHaveBeenCalledTimes(1);
    const sent = JSON.parse(wire.send.mock.calls[0][1].body);
    expect(sent.model).toBe(`${MODEL}-medium`);
    expect(sent.request.contents[0].parts).toContainEqual({ inlineData: { mimeType: "application/pdf", data: PDF } });
  });
  it.each([MODEL, `${MODEL}-low`, `${MODEL}-medium`, `${MODEL}-high`])("preserves Argon limits and PDF for %s", (model) => {
    expect(getCapabilitiesForModel("antigravity", model)).toMatchObject({ pdf: true, contextWindow: 1048576, maxOutput: 65536, thinkingEfforts: ["low", "medium", "high"], thinkingCanDisable: false });
  });
  it.each(["gemini-3.8-flash-high", "gemini-4-carbon-high", "gemini-4-neon", "gemini-4-unknown"])("keeps conservative PDF behavior for %s", (model) => {
    expect(getCapabilitiesForModel("antigravity", model).pdf).toBe(false);
    expect(JSON.stringify(forward(model))).not.toContain(PDF);
  });
  it.each(["ag", "agy", "antigravity"])("preserves bare %s Argon medium default with matching preset", (alias) => {
    expect(getDispatchUpstreamModelId(alias, MODEL, {})).toBe(`${MODEL}-medium`);
    expect(getModelUpstreamThinkingIntent(alias, MODEL)).toEqual({ mode: "level", level: "medium" });
  });
  it.each(["low", "medium", "high"])("keeps explicit requested %s tier and identity", (level) => {
    for (const body of [{ reasoning_effort: level }, { output_config: { effort: level } }, { thinking: { budget_tokens: { low: 2048, medium: 8192, high: 24576 }[level] } }]) {
      expect(getDispatchUpstreamModelId("ag", MODEL, body)).toBe(`${MODEL}-${level}`);
      const tier = resolveRequestedModelTier(null, body, "ag");
      expect(getModelUpstreamThinkingIntent("ag", MODEL, tier)).toEqual({ mode: "level", level });
    }
    expect(getDispatchUpstreamModelId("ag", `${MODEL}-${level}`, {})).toBe(`${MODEL}-${level}`);
  });
  it("discovers the exact Gemini CLI row through the real registry consumer", () => {
    expect(getProviderModels("gemini-cli")).toContainEqual(expect.objectContaining({ id: MODEL, name: "Gemini 4 Argon" }));
    expect(getDispatchUpstreamModelId("gc", MODEL, {})).toBe(MODEL);
  });
});
