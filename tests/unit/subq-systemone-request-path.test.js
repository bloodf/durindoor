/**
 * SubQ offline System One request-path proof (#2034, Refs #1072).
 *
 * The frozen upstream head decolua/9router#4800 (head 87372642011cc4c8aaad4e0acfae3626cfacb29c,
 * base f39d8f07481ae8518e93175f0ecaaafa61573c6c, diffSHA256
 * 9e64109c6c91b27e49037133df342388088998e335ef61628bfc53c6253ba6ac) contributes the SubQ
 * registry entry (open-sse/providers/registry/subq.js) and the registry wiring only — it carries
 * no System One executor, no handler and no upstream test beyond a registry-membership check.
 * The dispatch asserted here is durindoor's own generic System One core
 * (open-sse/handlers/systemoneCore.js) driven by the frozen registry entry against a closed
 * mock network.
 *
 * Synthetic fixtures only: no SubQ account, no live network, no real credential.
 * This proves the offline request path of the frozen registry entry only. It says nothing
 * about the live SubQ service, and nothing about AvalAI services, logo or alias facets.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { handleSystemoneCore } from "../../open-sse/handlers/systemoneCore.js";
import { getExecutor } from "../../open-sse/executors/index.js";
import { getModelInfoCore } from "../../open-sse/services/model.js";
import { getProvidersByKind } from "../../src/shared/constants/providers.js";
import { PROVIDER_MEDIA } from "../../open-sse/providers/index.js";

const SUBQ_URL = "https://api.subq.ai/v1/systemone";
const SUBQ_KEY = "sk-subq-synthetic-4800";
const MODEL = "subq-snap-preview";

const decisionBody = () => ({
  model: MODEL,
  state: "Customer: I was charged twice for my order this morning.",
  questions: { is_urgent: { type: "noul", instructions: "Is this urgent?" } },
});

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), { status, headers: { "content-type": "application/json" } });
}

/** The closed mock network: only the SubQ System One endpoint answers. */
function installNetwork(handler) {
  const fetchMock = vi.fn(async (url, init) => {
    if (url !== SUBQ_URL) throw new Error(`unexpected request to ${url}`);
    return handler(init);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const credentials = () => ({ apiKey: SUBQ_KEY, connectionId: "conn-subq-synthetic" });

function dispatch(overrides = {}) {
  return handleSystemoneCore({
    body: decisionBody(),
    modelInfo: { provider: "subq", model: MODEL },
    credentials: credentials(),
    proxyOptions: { disableEnvProxy: true },
    ...overrides,
  });
}

describe("SubQ offline System One request path (#2034)", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("selects SubQ from the registry for the System One service kind", async () => {
    // Control: the frozen registry entry is the one that drives the dispatch.
    const listed = getProvidersByKind("systemone").find((entry) => entry.id === "subq");
    expect(listed).toBeDefined();
    expect(PROVIDER_MEDIA.subq.systemoneConfig).toEqual({
      baseUrl: SUBQ_URL,
      authType: "apikey",
      authHeader: "bearer",
    });
    expect(await getModelInfoCore(`subq/${MODEL}`, {})).toEqual({ provider: "subq", model: MODEL });
  });

  it("POSTs the decision envelope to the SubQ System One endpoint with the bearer credential", async () => {
    const fetchMock = installNetwork(async () => jsonResponse({ answers: { is_urgent: { type: "noul", noul: 0.91 } } }));

    const result = await dispatch();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(SUBQ_URL);
    expect(init.method).toBe("POST");
    expect(init.headers.Authorization).toBe(`Bearer ${SUBQ_KEY}`);
    expect(init.headers["Content-Type"]).toBe("application/json");
    const sent = JSON.parse(init.body);
    expect(sent.model).toBe(MODEL);
    expect(sent.state).toMatch(/charged twice/);
    expect(sent.questions.is_urgent).toEqual({ type: "noul", instructions: "Is this urgent?" });
    expect(result.success).toBe(true);
  });

  it("returns the provider's answers and maps the System One usage", async () => {
    const upstream = {
      model: MODEL,
      answers: { is_urgent: { type: "noul", noul: 0.99 } },
      usage: { input_tokens: 312, output_tokens: 48 },
    };
    installNetwork(async () => jsonResponse(upstream));

    const result = await dispatch();

    expect(result.success).toBe(true);
    expect(result.usage).toEqual({ prompt_tokens: 312, completion_tokens: 48 });
    expect(await result.response.json()).toEqual(upstream);
    expect(result.response.headers.get("Access-Control-Allow-Origin")).toBe("*");
  });

  it("keeps the request on the registry endpoint when the body or the connection names another host", async () => {
    const fetchMock = installNetwork(async () => jsonResponse({ answers: {} }));
    const creds = {
      ...credentials(),
      providerSpecificData: { baseUrl: "https://evil.example/v1/systemone" },
    };

    await dispatch({
      credentials: creds,
      body: {
        ...decisionBody(),
        baseUrl: "https://evil.example/v1/systemone",
        upstreamUrl: "http://169.254.169.254",
      },
    });

    const [url, init] = fetchMock.mock.calls[0];
    // The endpoint is registry-fixed: neither the request body nor the stored
    // connection data may select another host.
    expect(url).toBe(SUBQ_URL);
    expect(url).not.toContain("evil.example");
    // The decision payload is a native passthrough, so the inert client field
    // still reaches the upstream verbatim — it never steers the request.
    const sent = JSON.parse(init.body);
    expect(sent.baseUrl).toBe("https://evil.example/v1/systemone");
    expect(sent.state).toMatch(/charged twice/);
  });

  it("does not mutate the SubQ credentials and keeps the key out of the request body", async () => {
    installNetwork(async () => jsonResponse({ answers: {} }));
    const creds = credentials();
    const before = JSON.stringify(creds);

    await dispatch({ credentials: creds });

    expect(JSON.stringify(creds)).toBe(before);
    const [, init] = vi.mocked(globalThis.fetch).mock.calls[0];
    expect(init.body).not.toContain(SUBQ_KEY);
  });

  it("reports a rejected credential as a failure, not a success", async () => {
    const fetchMock = installNetwork(async () => jsonResponse({ error: { message: "invalid api key" } }, 401));

    const result = await dispatch();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.success).toBe(false);
    expect(result.status).toBe(401);
    expect(result.error).toMatch(/invalid api key/);
  });

  it("reports a rejected decision body as a failure, not a success", async () => {
    const fetchMock = installNetwork(async () => jsonResponse({ error: { message: "state is required" } }, 400));

    const result = await dispatch();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.success).toBe(false);
    expect(result.status).toBe(400);
    expect(result.error).toMatch(/state is required/);
  });

  it("does not report an unreadable provider body as a success", async () => {
    installNetwork(async () => new Response("not json", { status: 200, headers: { "content-type": "text/plain" } }));

    const result = await dispatch();

    expect(result.success).toBe(false);
    expect(result.status).toBe(502);
    expect(result.error).toMatch(/Invalid JSON response/);
  });

  it("refuses to dispatch a SubQ request when the connection demands a strict proxy", async () => {
    const fetchMock = installNetwork(async () => jsonResponse({ answers: {} }));

    const result = await dispatch({ proxyOptions: { strictProxy: true } });

    // A strict proxy pool is an egress boundary: the request never leaves the process.
    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.success).toBe(false);
    expect(result.status).toBe(502);
    expect(result.error).toMatch(/Proxy required but unavailable/);
  });

  it("refuses a provider without a System One endpoint without sending anything", async () => {
    const fetchMock = installNetwork(async () => jsonResponse({ answers: {} }));

    const result = await dispatch({ modelInfo: { provider: "openai", model: "gpt-5" } });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.success).toBe(false);
    expect(result.status).toBe(400);
    expect(result.error).toMatch(/does not support System One/i);
  });

  it("fails closed when the chat lane tries to derive an endpoint for SubQ", () => {
    // SubQ declares no chat transport, so the chat executor must refuse to
    // invent one instead of sending the SubQ key to some other host.
    expect(() => getExecutor("subq").buildUrl(MODEL, false))
      .toThrow(/no supported transport endpoint/);
  });
});
