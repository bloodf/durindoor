import { afterEach, describe, expect, it, vi } from "vitest";

const { fetchMock } = vi.hoisted(() => ({ fetchMock: vi.fn(() => { throw new Error("unexpected upstream call"); }) }));
vi.mock("../../open-sse/utils/proxyFetch.js", () => ({ proxyAwareFetch: fetchMock }));

import { getTtsAdapter } from "../../open-sse/handlers/ttsProviders/index.js";
import { handleTtsCore } from "../../open-sse/handlers/ttsCore.js";
import { handleSttCore } from "../../open-sse/handlers/sttCore.js";
import { syntxTtsAdapter } from "../../open-sse/services/providerParity/native-syntx-media/index.js";

const credentials = { accessToken: "eyJhbGciOiJub25lIn0.eyJzdWIiOiJ0ZXN0In0.signature", connectionId: "selected", providerSpecificData: { connectionProxyEnabled: true, connectionProxyUrl: "http://proxy.test:8080" } };
const model = "elevenlabs/eleven_multilingual_v2";
const form = (format = "json") => {
  const data = new FormData();
  data.set("file", new File(["audio"], "sample.mp3", { type: "audio/mpeg" }));
  data.set("response_format", format);
  return data;
};
const stt = (provider, extra = {}) => handleSttCore({ provider, model: "transcribe", formData: form(), credentials, sttConfig: { format: "syntx" }, ...extra });

afterEach(() => { vi.restoreAllMocks(); fetchMock.mockReset(); fetchMock.mockImplementation(() => { throw new Error("unexpected upstream call"); }); });

describe("SYNTX speech dispatch", () => {
  it("selects the same native TTS adapter for both ids and forwards core options", async () => {
    expect(getTtsAdapter("syntx")).toBe(syntxTtsAdapter);
    expect(getTtsAdapter("stx")).toBe(syntxTtsAdapter);
    const signal = new AbortController().signal;
    const spy = vi.spyOn(syntxTtsAdapter, "synthesize").mockResolvedValue({ base64: Buffer.from("sound").toString("base64"), format: "mp3", accounting: { cost: null, costStatus: "unknown" } });
    const result = await handleTtsCore({ provider: "stx", model, input: " hello ", credentials, responseFormat: "json", requestedResponseFormat: "mp3", signal });
    expect(spy).toHaveBeenCalledWith("hello", model, credentials, "json", expect.objectContaining({ requestedResponseFormat: "mp3", signal, proxyOptions: expect.objectContaining({ connectionProxyUrl: "http://proxy.test:8080" }) }));
    expect(await result.response.json()).toEqual({ audio: Buffer.from("sound").toString("base64"), format: "mp3" });
    expect(result.accounting).toMatchObject({ cost: null, costStatus: "unknown", nativeUnits: { characters: 5 } });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("preserves a TTS uncertain acceptance from the actual adapter", async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ uuid: "chat-1" }), { status: 200 }));
    fetchMock.mockRejectedValueOnce(new Error("connection lost"));
    const result = await handleTtsCore({ provider: "syntx", model, input: "hello", credentials });
    expect(result).toMatchObject({ success: false, acceptedJob: { cost: null, meta: { jobState: "submit-unknown" } } });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("rejects an explicit unsupported TTS container before submission", async () => {
    const result = await handleTtsCore({ provider: "syntx", model, input: "hello", credentials, requestedResponseFormat: "wav" });
    expect(result).toMatchObject({ success: false, status: 400 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each(["syntx", "stx"])("dispatches %s STT with selected credentials and requested text format", async (provider) => {
    const controller = new AbortController();
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ text: "heard" }), { status: 200 }));
    const result = await stt(provider, { formData: form("text"), signal: controller.signal });
    expect(result.success).toBe(true);
    expect(await result.response.text()).toBe("heard");
    expect(result.accounting).toMatchObject({ cost: null, costStatus: "unknown" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init, proxy] = fetchMock.mock.calls[0];
    expect(proxy).toMatchObject({ connectionProxyEnabled: true, connectionProxyUrl: "http://proxy.test:8080" });
    expect(url).toBe("https://api.syntx.ai/api/v1/audio/transcribe");
    expect(new Headers(init.headers).get("authorization")).toBe(`Bearer ${credentials.accessToken}`);
    expect(init.signal).toBeInstanceOf(AbortSignal);
    controller.abort();
    expect(init.signal.aborted).toBe(true);
  });

  it("rejects unsupported STT formats and propagates uncertain acceptance without retry", async () => {
    const invalid = await stt("syntx", { formData: form("verbose_json") });
    expect(invalid).toMatchObject({ success: false, status: 400, local: true });
    expect(fetchMock).not.toHaveBeenCalled();
    fetchMock.mockRejectedValueOnce(new Error("connection lost"));
    const result = await stt("syntx");
    expect(result).toMatchObject({ success: false, acceptedJob: { cost: null, meta: { jobState: "submit-unknown" } } });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
