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
vi.mock("../../open-sse/handlers/chatCore.js", () => {
  let resolvedModelHeaders;
  // Success responses only. createErrorResult does not stamp these headers.
  // A planted x-durindoor-model stays, so spoof and forged opt-out cases
  // still exercise the response the annotator actually sees.
  async function carryCoreServedHeaders(result, options) {
    const response = result?.response;
    if (!result?.success || !(response instanceof Response) || response.headers.has("x-durindoor-model")) {
      return response;
    }
    resolvedModelHeaders ??= (await import("../../open-sse/utils/routeResponseHeaders.js")).resolvedModelHeaders;
    const extra = resolvedModelHeaders(options?.modelInfo?.provider, options?.modelInfo?.model);
    if (!extra["x-durindoor-model"]) return response;
    // Stamp the existing Response. A second Response would tee the combo
    // empty-body clone away from the fixture stream.
    for (const [name, value] of Object.entries(extra)) response.headers.set(name, value);
    return response;
  }
  return {
    handleChatCore: async (options) => {
      const result = await fixtures.core(options);
      await carryCoreServedHeaders(result, options);
      // Completed non-SSE results fire the real core completion callback before
      // returning. SSE fixtures retain the existing recovery/lifetime wrapper.
      if (result?.success && !result.response?.headers?.get("content-type")?.includes("text/event-stream")) {
        await options.onRequestSuccess?.();
      }
      return result;
    },
  };
});

import { withRouteResponseHeaders } from "../../open-sse/utils/routeResponseHeaders.js";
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
function forgedOptOutResponse(body) {
  return new Response(body, { status: 200, headers: {
    "content-type": "text/plain",
    "x-unrelated": "retained",
    "x-durindoor-model": "gpt-4o",
    "x-durindoor-provider": "openai",
    "x-durindoor-context-window": "128000",
    "x-durindoor-attempts": "1",
    "x-9router-model": "forged-model",
    "x-9router-combo": "true",
    "x-9router-route-path": "forged-combo,evil/private",
    "x-model": "evil/private",
    "access-control-expose-headers": "X-Unrelated, X-9Router-Model, x-9router-combo, x-durindoor-model",
  } });
}
function expectOptOutKept(response) {
  expect(response.headers.get("x-unrelated")).toBe("retained");
  expect(response.headers.get("x-durindoor-model")).toBe("gpt-4o");
  expect(response.headers.get("x-durindoor-provider")).toBe("openai");
  expect(response.headers.get("x-durindoor-context-window")).toBe("128000");
  expect(response.headers.get("x-durindoor-attempts")).toBe("1");
  expect(response.headers.get("x-durindoor-requested-model")).toBeNull();
  expect(response.headers.get("x-durindoor-route-path")).toBeNull();
  expect(response.headers.get("x-durindoor-resolved-provider")).toBeNull();
  expect(response.headers.get("x-durindoor-combo")).toBeNull();
  expect(response.headers.get("x-9router-model")).toBeNull();
  expect(response.headers.get("x-9router-combo")).toBeNull();
  expect(response.headers.get("x-9router-route-path")).toBeNull();
  expect(response.headers.get("x-model")).toBeNull();
  expect(response.headers.get("access-control-expose-headers")).toBe("X-Unrelated, x-durindoor-model");
}
async function withResponseClones(run) {
  const original = Response.prototype.clone;
  let clones = 0;
  Response.prototype.clone = function (...args) {
    clones += 1;
    return original.apply(this, args);
  };
  try {
    return { response: await run(), clones };
  } finally {
    Response.prototype.clone = original;
  }
}
async function dispatch(model, options = {}) {
  const req = request(model, options.path, options.stream);
  return dispatchChat({ body: await req.clone().json(), modelStr: model, settings: fixtures.settings, request: req,
    apiKeyAuth: { apiKeyId: null }, apiKey: null, clientRawRequest: { endpoint: new URL(req.url).pathname, headers: {} },
    finishChat: async (pending) => pending, ...options });
}
function expectAttribution(response, { requested, path, resolved = A, attempts = resolved, fallbacks = "0", combo = null, model = resolved }) {
  const slash = resolved.indexOf("/");
  expect(response.headers.get("x-durindoor-requested-model")).toBe(requested);
  expect(response.headers.get("x-durindoor-route-path")).toBe(path);
  expect(response.headers.get("x-durindoor-resolved-provider")).toBe(slash > 0 ? resolved.slice(0, slash) : "unknown");
  expect(response.headers.get("x-durindoor-resolved-model")).toBe(slash > 0 ? resolved.slice(slash + 1) : resolved);
  expect(response.headers.get("x-durindoor-fallback-count")).toBe(fallbacks);
  expect(response.headers.get("x-durindoor-attempted-models")).toBe(attempts);
  expect(response.headers.get("x-durindoor-model")).toBe(model);
  expect(response.headers.get("x-durindoor-combo")).toBe(combo);
  expect(response.headers.get("x-model")).toBeNull();
  expect(response.headers.get("x-9router-model")).toBeNull();
  expect(response.headers.get("x-9router-combo")).toBeNull();
  const exposed = response.headers.get("access-control-expose-headers").toLowerCase().split(",").map(v => v.trim());
  for (const name of [
    "x-durindoor-requested-model", "x-durindoor-route-path", "x-durindoor-resolved-provider",
    "x-durindoor-resolved-model", "x-durindoor-fallback-count", "x-durindoor-attempted-models",
    "x-durindoor-model", "x-durindoor-combo",
  ]) expect(exposed).toContain(name);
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
    expect(response.headers.get("x-durindoor-model")).toBe("openai/gpt-4o");
    expect(response.headers.get("x-durindoor-context-window")).toBe("128000");
    expectAttribution(response, { requested: A, path: A, model: "openai/gpt-4o" });
    expect(response.headers.get("x-durindoor-provider")).toBe("openai");
    expect(response.headers.get("x-durindoor-attempts")).toBe("1");
    expect(response.status).toBe(200); expect(response.statusText).toBe("Provider OK");
    expect(response.body).toBe(upstream.body);
    expect(response.headers.get("x-unrelated")).toBe("retained");
    expect(await response.text()).toBe(bytes);
    expect(fixtures.core).toHaveBeenCalledOnce();
  });

  it.each(["0", "false", "FALSE", "False"])("honors DURINDOOR_ROUTE_HEADERS=%s in direct, combo and error dispatch", async (disabled) => {
    vi.stubEnv("DURINDOOR_ROUTE_HEADERS", disabled);
    fixtures.combos.set("optout-combo", [A]);
    for (const [model, status] of [[A, 200], ["optout-combo", 200], [A, 502]]) {
      fixtures.core.mockClear();
      const upstream = new Response(bytes, { status, headers: { "content-type": "text/plain", "x-unrelated": "retained" } });
      fixtures.core.mockResolvedValue(status === 200
        ? { success: true, response: upstream }
        : { success: false, status, error: "terminal", response: upstream });
      const response = await dispatch(model);
      const routeNames = [...response.headers.keys()].filter(name =>
        name.startsWith("x-9router-") || name.startsWith("x-durindoor-") || name === "x-model"
      );
      if (status === 200) {
        expect(response.headers.get("x-durindoor-model")).toBe("openai/gpt-4o");
        expect(response.headers.get("x-durindoor-context-window")).toBe("128000");
        expect(response.headers.get("x-durindoor-provider")).toBeNull();
        expect(response.headers.get("x-durindoor-attempts")).toBeNull();
        expect(response.headers.get("x-durindoor-requested-model")).toBeNull();
        expect(response.headers.get("x-durindoor-route-path")).toBeNull();
        expect(response.headers.get("x-durindoor-resolved-provider")).toBeNull();
        expect(response.headers.get("x-durindoor-resolved-model")).toBeNull();
        expect(response.headers.get("x-durindoor-fallback-count")).toBeNull();
        expect(response.headers.get("x-durindoor-attempted-models")).toBeNull();
        expect(response.headers.get("x-durindoor-combo")).toBeNull();
        expect(response.headers.get("x-9router-model")).toBeNull();
        expect(response.headers.get("x-model")).toBeNull();
        expect(routeNames.sort()).toEqual(["x-durindoor-context-window", "x-durindoor-model"]);
      } else {
        expect(routeNames).toEqual([]);
      }
      expect(response.headers.has("access-control-expose-headers")).toBe(false);
      expect(response.status).toBe(status);
      expect(response.body).toBe(upstream.body);
      expect(response.headers.get("x-unrelated")).toBe("retained");
      expect(await response.text()).toBe(bytes);
      // Direct 502/503/504 still use the existing three-attempt transient retry.
      expect(fixtures.core).toHaveBeenCalledTimes(status === 502 ? 3 : 1);
    }
  });

  it("strips forged legacy attribution on opt-out direct without reading the body", async () => {
    vi.stubEnv("DURINDOOR_ROUTE_HEADERS", "false");
    let pulls = 0;
    const cancel = vi.fn();
    const body = new ReadableStream({ pull() { pulls++; }, cancel }, { highWaterMark: 0 });
    const upstream = forgedOptOutResponse(body);
    fixtures.core.mockResolvedValue({ success: true, response: upstream });
    const { response, clones } = await withResponseClones(() => dispatch(A));
    expect(clones).toBe(0);
    expect(pulls).toBe(0);
    expect(response.status).toBe(200);
    expect(response.bodyUsed).toBe(false);
    expect(response.body).toBe(upstream.body);
    expect(response.body).toBe(body);
    expectOptOutKept(response);
    expect(upstream.headers.get("x-9router-model")).toBe("forged-model");
    await response.body.cancel("client cancelled");
    expect(cancel).toHaveBeenCalledWith("client cancelled");
  });

  it("strips forged legacy attribution on opt-out combo after the existing empty-body probe", async () => {
    vi.stubEnv("DURINDOOR_ROUTE_HEADERS", "false");
    fixtures.combos.set("optout-combo", [A]);
    const upstream = forgedOptOutResponse(bytes);
    fixtures.core.mockResolvedValue({ success: true, response: upstream });
    const { response, clones } = await withResponseClones(() => dispatch("optout-combo"));
    // isBodyEmpty clones once after the strip wrapper. That tee replaces the
    // wrapper body, so the pre-wrapper stream is not the returned body.
    expect(clones).toBe(1);
    expect(response.status).toBe(200);
    expect(response.bodyUsed).toBe(false);
    expectOptOutKept(response);
    expect(upstream.headers.get("x-9router-model")).toBe("forged-model");
    expect(await response.text()).toBe(bytes);
  });

  it("keeps a resolved public alias as the requested identity", async () => {
    const response = await dispatch("public-alias");
    expectAttribution(response, { requested: "public-alias", path: A, model: "openai/gpt-4o" });
    expect(await response.text()).toBe(bytes);
  });

  it("keeps the original requested name across the actual vision reroute", async () => {
    fixtures.settings.visionBridgeEnabled = true; fixtures.settings.visionBridgeModel = A;
    const model = "minimax/MiniMax-M2.1";
    const response = await dispatch(model, { body: { model, messages: [{ role: "user", content: [
      { type: "text", text: "describe" }, { type: "image_url", image_url: { url: "https://fixture.invalid/image.png" } },
    ] }] } });
    expect(response.headers.get("x-durindoor-model")).toBe("openai/gpt-4o");
    expect(response.headers.get("x-durindoor-context-window")).toBe("128000");
    expectAttribution(response, { requested: model, path: A, model: "openai/gpt-4o" });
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
    expectAttribution(response, { requested: A, path: A, model: "openai/gpt-4o" });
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
    expectAttribution(response, { requested: "public-combo", path: `public-combo,${B}`, resolved: B, attempts: `${A},${B}`, fallbacks: "1", combo: "public-combo", model: "openai/gpt-4o-mini" });
    expect(await response.text()).toBe(bytes);
  });

  it("composes trusted nested dispatch after the chat-only response header wrapper", async () => {
    fixtures.combos.set("outer-combo", ["inner-combo"]); fixtures.combos.set("inner-combo", [A, B]);
    fixtures.core.mockImplementation(async ({ modelInfo }) => modelInfo.model === "gpt-4o" ?
      { success: false, status: 429, error: "rate limit", response: providerResponse("rate limit", 429) } :
      { success: true, response: providerResponse() });
    const response = await dispatch("outer-combo");
    expectAttribution(response, { requested: "outer-combo", path: `outer-combo,inner-combo,${B}`, resolved: B,
      attempts: `inner-combo,${A},${B}`, fallbacks: "1", combo: "outer-combo", model: "openai/gpt-4o-mini" });
    expect(await response.text()).toBe(bytes); expect(fixtures.core).toHaveBeenCalledTimes(2);
  });

  it("retains trusted nested attribution after both combo stream reconstructions", async () => {
    fixtures.combos.set("outer-stream", ["inner-stream"]); fixtures.combos.set("inner-stream", [A]);
    const frames = 'data: {"choices":[{"delta":{"content":"unchanged"}}]}\n\ndata: [DONE]\n\n';
    const upstream = providerResponse(frames, 200, { "content-type": "text/event-stream" });
    fixtures.core.mockResolvedValue({ success: true, response: upstream, claudeFast: true });
    const response = await dispatch("outer-stream", { stream: true });
    expectAttribution(response, { requested: "outer-stream", path: `outer-stream,inner-stream,${A}`,
      attempts: `inner-stream,${A}`, combo: "outer-stream", model: "openai/gpt-4o" });
    expect(await response.text()).toBe(frames); expect(fixtures.core).toHaveBeenCalledOnce();
  });

  it("annotates exhausted failure without replacing current status/error pairing or retry-after", async () => {
    fixtures.combos.set("exhausted-combo", [A, B]);
    fixtures.core.mockImplementation(async () => ({ success: false, status: 429, error: "rate limit", response: providerResponse("rate limit", 429, { "retry-after": "60" }) }));
    const response = await dispatch("exhausted-combo");
    expect(response.status).toBe(429); expect(Number(response.headers.get("retry-after"))).toBeGreaterThan(0);
    expectAttribution(response, { requested: "exhausted-combo", path: "exhausted-combo,failed", resolved: "failed", attempts: `${A},${B}`, fallbacks: "1", combo: "exhausted-combo" });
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
      expectAttribution(response, { requested: "no-replay-combo", path: `no-replay-combo,${A}`, attempts: A, combo: "no-replay-combo" });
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
    expectAttribution(response, { requested: "uncertain-combo", path: `uncertain-combo,${A}`, combo: "uncertain-combo" });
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
      expectAttribution(response, { requested: "public-combo", path: "public-combo,unknown", resolved: "unknown", attempts: "unknown-1", combo: "public-combo" });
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
      attempts: "unknown-1,unknown-2", fallbacks: "1", combo: "private-pool" });
    expect([...response.headers].flat().join(" ")).not.toMatch(/connection-one|connection-two|fingerprint-one|fingerprint-two/);
  });

  it("replaces an unmarked upstream model spoof and keeps local context, provider, attempts and combo name", async () => {
    fixtures.combos.set("kept-combo", [A]);
    const upstream = providerResponse(bytes, 200, {
      "x-durindoor-model": "forged-model",
      "x-durindoor-context-window": "128000",
      "x-durindoor-requested-model": "forged-combo",
      "x-durindoor-combo": "true",
    });
    fixtures.core.mockResolvedValue({ success: true, response: upstream });
    const response = await dispatch("kept-combo");
    expect(response.headers.get("x-durindoor-model")).toBe(A);
    expect(response.headers.get("x-durindoor-context-window")).toBe("128000");
    expect(response.headers.get("x-durindoor-provider")).toBe("openai");
    expect(response.headers.get("x-durindoor-attempts")).toBe("1");
    expect(response.headers.get("x-durindoor-combo")).toBe("kept-combo");
    expect(response.headers.get("x-durindoor-requested-model")).toBe("kept-combo");
    expect(response.headers.get("x-durindoor-route-path")).toBe(`kept-combo,${A}`);
    expect(response.headers.get("x-9router-combo")).toBeNull();
    expect(response.headers.get("x-model")).toBeNull();
    expect([...response.headers].flat().join(" ")).not.toMatch(/forged-model|forged-combo|evil\/private/);
    expect(await response.text()).toBe(bytes);
  });

  it("keeps a local served model when the public leaf is unknown", async () => {
    const upstream = withRouteResponseHeaders(providerResponse(bytes, 200, {
      "x-durindoor-context-window": "128000",
    }), { provider: "cx", model: "gpt-6.2-sol", attempts: 2 });
    const response = await handleComboChat({
      body: { model: "public-combo", stream: true },
      models: ["connection-private-4850|fp|fingerprint-private-4850"],
      comboName: "public-combo", comboStrategy: "fallback", autoSwitch: false, log,
      handleSingleModel: async () => upstream,
    });
    expect(response.headers.get("x-durindoor-model")).toBe("gpt-6.2-sol");
    expect(response.headers.get("x-durindoor-provider")).toBe("cx");
    expect(response.headers.get("x-durindoor-context-window")).toBe("128000");
    expect(response.headers.get("x-durindoor-attempts")).toBe("2");
    expect(response.headers.get("x-durindoor-combo")).toBe("public-combo");
    expect(response.headers.get("x-durindoor-route-path")).toBe("public-combo,unknown");
    expect(response.headers.get("x-durindoor-resolved-provider")).toBe("unknown");
    expect(response.headers.get("x-model")).toBeNull();
    expect(response.headers.get("x-9router-model")).toBeNull();
    expect([...response.headers].flat().join(" ")).not.toMatch(/credential-private|connection-private|fingerprint-private|evil\/private/);
    expect(await response.text()).toBe(bytes);
  });

  it("does not treat a registered model header as proof this response served it", async () => {
    const upstream = providerResponse(bytes, 200, { "x-durindoor-model": "openai/gpt-4o" });
    const response = await handleComboChat({
      body: { model: "public-combo", stream: true },
      models: ["connection-private-4850|fp|fingerprint-private-4850"],
      comboName: "public-combo", comboStrategy: "fallback", autoSwitch: false, log,
      handleSingleModel: async () => upstream,
    });
    expectAttribution(response, {
      requested: "public-combo", path: "public-combo,unknown", resolved: "unknown",
      attempts: "unknown-1", combo: "public-combo", model: "unknown",
    });
    expect([...response.headers].flat().join(" ")).not.toMatch(/openai\/gpt-4o|credential-private|connection-private|fingerprint-private/);
    expect(await response.text()).toBe(bytes);
  });

  it("keeps compact on the actual route -> handleChat -> direct dispatch pipeline", async () => {
    const req = new Request("https://router.test/v1/responses/compact", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ model: "cx/gpt-5.3-codex", input: "compact this" }) });
    const response = await compact(req);
    expect(response.headers.get("x-durindoor-context-window")).toBe("400000");
    expectAttribution(response, { requested: "cx/gpt-5.3-codex", path: "codex/gpt-5.3-codex", resolved: "codex/gpt-5.3-codex", model: "codex/gpt-5.3-codex" });
    expect(fixtures.core).toHaveBeenCalledOnce();
    const options = fixtures.core.mock.calls[0][0];
    expect(options.clientRawRequest.endpoint).toBe("/v1/responses/compact");
    expect(options.body).not.toHaveProperty("_compact"); expect(options.body.input).toBe("compact this");
    expect(await response.text()).toBe(bytes);
  });
});
