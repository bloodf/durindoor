import { beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ dispatch: vi.fn(), policy: vi.fn(), credentials: vi.fn() }));
vi.mock("@/sse/services/admission.js", () => ({ admit: async () => ({ settings: {}, apiKey: "dummy", auth: { apiKeyId: "key" } }) }));
vi.mock("@/sse/services/apiKeyPolicy.js", () => ({ enforceApiKeyModelPolicy: m.policy, recordAcceptedJobUsage: vi.fn(), recordApiKeyUsage: vi.fn(), recordApiKeyUsageForResponse: vi.fn() }));
vi.mock("@/sse/services/auth.js", () => ({ getProviderCredentialsWithQuotaPreflight: m.credentials, markAccountUnavailable: vi.fn(), clearAccountError: vi.fn() }));
vi.mock("@/sse/services/model.js", () => ({ getModelInfo: async (id) => ({ provider: "xai", model: id.split("/").at(-1) }) }));
// The app token-refresh adapter keeps its real public surface. `video.js` reads
// the frozen `refreshRuntime` binding when it dispatches and passes it to the
// core as the app-owned refresh callback boundary; a factory mock that
// returned only the two call sites dropped that export, so the dispatch path
// threw `No "refreshRuntime" export is defined on the ... mock` and every
// request that reached the provider answered 500 instead of 200. The partial
// mock below preserves every real export (TOKEN_EXPIRY_BUFFER_MS,
// refreshRuntime, runtimeOptions, ...) and stubs only the two entrypoints this
// suite must not execute: the proactive provider refresh, which would reach
// the network, and the durable credential write, which would touch localDb.
// The real adapter is import-side-effect free — its app callbacks load lazily
// on first use — so loading it here performs no credential or network access.
vi.mock("@/sse/services/tokenRefresh.js", async (importOriginal) => ({
  ...(await importOriginal()),
  checkAndRefreshToken: async (_p, c) => c,
  updateProviderCredentials: vi.fn(),
}));
vi.mock("@/lib/localDb", () => ({ getSettings: async () => ({}), getApiKeyByKey: vi.fn(), getProviderConnectionById: vi.fn(), getApiKeyProviderConnectionIds: async () => [] }));
vi.mock("@/lib/db/repos/usageRepo.js", () => ({ retractAcceptedUsage: vi.fn(), getBillingEpoch: async () => null }));
vi.mock("@/lib/db/repos/mediaJobsRepo.js", () => ({ createMediaJob: vi.fn(), getMediaJob: vi.fn(), finishMediaJob: vi.fn() }));
vi.mock("@/lib/db/repos/reportQueriesRepo.js", () => ({ assertVideoBillingEpoch: vi.fn() }));
vi.mock("open-sse/handlers/videoCore.js", async (original) => ({ ...await original(), handleVideoProxyCore: m.dispatch }));
vi.mock("@/sse/services/mediaRoutes.js", async (original) => ({ ...await original(), resolveMediaRoute: async () => ({ models: ["xai/grok-imagine-video"] }), listMediaRouteCandidates: async () => [{ id: "xai/grok-imagine-video" }] }));
import { parseMediaType } from "../../src/shared/utils/mediaType.js";
import { handleVideoCreate } from "../../src/sse/handlers/video.js";
const send = (type, raw) => handleVideoCreate(new Request("http://local/v1/videos/generations", { method: "POST", headers: { "content-type": type }, body: raw }), "generations");
beforeEach(() => {
  vi.resetAllMocks();
  m.policy.mockImplementation(async (_r, id) => id.endsWith("/denied") ? new Response("denied", { status: 403 }) : null);
  m.credentials.mockResolvedValue({ apiKey: "dummy", connectionId: "conn" });
  m.dispatch.mockImplementation(async () => ({ success: true, job: { resourceId: "job" }, response: Response.json({ id: "job" }) }));
});
it.each(["APPLICATION/JSON", "Application/Json; charset=utf-8"])("inspects %s instead of using allowed default", async (type) => {
  expect((await send(type, '{"model":"xai/denied"}')).status).toBe(403);
  expect(m.dispatch).not.toHaveBeenCalled();
});
it("dispatches the canonical model and preserves unrelated bytes", async () => {
  expect((await send("APPLICATION/JSON", '{"model":"xai/grok-imagine-video","n":9007199254740993}')).status).toBe(200);
  expect(m.dispatch.mock.calls[0][0].rawBody).toBe('{"model":"grok-imagine-video","n":9007199254740993}');
});
it.each(["text/plain", "application/jsonx", "application/json;", "application/json, text/plain"])("rejects %s without dispatch", async (type) => {
  expect((await send(type, '{"model":"xai/denied"}')).status).toBe(400);
  expect(m.dispatch).not.toHaveBeenCalled();
});
it("rejects duplicate JSON models", async () => {
  expect((await send("APPLICATION/JSON", '{"model":"denied","model":"xai/grok-imagine-video"}')).status).toBe(400);
  expect(m.dispatch).not.toHaveBeenCalled();
});
it("preserves supported multipart bytes and boundary", async () => {
  const raw = '--fixture\r\nContent-Disposition: form-data; name="model"\r\n\r\ngrok-imagine-video\r\n--fixture--\r\n';
  expect((await send("multipart/form-data; boundary=fixture", raw)).status).toBe(200);
  expect(Buffer.from(m.dispatch.mock.calls[0][0].rawBody).toString()).toBe(raw);
  expect(m.dispatch.mock.calls[0][0].contentType).toBe("multipart/form-data; boundary=fixture");
});

it("inserts the canonical default while retaining unrelated JSON bytes", async () => {
  expect((await send("Application/Json", '{"n":9007199254740993}')).status).toBe(200);
  const raw = m.dispatch.mock.calls[0][0].rawBody;
  expect(raw).toContain('9007199254740993');
  expect(JSON.parse(raw).model).toBe("grok-imagine-video");
});

it("rejects duplicate multipart models before dispatch", async () => {
  const raw = '--fixture\r\nContent-Disposition: form-data; name="model"\r\n\r\ngrok-imagine-video\r\n--fixture\r\nContent-Disposition: form-data; name="model"\r\n\r\ndenied\r\n--fixture--\r\n';
  expect((await send("multipart/form-data; boundary=fixture", raw)).status).toBe(400);
  expect(m.dispatch).not.toHaveBeenCalled();
});

it.each(["application/json\u00a0", "application/json; p=\"bad\u007fvalue\"", "application/json; p=\"bad\u0001value\""])("rejects invalid media type grammar %s", async (type) => {
  expect((await send(type, '{"model":"xai/grok-imagine-video"}')).status).toBe(400);
  expect(m.dispatch).not.toHaveBeenCalled();
});
it.each(["\tApplication/Json ; p=\"a\\\"b\"\t", "application/json; p=\"a\tb\""])("accepts valid media type grammar %s", async (type) => {
  expect((await send(type, '{"model":"xai/grok-imagine-video"}')).status).toBe(200);
  expect(m.dispatch).toHaveBeenCalledOnce();
});

it("parses vendor JSON and valid quoted parameter escapes", () => {
  expect(parseMediaType(' Application/Vnd.Example+Json; p="a\\"b"\t')).toBe("application/vnd.example+json");
});
