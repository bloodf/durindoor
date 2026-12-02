import { beforeEach, describe, expect, it, vi } from "vitest";

// #2815: POST /v1/responses must authorize previous_response_id before dispatch.
// The handler and operator resolution are real; ownership storage, credentials
// and the physical transport are mocked.
const m = vi.hoisted(() => ({
  auth: null, owners: new Map(), observed: [],
  fetch: vi.fn(), credentials: vi.fn(), readOwner: vi.fn(), createOwner: vi.fn(),
}));
vi.mock("@/sse/services/admission.js", () => ({ admit: async () => ({ apiKey: "gateway", auth: m.auth }) }));
vi.mock("@/sse/services/auth.js", () => ({ getProviderCredentialsWithQuotaPreflight: m.credentials, resolveClientApiKey: vi.fn() }));
vi.mock("@/sse/services/apiKeyPolicy.js", () => ({ enforceApiKeyModelPolicy: async () => null }));
vi.mock("@/sse/services/nativeUsage.js", () => ({
  nativeDirectSessionAllowed: async () => true,
  nativeUsageAdmission: async () => null,
  observeNativeResponse: (response, options) => { m.observed.push(options); return response; },
}));
vi.mock("@/sse/services/model.js", () => ({ getModelInfo: async (id) => ({ provider: id.split("/")[0], model: id.split("/")[1] }) }));
vi.mock("@/lib/localDb", () => ({ getApiKeyById: vi.fn(), getSettings: vi.fn() }));
vi.mock("@/lib/db/repos/usageRepo.js", () => ({ getBillingEpoch: async () => "epoch-now" }));
vi.mock("@/sse/services/nativeResourceOwners.js", () => ({ readNativeResourceOwner: m.readOwner, createNativeResourceOwner: m.createOwner }));
vi.mock("open-sse/utils/proxyFetch.js", () => ({ proxyAwareFetch: m.fetch }));
vi.mock("open-sse/providers/registry/index.js", () => ({ default: [{ id: "openai", models: [{ id: "model-a" }, { id: "model-b" }] }] }));

const { handleNativeProvider } = await import("../../src/sse/handlers/nativeProvider.js");

const keyA = { ok: true, stored: true, apiKeyId: "key-a", billingEpoch: "epoch-now" };
const keyB = { ok: true, stored: true, apiKeyId: "key-b", billingEpoch: "epoch-now" };
const operator = { ok: true, operator: true, billingEpoch: "epoch-now" };
const slot = (provider, connectionId, resourceId) => `${provider}|${connectionId}|${resourceId}`;

function create(raw, { auth = keyA, query = "", headers = {} } = {}) {
  m.auth = auth;
  const request = new Request(`http://local/v1/responses${query}`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: raw });
  return handleNativeProvider(request, "openai", "/v1/responses");
}
const continuation = (previous, extra = {}) => JSON.stringify({ model: "model-a", previous_response_id: previous, ...extra });

async function expectRefused(response, status, message) {
  expect(response.status).toBe(status);
  expect((await response.json()).error.message).toBe(message);
  expect(m.fetch).not.toHaveBeenCalled();
  expect(m.createOwner).not.toHaveBeenCalled();
}

beforeEach(() => {
  vi.clearAllMocks();
  m.owners.clear();
  m.observed.length = 0;
  m.owners.set(slot("openai", "conn-a", "resp_a"), { ownerId: "key-a", model: "model-a", usageEventId: "event-a", billingEpoch: "epoch-old" });
  m.readOwner.mockImplementation(async (...identity) => m.owners.get(slot(...identity)) || null);
  m.createOwner.mockImplementation(async (owner) => { m.owners.set(slot(owner.provider, owner.connectionId, owner.resourceId), owner); });
  m.credentials.mockResolvedValue({ apiKey: "vendor-secret", connectionId: "conn-a" });
  m.fetch.mockImplementation(async () => Response.json({ id: "resp_new" }));
});

describe("native previous_response_id ownership", () => {
  it("lets only the creating key continue a response it just created", async () => {
    m.fetch.mockImplementationOnce(async () => Response.json({ id: "resp_fresh" }));
    expect((await create('{"model":"model-a"}')).status).toBe(200);
    await m.observed[0].onValue({ id: "resp_fresh" });
    m.fetch.mockClear();
    m.createOwner.mockClear();

    await expectRefused(await create(continuation("resp_fresh"), { auth: keyB }), 403, "Forbidden");
    expect((await create(continuation("resp_fresh"))).status).toBe(200);
    expect(m.fetch).toHaveBeenCalledOnce();
  });

  it("forwards the owner's reference unchanged and bills the new response to the caller", async () => {
    const response = await create(continuation("resp_a"));
    expect(response.status).toBe(200);
    expect(response.headers.get("x-9router-connection-id")).toBe("conn-a");
    expect(m.readOwner).toHaveBeenCalledWith("openai", "conn-a", "resp_a");
    expect(m.fetch.mock.calls[0][1].body).toBe('{"model":"model-a","previous_response_id":"resp_a"}');
    expect(m.observed[0]).toMatchObject({ apiKeyId: "key-a", billingEpoch: "epoch-now", terminalOnly: false });
    expect(m.observed[0].usageEventId).not.toBe("event-a");
    await m.observed[0].onValue({ id: "resp_new" });
    expect(m.createOwner).toHaveBeenCalledWith(expect.objectContaining({ ownerId: "key-a", resourceId: "resp_new", billingEpoch: "epoch-now" }));
  });

  it("lets the operator continue another key's recorded response", async () => {
    expect((await create(continuation("resp_a"), { auth: operator })).status).toBe(200);
    expect(m.fetch).toHaveBeenCalledOnce();
  });

  it.each([["a key", keyA], ["the operator", operator]])("refuses an unrecorded reference from %s", async (_label, auth) => {
    await expectRefused(await create(continuation("resp_unknown"), { auth }), 403, "Unknown native resource owner");
  });

  it("scopes the record to the selected connection, never to a caller header", async () => {
    m.credentials.mockResolvedValue({ apiKey: "vendor-secret", connectionId: "conn-b" });
    const response = await create(continuation("resp_a"), { headers: { "x-connection-id": "conn-b" } });
    await expectRefused(response, 403, "Unknown native resource owner");
    expect(m.readOwner).toHaveBeenCalledWith("openai", "conn-b", "resp_a");
  });

  it("does not let a connection pin authorize a foreign key", async () => {
    const response = await create(continuation("resp_a"), { auth: keyB, headers: { "x-connection-id": "conn-a" } });
    await expectRefused(response, 403, "Forbidden");
  });

  it("refuses a model that differs from the referenced response", async () => {
    const response = await create('{"model":"model-b","previous_response_id":"resp_a"}');
    await expectRefused(response, 400, "Native resource model does not match its creation model");
  });

  it.each([null, 7, true, ["resp_a"], { id: "resp_a" }, "", " ", "resp_a ", "../resp_a", "resp_a,resp_b"])(
    "refuses a malformed reference: %j",
    async (previous) => {
      await expectRefused(await create(continuation(previous), { auth: operator }), 400, "Invalid native resource reference");
      expect(m.readOwner).not.toHaveBeenCalled();
    },
  );

  it.each([
    '{"model":"model-a","previous_response_id":"resp_a","previous_response_id":"resp_a"}',
    '{"model":"model-a","previous_response_id":"resp_victim","previous_response_id":"resp_a"}',
    '{"model":"model-a","previous_response_id":"resp_a","Previous_Response_ID":"resp_victim"}',
    '{"model":"model-a","previous_response_id":"resp_a","previous\\u005fresponse_id":"resp_victim"}',
    '{"model":"model-a","PREVIOUS_RESPONSE_ID":"resp_a"}',
  ])("refuses an ambiguous body reference: %s", async (raw) => {
    await expectRefused(await create(raw), 400, "Ambiguous native resource ID");
  });

  it.each(["previous_response_id", "Previous_Response_ID"])("refuses a %s query reference", async (name) => {
    await expectRefused(await create('{"model":"model-a"}', { query: `?${name}=resp_a` }), 400, "Ambiguous native resource ID");
  });

  it("creates a response without a reference and records its owner", async () => {
    const raw = '{"model":"model-a","input":"hello"}';
    expect((await create(raw, { auth: keyB })).status).toBe(200);
    expect(m.readOwner).not.toHaveBeenCalled();
    expect(m.fetch.mock.calls[0][1].body).toBe(raw);
    await m.observed[0].onValue({ id: "resp_new" });
    expect(m.createOwner).toHaveBeenCalledWith(expect.objectContaining({ ownerId: "key-b", connectionId: "conn-a", resourceId: "resp_new" }));
  });
});
