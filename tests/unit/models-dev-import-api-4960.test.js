import { beforeAll, afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const transport = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock("open-sse/utils/proxyFetch.js", async (original) => ({ ...await original(), proxyAwareFetch: transport.fetch }));
vi.mock("@/shared/utils/machineId", () => ({ getConsistentMachineId: async () => "test-cli" }));
import { getAdapter } from "../../src/lib/db/driver.js";
import { importModels, getCatalog, getProviderModels } from "../../src/lib/modelsDev/service.js";
import { POST as refresh } from "../../src/app/api/models-dev/refresh/route.js";
import { POST as importApi } from "../../src/app/api/models-dev/import/route.js";
import { POST as bulk } from "../../src/app/api/models/custom/bulk/route.js";
import { GET as listApi } from "../../src/app/api/models-dev/route.js";
import { getCustomModels } from "../../src/lib/db/repos/aliasRepo.js";
import { getUserPricing, updatePricing } from "../../src/lib/db/repos/pricingRepo.js";
import { getImportedModelMetadata } from "../../src/lib/db/repos/modelCapabilityOverridesRepo.js";
const catalog = { openai: { name: "Synthetic OpenAI", models: {
  "fixture-a": { id: "fixture-a", name: "Fixture A", family: "fixture", release_date: "2020-01-01", tool_call: false,
    modalities: { input: ["text", "image", "pdf"], output: ["text"] }, limit: { context: 64000, output: 2048 }, cost: { input: 0, output: 3.25 } },
  "fixture-b": { id: "fixture-b", tool_call: true, limit: { context: 32000, output: 1024 }, cost: { input: 7 } },
} }, anthropic: { models: { "fixture-c": { tool_call: false, cost: { input: 2 } } } } };
let db;
let folder;
const originalDataDir = process.env.DATA_DIR;
function request(route, body, authorized = true, method = "POST") {
  const headers = { host: "router.test" };
  if (authorized) headers["x-9r-cli-token"] = "test-cli";
  return new NextRequest(`http://router.test/api/${route}`, { method, headers,
    ...(body === undefined ? null : { body: JSON.stringify(body) }) });
}
async function reopen() {
  await db.close();
  Object.assign(global._dbAdapter, { instance: null, initPromise: null, file: null, cacheKey: null });
  db = await getAdapter();
}
beforeAll(async () => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), "dd4960-"));
  process.env.DATA_DIR = folder;
  db = await getAdapter();
});
beforeEach(async () => {
  transport.fetch.mockReset();
  transport.fetch.mockImplementation(async () => new Response(JSON.stringify(catalog), { headers: { "content-type": "application/json" } }));
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("Mocked network unavailable")));
  expect((await refresh(request("models-dev/refresh"))).status).toBe(200);
});
afterAll(async () => {
  await db?.close();
  Object.assign(global._dbAdapter, { instance: null, initPromise: null, file: null, cacheKey: null });
  vi.unstubAllGlobals();
  if (originalDataDir === undefined) delete process.env.DATA_DIR;
  else process.env.DATA_DIR = originalDataDir;
  fs.rmSync(folder, { recursive: true, force: true });
});

import { proxy as dashboardGuard } from "../../src/dashboardGuard.js";
describe("selected models.dev handlers", () => {
  it("requires canonical management authorization before reading or writing", async () => {
    expect((await dashboardGuard(request("models-dev", undefined, false, "GET"))).status).toBe(401);
    expect((await dashboardGuard(request("models-dev", undefined, true, "GET"))).headers.get("x-middleware-next")).toBe("1");
    expect((await listApi(request("models-dev", undefined, false, "GET"))).status).toBe(401);
    expect((await importApi(request("models-dev/import", { provider: "openai", ids: ["fixture-a"] }, false))).status).toBe(401);
    expect((await bulk(request("models/custom/bulk", { providerAlias: "openai", ids: ["fixture-a"] }, false))).status).toBe(401);
  });
  it("maps aliases and validates selected targets without accepting client transport", async () => {
    const response = await listApi(request("models-dev?provider=openai", undefined, true, "GET"));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ modelsDevId: "openai", models: { "fixture-a": { pricing: { input: 0, output: 3.25 }, caps: { tools: false, contextWindow: 64000, maxOutput: 2048, vision: true, pdf: true } } } });
    expect((await getProviderModels("claude")).modelsDevId).toBe("anthropic");
    for (const body of [
      { provider: "unknown", ids: ["fixture-a"] }, { provider: "openai", ids: ["missing"] },
      { provider: "openai", ids: ["fixture-a"], targets: ["caps", "bad"] },
      { provider: "openai", ids: [] }, { provider: "openai", ids: ["fixture-a"], url: "http://invalid" },
      { provider: "openai" }, { provider: "openai", ids: ["fixture-a", null] },
      { provider: "openai", ids: ["fixture-a"], targets: [] },
    ]) expect((await importApi(request("models-dev/import", body))).status).toBe(400);
    expect(await getImportedModelMetadata()).toEqual({});
  });
  it("rejects redirects, malformed catalogs, oversized bodies and transport errors without replacing cache", async () => {
    const previous = (await getCatalog()).fetchedAt;
    for (const reply of [new Response(null, { status: 302, headers: { location: "https://evil.test" } }),
      new Response("bad json"), new Response("[]"),
      new Response(JSON.stringify({ openai: { models: { bad: { tool_call: "false" } } } })),
      new Response(JSON.stringify({ openai: { models: { bad: { cost: { input: -1 } } } } })), new Response(JSON.stringify({ openai: { models: { bad: [] } } })),
      new Response("small", { headers: { "content-length": "16777217" } }), new Response("x".repeat(16777217))]) {
      transport.fetch.mockResolvedValueOnce(reply);
      expect((await refresh(request("models-dev/refresh"))).status).toBe(502);
      expect((await getCatalog()).fetchedAt).toBe(previous);
    }
    transport.fetch.mockRejectedValueOnce(new Error("proxy unavailable"));
    expect((await refresh(request("models-dev/refresh"))).status).toBe(502);
    const [, options, proxy] = transport.fetch.mock.calls.at(-1);
    expect(options.redirect).toBe("manual");
    expect(proxy.disableEnvProxy).toBe(true);
    expect(transport.fetch.mock.calls.every(([url]) => url === "https://models.dev/api.json")).toBe(true);
  });
  it("fails closed with the current server proxy and never accepts client proxy settings", async () => {
    const { updateSettings } = await import("../../src/lib/db/repos/settingsRepo.js");
    await updateSettings({ outboundProxyEnabled: true, outboundProxyUrl: "http://proxy.test:8080" });
    transport.fetch.mockRejectedValueOnce(new Error("Proxy required but failed"));
    const calls = transport.fetch.mock.calls.length;
    expect((await refresh(request("models-dev/refresh"))).status).toBe(502);
    expect(transport.fetch.mock.calls.length).toBe(calls + 1);
    expect(transport.fetch.mock.calls.at(-1)[2]).toMatchObject({ strictProxy: true, connectionProxyEnabled: true, connectionProxyUrl: "http://proxy.test:8080", connectionNoProxy: "" });
    await updateSettings({ outboundProxyEnabled: false });
  });
  it("selects custom compatibility sources only from existing server nodes", async () => {
    db.run("INSERT INTO providerNodes(id,type,name,data,createdAt,updatedAt) VALUES(?,?,?,?,datetime('now'),datetime('now'))", ["openai-compatible-fixture", "openai-compatible", "Fixture", JSON.stringify({ prefix: "fixture-node" })]);
    expect((await getProviderModels("fixture-node")).target).toMatchObject({ id: "openai-compatible-fixture", source: "openai" });
    await expect(getProviderModels("openai-compatible-missing")).rejects.toMatchObject({ status: 400 });
  });
});

it("rejects malformed/oversized requests before mutation and preserves zero versus unknown prices", async () => {
  const malformed = new NextRequest("http://router.test/api/models-dev/import", { method: "POST", headers: { host: "router.test", "x-9r-cli-token": "test-cli" }, body: "{" });
  expect((await importApi(malformed)).status).toBe(400);
  expect((await importApi(request("models-dev/import", { provider: "openai", ids: ["x".repeat(300001)] }))).status).toBe(413);
  expect((await refresh(request("models-dev/refresh", { url: "https://evil.test" }))).status).toBe(400);
  expect((await getProviderModels(["openai"])).models["fixture-b"].pricing).toEqual({ input: 7 });
  expect((await getProviderModels("openai")).models["fixture-a"].pricing).toEqual({ input: 0, output: 3.25 });
});
