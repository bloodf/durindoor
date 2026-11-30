import { beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ fetch: vi.fn(), policy: vi.fn(), direct: vi.fn(), credentials: vi.fn() }));
vi.mock("@/sse/services/admission.js", () => ({ admit: async () => ({ apiKey: "dummy", auth: { apiKeyId: "key", billingEpoch: null } }) }));
vi.mock("@/sse/services/apiKeyPolicy.js", () => ({ enforceApiKeyModelPolicy: m.policy }));
vi.mock("@/sse/services/auth.js", () => ({ getProviderCredentialsWithQuotaPreflight: m.credentials }));
vi.mock("@/sse/services/nativeUsage.js", () => ({ nativeDirectSessionAllowed: m.direct, nativeUsageAdmission: async () => null, observeNativeResponse: (r) => r }));
vi.mock("@/sse/services/model.js", () => ({ getModelInfo: async (id) => ({ provider: id.split("/")[0], model: id.split("/")[1] }) }));
vi.mock("@/lib/localDb", () => ({ getApiKeyById: vi.fn() }));
vi.mock("@/lib/db/repos/usageRepo.js", () => ({ getBillingEpoch: async () => null }));
vi.mock("@/sse/services/resourceOwnership.js", () => ({ resolveResourceOwner: async () => ({ authorized: true, ownerId: "key" }) }));
vi.mock("@/sse/services/nativeResourceOwners.js", () => ({ createNativeResourceOwner: vi.fn(), readNativeResourceOwner: vi.fn() }));
vi.mock("open-sse/utils/proxyFetch.js", () => ({ proxyAwareFetch: m.fetch }));
vi.mock("open-sse/providers/registry/index.js", () => ({ default: [{ id: "openai", models: [{ id: "allowed" }, { id: "denied" }] }, { id: "anthropic", models: [{ id: "allowed" }] }, { id: "minimax", models: [{ id: "allowed" }] }] }));
import { handleNativeProvider } from "../../src/sse/handlers/nativeProvider.js";
const send = (type, raw, path = "/v1/responses", provider = "openai") => handleNativeProvider(new Request(`http://local${path}?model=${provider}/allowed`, { method: "POST", headers: { "content-type": type }, body: raw }), provider, path);
beforeEach(() => {
  vi.resetAllMocks();
  m.policy.mockImplementation(async (_r, id) => id.endsWith("/denied") ? new Response("denied", { status: 403 }) : null);
  m.direct.mockResolvedValue(true);
  m.credentials.mockResolvedValue({ apiKey: "dummy", connectionId: "conn" });
  m.fetch.mockImplementation(async () => Response.json({ id: "file" }));
});
it.each(["APPLICATION/JSON", "Application/Json; Charset=\"utf-8\""])("inspects %s before query-model admission", async (type) => {
  expect((await send(type, '{"model":"denied"}')).status).toBe(403);
  expect(m.fetch).not.toHaveBeenCalled();
});
it("dispatches canonical JSON without changing unrelated numeric bytes", async () => {
  expect((await send("APPLICATION/JSON", '{"model":"openai/allowed","n":9007199254740993}')).status).toBe(200);
  expect(m.fetch.mock.calls[0][1].body).toBe('{"model":"allowed","n":9007199254740993}');
});
it("checks background under mixed-case JSON", async () => {
  m.direct.mockResolvedValue(false);
  expect((await send("Application/Json", '{"background":true}')).status).toBe(403);
  expect(m.fetch).not.toHaveBeenCalled();
});
it("checks nested session models", async () => {
  expect((await send("APPLICATION/JSON", '{"session":{"model":"denied"}}', "/v1/realtime/client_secrets")).status).toBe(403);
  expect(m.fetch).not.toHaveBeenCalled();
});
it.each(["text/plain", "application/jsonx", "x-application/json", "application/json;", "application/json; charset", "application/json, text/plain"])("rejects uninspectable %s", async (type) => {
  expect((await send(type, '{"model":"denied"}')).status).toBe(400);
  expect(m.fetch).not.toHaveBeenCalled();
});
it("dispatches a bodyless POST without a content type", async () => {
  const request = new Request("http://local/v1/responses?model=openai/allowed", { method: "POST" });
  expect((await handleNativeProvider(request, "openai", "/v1/responses")).status).toBe(200);
  expect(m.fetch).toHaveBeenCalledOnce();
});
it("rejects a present body without a content type", async () => {
  const request = new Request("http://local/v1/responses?model=openai/allowed", { method: "POST", body: new Uint8Array([123, 125]) });
  expect((await handleNativeProvider(request, "openai", "/v1/responses")).status).toBe(400);
  expect(m.fetch).not.toHaveBeenCalled();
});
it("preserves opaque file upload bytes and multipart boundaries", async () => {
  const raw = '--fixture\r\nContent-Disposition: form-data; name="file"; filename="a.txt"\r\nContent-Type: text/plain\r\n\r\nhello\r\n--fixture--\r\n';
  expect((await send("multipart/form-data; boundary=fixture", raw, "/v1/files", "anthropic")).status).toBe(200);
  expect(await new Response(m.fetch.mock.calls[0][1].body).text()).toBe(raw);
});

it("retains duplicate model guards under mixed-case JSON", async () => {
  expect((await send("APPLICATION/JSON", '{"model":"denied","model":"allowed"}')).status).toBe(400);
  expect(m.fetch).not.toHaveBeenCalled();
});
it("preserves binary file upload support", async () => {
  expect((await send("application/octet-stream", "opaque-file", "/v1/files", "anthropic")).status).toBe(200);
  expect(await new Response(m.fetch.mock.calls[0][1].body).text()).toBe("opaque-file");
});

it("rejects multipart on JSON session paths before nested models can hide", async () => {
  expect((await send("multipart/form-data; boundary=fixture", "--fixture--\r\n", "/v1/realtime/client_secrets")).status).toBe(400);
  expect(m.fetch).not.toHaveBeenCalled();
});

it("retains supported multipart transcription model rewriting", async () => {
  const raw = '--fixture\r\nContent-Disposition: form-data; name="model"\r\n\r\nminimax/allowed\r\n--fixture--\r\n';
  expect((await send("multipart/form-data; boundary=fixture", raw, "/v1/speech_to_text", "minimax")).status).toBe(200);
  expect(m.fetch.mock.calls[0][1].body.get("model")).toBe("allowed");
});

it("serializes rewritten multipart with a matching boundary and intact file", async () => {
  const raw = '--fixture\r\nContent-Disposition: form-data; name="model"\r\n\r\nminimax/allowed\r\n--fixture\r\nContent-Disposition: form-data; name="file"; filename="sample.txt"\r\nContent-Type: text/plain\r\n\r\nhello bytes\r\n--fixture--\r\n';
  m.fetch.mockImplementation(async (url, options) => {
    const outbound = new Request(url, options);
    const form = await outbound.formData();
    expect(form.get("model")).toBe("allowed");
    expect(form.get("file").name).toBe("sample.txt");
    expect(await form.get("file").text()).toBe("hello bytes");
    return Response.json({ id: "file" });
  });
  expect((await send("multipart/form-data; boundary=fixture", raw, "/v1/speech_to_text", "minimax")).status).toBe(200);
  expect(m.fetch).toHaveBeenCalledOnce();
});

it.each([
  '{"session":{"model":"denied"},"session":{"model":"allowed"}}',
  '{"session":{},"session":{"model":"allowed"}}',
  '{"session":{"delegation":{"responses":{"model":"denied"}},"delegation":{"responses":{"model":"allowed"}}}}',
  '{"session":{"audio":{"input":{"transcription":{}}},"audio":{"input":{"transcription":{"model":"allowed"}}}}}',
])("rejects ambiguous model ancestors: %s", async (raw) => {
  expect((await send("application/json", raw, "/v1/realtime/client_secrets")).status).toBe(400);
  expect(m.policy).not.toHaveBeenCalled();
  expect(m.fetch).not.toHaveBeenCalled();
});

it("rejects a file-valued multipart model even with a query model", async () => {
  const raw = '--fixture\r\nContent-Disposition: form-data; name="model"; filename="model.txt"\r\nContent-Type: text/plain\r\n\r\nallowed\r\n--fixture--\r\n';
  expect((await send("multipart/form-data; boundary=fixture", raw, "/v1/speech_to_text", "minimax")).status).toBe(400);
  expect(m.fetch).not.toHaveBeenCalled();
});
it("allows query fallback when multipart model is absent", async () => {
  const raw = '--fixture\r\nContent-Disposition: form-data; name="file"; filename="a.txt"\r\n\r\nhello\r\n--fixture--\r\n';
  expect((await send("multipart/form-data; boundary=fixture", raw, "/v1/speech_to_text", "minimax")).status).toBe(200);
  expect(m.fetch).toHaveBeenCalledOnce();
});

// Parameters require name=value; HTTP OWS is allowed around separators only.
it.each(["application/json; charset =utf-8", "application/json; charset= utf-8", "application/json; charset\t=\tutf-8"])("rejects whitespace around parameter equals: %s", async (type) => {
  expect((await send(type, '{"model":"allowed"}')).status).toBe(400);
  expect(m.fetch).not.toHaveBeenCalled();
});
it("allows HTTP whitespace around the parameter separator", async () => {
  expect((await send("application/json \t; \tcharset=utf-8", '{"model":"allowed"}')).status).toBe(200);
  expect(m.fetch).toHaveBeenCalledOnce();
});
