import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
vi.mock("../../src/sse/services/model.js", () => ({ getModelInfo: vi.fn() }));
vi.mock("../../src/sse/services/auth.js", () => ({ getProviderCredentialsWithQuotaPreflight: vi.fn() }));
vi.mock("../../src/sse/services/apiKeyPolicy.js", () => ({ enforceApiKeyModelPolicy: vi.fn() }));
vi.mock("../../open-sse/handlers/systemoneCore.js", () => ({ handleSystemoneCore: vi.fn() }));
import { getModelInfo } from "../../src/sse/services/model.js";
import { getProviderCredentialsWithQuotaPreflight as select } from "../../src/sse/services/auth.js";
import { enforceApiKeyModelPolicy as policy } from "../../src/sse/services/apiKeyPolicy.js";
import { handleSystemoneCore as transport } from "../../open-sse/handlers/systemoneCore.js";
import { routeSystemOneCandidates } from "../../src/sse/services/systemoneRouter.js";

const answer = (value) => ({ success: true, response: Response.json(value) });
let options;
let client;
beforeEach(() => {
  vi.resetAllMocks();
  client = new AbortController();
  options = {
    enabled: true, body: Object.freeze({ messages: Object.freeze([Object.freeze({ role: "user", content: "Fix the parser" })]), apiKey: "body-secret", baseUrl: "https://untrusted.invalid" }),
    models: Object.freeze(["a", "b", "c"]), canonicalComboName: "Saved",
    settings: Object.freeze({ comboStrategies: Object.freeze({ Saved: Object.freeze({ smartInstructions: "Prefer precision\nThen speed" }) }) }),
    context: Object.freeze({ request: new Request("http://local.invalid", { signal: client.signal }), apiKey: "tenant-key", apiKeyId: "tenant", connectionId: "selected" }),
  };
  getModelInfo.mockResolvedValue({ provider: "opencode", model: "jev-1.13-free" });
  policy.mockResolvedValue(null);
  select.mockResolvedValue({ connectionId: "selected", apiKey: "provider-secret", providerSpecificData: { connectionProxyEnabled: true, connectionProxyUrl: "http://proxy.invalid:8080" } });
  transport.mockResolvedValue(answer({ answers: { route: { choice: "b", probabilities: { c: 0.9, a: 0.1, invented: 1 } } } }));
});
afterEach(() => vi.useRealTimers());

describe("actual frozen5206 candidate adapter", () => {
  it("sends native questions with configured instructions, selected identity and proxy without mutating inputs", async () => {
    const before = JSON.stringify(options);
    expect(await routeSystemOneCandidates(options)).toEqual(["b", "c", "a"]);
    expect(getModelInfo).toHaveBeenCalledWith("oc/jev-1.13-free");
    expect(policy).toHaveBeenCalledWith(options.context.request, "opencode/jev-1.13-free", "tenant-key");
    expect(select).toHaveBeenCalledWith("opencode", null, "jev-1.13-free", expect.objectContaining({ strictConnectionId: "selected", preferredConnectionId: "selected", apiKeyId: "tenant", signal: expect.any(AbortSignal) }));
    const sent = transport.mock.calls[0][0];
    expect(sent.body).toEqual({ model: "oc/jev-1.13-free", state: "Fix the parser", questions: { route: { type: "choice", instructions: "Prefer precision\nThen speed", criteria: { a: null, b: null, c: null } } } });
    expect(sent.credentials.connectionId).toBe("selected");
    expect(sent.proxyOptions).toMatchObject({ connectionProxyEnabled: true, connectionProxyUrl: "http://proxy.invalid:8080" });
    expect(sent.proxyOptions.strictProxy).toBe(true);
    expect(sent.proxyOptions.disableEnvProxy).toBe(true);
    expect(sent.signal).toBe(select.mock.calls[0][3].signal);
    expect(sent.signal.aborted).toBe(true);
    expect(JSON.stringify(options)).toBe(before);
  });
  it("resolves a custom configured model and retains duplicate membership", async () => {
    options.model = "node/decision";
    options.models = ["a", "b", "b"];
    getModelInfo.mockResolvedValue({ provider: "systemone-compatible-node", model: "decision" });
    expect(await routeSystemOneCandidates(options)).toEqual(["b", "b", "a"]);
    expect(getModelInfo).toHaveBeenCalledWith("node/decision");
    expect(transport.mock.calls[0][0].modelInfo).toEqual({ provider: "systemone-compatible-node", model: "decision" });
  });
  it.each([{}, { answers: { route: { choice: "invented", probabilities: { c: 1 } } } }, { answers: { route: { choice: 42 } } }])("preserves order on invalid answer %j", async (value) => {
    transport.mockResolvedValue(answer(value));
    expect(await routeSystemOneCandidates(options)).toEqual(["a", "b", "c"]);
  });
  it("swallows secret-bearing upstream errors without retry", async () => {
    transport.mockRejectedValue(new Error("provider-secret tenant-key body-secret"));
    expect(await routeSystemOneCandidates(options)).toEqual(["a", "b", "c"]);
    expect(transport).toHaveBeenCalledTimes(1);
  });
  it.each(["disabled", "empty", "single"])("skips %s with no outbound boundary", async (kind) => {
    if (kind === "disabled") options.enabled = false;
    if (kind === "empty") options.body = {};
    if (kind === "single") options.models = ["a"];
    expect(await routeSystemOneCandidates(options)).toEqual(options.models);
    expect(getModelInfo).not.toHaveBeenCalled();
    expect(select).not.toHaveBeenCalled();
    expect(transport).not.toHaveBeenCalled();
  });
  it.each(["policy", "model", "identity"])("refuses %s without transport", async (kind) => {
    if (kind === "policy") policy.mockResolvedValue(new Response(null, { status: 403 }));
    if (kind === "model") getModelInfo.mockResolvedValue({ provider: null });
    if (kind === "identity") select.mockResolvedValue({ connectionId: "other", apiKey: "secret" });
    expect(await routeSystemOneCandidates(options)).toEqual(["a", "b", "c"]);
    expect(transport).not.toHaveBeenCalled();
  });
  it("cleans up a successful request deadline and cancellation listener", async () => {
    vi.useFakeTimers();
    const remove = vi.spyOn(options.context.request.signal, "removeEventListener");
    expect(await routeSystemOneCandidates(options)).toEqual(["b", "c", "a"]);
    expect(vi.getTimerCount()).toBe(0);
    expect(remove).toHaveBeenCalledWith("abort", expect.any(Function));
  });
  it("preserves order on failed transport without selecting another account", async () => {
    transport.mockResolvedValue({ success: false, status: 502, error: "provider-secret" });
    expect(await routeSystemOneCandidates(options)).toEqual(["a", "b", "c"]);
    expect(select).toHaveBeenCalledTimes(1);
    expect(transport).toHaveBeenCalledTimes(1);
  });
  it("bounds a stalled response body and clears the deadline", async () => {
    vi.useFakeTimers();
    options.timeoutMs = 25;
    transport.mockResolvedValue({ success: true, response: { json: () => new Promise(() => {}) } });
    const pending = routeSystemOneCandidates(options);
    await vi.advanceTimersByTimeAsync(25);
    expect(await pending).toEqual(["a", "b", "c"]);
    expect(transport.mock.calls[0][0].signal.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });
  it("cancels active transport, clears listeners/timer and never dispatches a fallback", async () => {
    vi.useFakeTimers();
    transport.mockImplementation(async ({ signal }) => {
      client.abort();
      expect(signal.aborted).toBe(true);
      throw new Error("provider-secret");
    });
    await expect(routeSystemOneCandidates(options)).rejects.toMatchObject({ name: "AbortError", message: "Candidate classification cancelled" });
    expect(transport).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
  it("does no work for an already cancelled caller", async () => {
    client.abort();
    await expect(routeSystemOneCandidates(options)).rejects.toMatchObject({ name: "AbortError" });
    expect(getModelInfo).not.toHaveBeenCalled();
  });
  it("stops after cancellation during credential selection", async () => {
    select.mockImplementation(async () => { client.abort(); return { connectionId: "selected" }; });
    await expect(routeSystemOneCandidates(options)).rejects.toMatchObject({ name: "AbortError" });
    expect(transport).not.toHaveBeenCalled();
  });
});
