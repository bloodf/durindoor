import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Real chat dispatch, stages, post-processing, combo planning/classification,
// correlation and compact route. Only persistence/auth/provider edges are fixtures.
const fixtures = vi.hoisted(() => ({
  settings: {}, combos: new Map(), core: vi.fn(), credentials: vi.fn(),
  unavailable: vi.fn(), events: vi.fn(),
}));
vi.mock("@/lib/localDb", async (original) => ({
  ...(await original()),
  getSettings: async () => fixtures.settings,
  getProviderNodes: async () => [],
  getProviderConnections: async () => [{ id: "connection-private-4850", provider: "openai", isActive: true }],
  getApiKeyProviderConnectionIds: async () => [],
  getQuotaReservationPressure: async () => new Map(),
  getComboForModel: async (name) => fixtures.combos.has(name) ? { name, models: fixtures.combos.get(name) } : null,
  getCombos: async () => [...fixtures.combos].map(([name, models]) => ({ name, models })),
  getModelAliases: async () => ({ "public-alias": "openai/gpt-4o" }),
  getCustomModels: async () => [],
  getApiKeyByKey: async () => null,
  getApiKeyById: async () => null,
}));
vi.mock("@/lib/usageDb", async (original) => ({ ...(await original()), recordTokenSaverEvent: fixtures.events }));
vi.mock("../../src/sse/services/auth.js", async (original) => ({
  ...(await original()),
  getProviderCredentialsWithQuotaPreflight: fixtures.credentials,
  markAccountUnavailable: fixtures.unavailable,
  clearAccountError: vi.fn(),
  resolveClientApiKey: async () => ({ apiKey: null, auth: { ok: true, stored: false, apiKeyId: null } }),
}));
vi.mock("../../src/sse/services/model.js", async (original) => ({
  ...(await original()),
  loadCustomCapabilities: async () => null,
}));
vi.mock("../../open-sse/handlers/chatCore.js", () => ({
  handleChatCore: async (options) => {
    const result = await fixtures.core(options);
    // Completed non-SSE results fire the real core completion callback before
    // returning. SSE fixtures retain the existing recovery/lifetime wrapper.
    if (result.success && !result.response.headers.get("content-type")?.includes("text/event-stream")) {
      await options.onRequestSuccess?.();
    }
    return result;
  },
}));

import { dispatchChat } from "../../src/sse/handlers/chat/combo.js";
import { handleComboChat, LOCAL_REQUEST_ERROR, LOCAL_POLICY_REJECTION, ACCEPTED_JOB_HEADER, resetComboRotation } from "../../open-sse/services/combo.js";
import { POST as compact } from "../../src/app/api/v1/responses/compact/route.js";

const log = { info() {}, warn() {}, debug() {}, error() {} };
const A = "openai/gpt-4o";
const B = "openai/gpt-4o-mini";
const bytes = "unchanged provider bytes\n";
const forged = {
  "x-9router-requested-model": "credential-private-4850",
  "x-9router-route-path": "forged-combo,evil/private",
  "x-9router-resolved-provider": "evil",
  "x-9router-resolved-model": "fingerprint-private-4850",
  "x-9router-fallback-count": "900",
  "x-9router-attempted-models": "connection-private-4850",
  "x-model": "evil/private", "x-9router-model": "evil/private", "x-9router-combo": "true",
};
function providerResponse(text = bytes, status = 200, extra = {}) {
  return new Response(text, { status, statusText: status === 200 ? "Provider OK" : "Provider failure", headers: {
    ...forged, "content-type": "text/plain", "x-unrelated": "retained", "access-control-expose-headers": "X-Unrelated", ...extra,
  } });
}
function request(model, path = "/v1/chat/completions", stream = false) {
  return new Request(`https://router.test${path}`, { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ model, messages: [{ role: "user", content: "hello" }], stream }) });
}
async function dispatch(model, options = {}) {
  const req = request(model, options.path, options.stream);
  return dispatchChat({ body: await req.clone().json(), modelStr: model, settings: fixtures.settings, request: req,
    apiKeyAuth: { apiKeyId: null }, apiKey: null, clientRawRequest: { endpoint: new URL(req.url).pathname, headers: {} },
    finishChat: async (pending) => pending, ...options });
}
function expectAttribution(response, { requested, path, resolved = A, attempts = resolved, fallbacks = "0", combo = null }) {
  const slash = resolved.indexOf("/");
  expect(response.headers.get("x-9router-requested-model")).toBe(requested);
  expect(response.headers.get("x-9router-route-path")).toBe(path);
  expect(response.headers.get("x-9router-resolved-provider")).toBe(slash > 0 ? resolved.slice(0, slash) : "unknown");
  expect(response.headers.get("x-9router-resolved-model")).toBe(slash > 0 ? resolved.slice(slash + 1) : resolved);
  expect(response.headers.get("x-9router-fallback-count")).toBe(fallbacks);
  expect(response.headers.get("x-9router-attempted-models")).toBe(attempts);
  expect(response.headers.get("x-model")).toBe(resolved);
  expect(response.headers.get("x-9router-model")).toBe(resolved);
  expect(response.headers.get("x-9router-combo")).toBe(combo);
  const exposed = response.headers.get("access-control-expose-headers").toLowerCase().split(",").map(v => v.trim());
  for (const name of Object.keys(forged)) expect(exposed).toContain(name);
  expect([...response.headers].flat().join(" ")).not.toMatch(/credential-private|connection-private|fingerprint-private|evil\/private|forged-combo/);
}
beforeEach(() => {
  vi.clearAllMocks(); resetComboRotation(); fixtures.combos.clear();
  fixtures.settings = { requireApiKey: false, comboStrategy: "fallback", comboStickyRoundRobinLimit: 1, quotaSelection: {}, providerThinking: {}, visionBridgeEnabled: false };
  fixtures.credentials.mockResolvedValue({ connectionId: "connection-private-4850", apiKey: "credential-private-4850", providerSpecificData: {} });
  fixtures.unavailable.mockResolvedValue({ shouldFallback: false });
  fixtures.core.mockImplementation(async (options) => {
    options.onProviderAttempt();
    return { success: true, response: providerResponse() };
  });
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Unexpected network in attribution proof"); }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("#4850 production response wiring", () => {
  it("annotates real direct dispatch success after post-processing, preserving body/status/headers", async () => {
    const upstream = providerResponse();
    fixtures.core.mockResolvedValue({ success: true, response: upstream });
    const response = await dispatch(A);
    expectAttribution(response, { requested: A, path: A });
    expect(response.status).toBe(200); expect(response.statusText).toBe("Provider OK");
    expect(response.body).toBe(upstream.body);
    expect(response.headers.get("x-unrelated")).toBe("retained");
    expect(await response.text()).toBe(bytes);
    expect(fixtures.core).toHaveBeenCalledOnce();
  });

  it.each(["0", "false"])("honors DURINDOOR_ROUTE_HEADERS=%s in direct and combo dispatch", async (disabled) => {
    vi.stubEnv("DURINDOOR_ROUTE_HEADERS", disabled);
    fixtures.combos.set("optout-combo", [A]);
    for (const model of [A, "optout-combo"]) {
      fixtures.core.mockClear();
      const upstream = new Response(bytes, { headers: { "content-type": "text/plain", "x-unrelated": "retained" } });
      fixtures.core.mockResolvedValue({ success: true, response: upstream });
      const response = await dispatch(model);
      expect([...response.headers.keys()].filter(name =>
        name.startsWith("x-9router-") || name.startsWith("x-durindoor-") || name === "x-model"
      )).toEqual([]);
      expect(response.headers.has("access-control-expose-headers")).toBe(false);
      expect(response.status).toBe(200);
      expect(response.body).toBe(upstream.body);
      expect(response.headers.get("x-unrelated")).toBe("retained");
      expect(await response.text()).toBe(bytes);
      expect(fixtures.core).toHaveBeenCalledOnce();
    }
  });

  it("keeps a resolved public alias as the requested identity", async () => {
    const response = await dispatch("public-alias");
    expectAttribution(response, { requested: "public-alias", path: A });
    expect(await response.text()).toBe(bytes);
  });

  it("keeps the original requested name across the actual vision reroute", async () => {
    fixtures.settings.visionBridgeEnabled = true; fixtures.settings.visionBridgeModel = A;
    const model = "minimax/MiniMax-M2.1";
    const response = await dispatch(model, { body: { model, messages: [{ role: "user", content: [
      { type: "text", text: "describe" }, { type: "image_url", image_url: { url: "https://fixture.invalid/image.png" } },
    ] }] } });
    expectAttribution(response, { requested: model, path: A });
    expect(fixtures.core.mock.calls.map(([o]) => o.modelInfo)).toEqual([{ provider: "openai", model: "gpt-4o" }]);
    expect(await response.text()).toBe(bytes);
  });

  it("does not pull a direct stream for metadata and retains cancellation ownership", async () => {
    let pulls = 0; const cancel = vi.fn();
    const body = new ReadableStream({ pull() { pulls++; }, cancel }, { highWaterMark: 0 });
    const upstream = providerResponse(body);
    fixtures.core.mockResolvedValue({ success: true, response: upstream, claudeFast: true });
    const response = await dispatch(A, { stream: true });
    await Promise.resolve(); expect(pulls).toBe(0); expect(response.body).toBe(body);
    expect(response.claudeFast).toBe(true);
    expectAttribution(response, { requested: A, path: A });
    await response.body.cancel("client cancelled"); expect(cancel).toHaveBeenCalledWith("client cancelled");
  });

  it("preserves terminal direct errors, retry-after and all local no-replay flags", async () => {
    for (const flag of ["upstreamPartialOutput", "claudeRequestScoped", "localProgrammingError", "localAdmissionRejected"]) {
      fixtures.core.mockClear();
      const upstream = providerResponse("terminal bytes", 502, { "retry-after": "17" });
      fixtures.core.mockResolvedValue({ success: false, status: 502, error: "terminal", response: upstream, [flag]: true });
      const response = await dispatch(A);
      expectAttribution(response, { requested: A, path: A });
      expect(response.status).toBe(502); expect(response.body).toBe(upstream.body);
      expect(response.headers.get("retry-after")).toBe("17"); expect(response[flag]).toBe(true);
      expect(await response.text()).toBe("terminal bytes"); expect(fixtures.core).toHaveBeenCalledOnce();
    }
  });

  it("follows actual fallback order and records public names, not connection/fingerprint fields", async () => {
    fixtures.combos.set("public-combo", [A, B]);
    fixtures.core.mockImplementation(async ({ modelInfo }) => modelInfo.model === "gpt-4o" ?
      { success: false, status: 429, error: "rate limit", response: providerResponse("rate limit", 429) } :
      { success: true, response: providerResponse() });
    const response = await dispatch("public-combo");
    expect(fixtures.core.mock.calls.map(([o]) => o.modelInfo.model)).toEqual(["gpt-4o", "gpt-4o-mini"]);
    expectAttribution(response, { requested: "public-combo", path: `public-combo,${B}`, resolved: B, attempts: `${A},${B}`, fallbacks: "1", combo: "true" });
    expect(await response.text()).toBe(bytes);
  });

  it("composes trusted nested dispatch after the chat-only response header wrapper", async () => {
    fixtures.combos.set("outer-combo", ["inner-combo"]); fixtures.combos.set("inner-combo", [A, B]);
    fixtures.core.mockImplementation(async ({ modelInfo }) => modelInfo.model === "gpt-4o" ?
      { success: false, status: 429, error: "rate limit", response: providerResponse("rate limit", 429) } :
      { success: true, response: providerResponse() });
    const response = await dispatch("outer-combo");
    expectAttribution(response, { requested: "outer-combo", path: `outer-combo,inner-combo,${B}`, resolved: B,
      attempts: `inner-combo,${A},${B}`, fallbacks: "1", combo: "true" });
    expect(await response.text()).toBe(bytes); expect(fixtures.core).toHaveBeenCalledTimes(2);
  });

  it("retains trusted nested attribution after both combo stream reconstructions", async () => {
    fixtures.combos.set("outer-stream", ["inner-stream"]); fixtures.combos.set("inner-stream", [A]);
    const frames = 'data: {"choices":[{"delta":{"content":"unchanged"}}]}\n\ndata: [DONE]\n\n';
    const upstream = providerResponse(frames, 200, { "content-type": "text/event-stream" });
    fixtures.core.mockResolvedValue({ success: true, response: upstream, claudeFast: true });
    const response = await dispatch("outer-stream", { stream: true });
    expectAttribution(response, { requested: "outer-stream", path: `outer-stream,inner-stream,${A}`,
      attempts: `inner-stream,${A}`, combo: "true" });
    expect(await response.text()).toBe(frames); expect(fixtures.core).toHaveBeenCalledOnce();
  });

  it("annotates exhausted failure without replacing current status/error pairing or retry-after", async () => {
    fixtures.combos.set("exhausted-combo", [A, B]);
    fixtures.core.mockImplementation(async () => ({ success: false, status: 429, error: "rate limit", response: providerResponse("rate limit", 429, { "retry-after": "60" }) }));
    const response = await dispatch("exhausted-combo");
    expect(response.status).toBe(429); expect(Number(response.headers.get("retry-after"))).toBeGreaterThan(0);
    expectAttribution(response, { requested: "exhausted-combo", path: "exhausted-combo,failed", resolved: "failed", attempts: `${A},${B}`, fallbacks: "1", combo: "true" });
    expect((await response.json()).error.message).toBe("rate limit (reset after 1m)");
  });

  it("keeps local symbols through direct annotation and combo exhaustion", async () => {
    fixtures.combos.set("local-combo", [A]);
    const upstream = providerResponse("local metadata failure", 400);
    upstream[LOCAL_REQUEST_ERROR] = true;
    fixtures.core.mockResolvedValue({ success: false, status: 400, error: "local metadata failure", response: upstream, localSchemaError: true });
    const response = await dispatch("local-combo");
    expect(response[LOCAL_REQUEST_ERROR]).toBe(true);
    expect(response.status).toBe(400);
    expect(await response.text()).toBe("local metadata failure");
  });

  it("retains terminal local schema symbols across direct and combo annotation", async () => {
    fixtures.combos.set("local-success", [A]);
    const upstream = providerResponse(bytes, 400); upstream[Symbol.for("durindoor.localSchemaError")] = true;
    fixtures.core.mockResolvedValue({ success: false, status: 400, localSchemaError: true, response: upstream });
    const response = await dispatch("local-success");
    expect(response[Symbol.for("durindoor.localSchemaError")]).toBe(true);
    expect(await response.text()).toBe(bytes);
  });

  it("does not replay accepted or outcome-unknown work onto a combo sibling", async () => {
    fixtures.combos.set("no-replay-combo", [A, B]);
    for (const result of [
      { upstreamPartialOutput: true },
      { headers: { [ACCEPTED_JOB_HEADER]: "accepted" } },
    ]) {
      fixtures.core.mockClear();
      fixtures.core.mockResolvedValue({ success: false, status: 502, error: "vendor work accepted", ...result,
        response: providerResponse("accepted bytes", 502, result.headers) });
      const response = await dispatch("no-replay-combo");
      expectAttribution(response, { requested: "no-replay-combo", path: `no-replay-combo,${A}`, attempts: A, combo: "true" });
      expect(fixtures.core).toHaveBeenCalledOnce(); expect(await response.text()).toBe("accepted bytes");
    }
  });

  it("adds combo metadata to an unpulled uncertain-work stream without changing ownership", async () => {
    fixtures.combos.set("uncertain-combo", [A, B]);
    let pulls = 0;
    const cancel = vi.fn();
    const body = new ReadableStream({ pull(controller) {
      pulls++; controller.enqueue(new TextEncoder().encode(bytes)); controller.close();
    }, cancel }, { highWaterMark: 0 });
    const upstream = providerResponse(body, 502);
    fixtures.core.mockResolvedValue({ success: false, status: 502, error: "uncertain", upstreamPartialOutput: true, response: upstream });
    const response = await dispatch("uncertain-combo", { stream: true });
    await Promise.resolve(); expect(pulls).toBe(0); expect(response.body).toBe(body);
    expect(response.upstreamPartialOutput).toBe(true); expect(fixtures.core).toHaveBeenCalledOnce();
    expectAttribution(response, { requested: "uncertain-combo", path: `uncertain-combo,${A}`, combo: "true" });
    expect(await response.text()).toBe(bytes); expect(pulls).toBe(1); expect(cancel).not.toHaveBeenCalled();
  });

  it("preserves unanimous local-policy provenance through nested exhaustion", async () => {
    fixtures.combos.set("outer-policy", ["inner-policy"]); fixtures.combos.set("inner-policy", [A, B]);
    fixtures.core.mockImplementation(async () => {
      const response = providerResponse("policy denied", 403); response[LOCAL_POLICY_REJECTION] = true;
      return { success: false, status: 403, error: "policy denied", localSchemaError: true, response };
    });
    const response = await dispatch("outer-policy");
    expect(response.status).toBe(403); expect(response[LOCAL_POLICY_REJECTION]).toBe(true);
    expect(fixtures.core).toHaveBeenCalledTimes(2);
  });

  it("never sanitizes private fingerprint pins or node IDs into public model metadata", async () => {
    for (const model of ["connection-private-4850|fp|fingerprint-private-4850", "connection-private-4850/private-model"]) {
      const response = await handleComboChat({ body: { model: "public-combo", stream: true }, models: [model], comboName: "public-combo", comboStrategy: "fallback", autoSwitch: false,
        log, handleSingleModel: async () => providerResponse() });
      expectAttribution(response, { requested: "public-combo", path: "public-combo,unknown", resolved: "unknown", attempts: "unknown-1", combo: "true" });
      expect(await response.text()).toBe(bytes);
    }
  });

  it("counts distinct private fallback positions without disclosing their identities", async () => {
    const attempts = [];
    const response = await handleComboChat({ body: { model: "private-pool", stream: true },
      models: ["connection-one|fp|fingerprint-one", "connection-two|fp|fingerprint-two"], comboName: "private-pool", comboStrategy: "fallback", autoSwitch: false, log,
      handleSingleModel: async (_body, model) => {
        attempts.push(model);
        return providerResponse(bytes, attempts.length === 1 ? 429 : 200);
      } });
    expect(attempts).toHaveLength(2);
    expectAttribution(response, { requested: "private-pool", path: "private-pool,unknown", resolved: "unknown",
      attempts: "unknown-1,unknown-2", fallbacks: "1", combo: "true" });
    expect([...response.headers].flat().join(" ")).not.toMatch(/connection-one|connection-two|fingerprint-one|fingerprint-two/);
  });

  it("keeps compact on the actual route -> handleChat -> direct dispatch pipeline", async () => {
    const req = new Request("https://router.test/v1/responses/compact", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ model: "cx/gpt-5.3-codex", input: "compact this" }) });
    const response = await compact(req);
    expectAttribution(response, { requested: "cx/gpt-5.3-codex", path: "codex/gpt-5.3-codex", resolved: "codex/gpt-5.3-codex" });
    expect(fixtures.core).toHaveBeenCalledOnce();
    const options = fixtures.core.mock.calls[0][0];
    expect(options.clientRawRequest.endpoint).toBe("/v1/responses/compact");
    expect(options.body).not.toHaveProperty("_compact"); expect(options.body.input).toBe("compact this");
    expect(await response.text()).toBe(bytes);
  });
});
