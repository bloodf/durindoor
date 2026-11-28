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

describe("private SQLite selected metadata persistence", () => {
  it("imports, reopens, preserves manual rates and metadata, and isolates two models", async () => {
    await updatePricing({ openai: { "fixture-a": { output: 11 }, "fixture-b": { input: 99 } } });
    db.run("UPDATE kv SET value = ? WHERE scope = 'pricing' AND key = 'openai'", [JSON.stringify({ "fixture-a": { output: 11, note: "keep" }, "fixture-b": { input: 99, secret: "untouched" } })]);
    expect((await importApi(request("models-dev/import", { provider: "openai", ids: ["fixture-a"] }))).status).toBe(200);
    expect(await getCustomModels()).toEqual([]);
    await reopen();
    expect((await getUserPricing()).openai).toEqual({ "fixture-a": { input: 0, output: 11, note: "keep", modelsDev: { input: 0 } }, "fixture-b": { input: 99, secret: "untouched" } });
    expect((await getImportedModelMetadata()).openai["fixture-a"]).toMatchObject({ family: "fixture", caps: { tools: false, contextWindow: 64000, maxOutput: 2048 } });
    expect((await getImportedModelMetadata()).openai["fixture-b"]).toBeUndefined();
  });
  it("rolls capability writes back when pricing fails, including after reopen", async () => {
    db.exec("CREATE TRIGGER reject_fixture_price BEFORE UPDATE ON kv WHEN NEW.scope = 'pricing' BEGIN SELECT RAISE(ABORT, 'fixture pricing failure'); END");
    await expect(importModels({ provider: "openai", ids: ["fixture-b"] })).rejects.toThrow("fixture pricing failure");
    db.exec("DROP TRIGGER reject_fixture_price");
    await reopen();
    expect((await getImportedModelMetadata()).openai["fixture-b"]).toBeUndefined();
    expect((await getUserPricing()).openai["fixture-b"]).toEqual({ input: 99, secret: "untouched" });
  });
  it("bulk membership is explicit, atomic, idempotent and separate", async () => {
    const body = { providerAlias: "openai", ids: ["fixture-a", "fixture-b"] };
    db.exec("CREATE TRIGGER reject_fixture_custom BEFORE INSERT ON kv WHEN NEW.scope = 'customModels' AND NEW.value LIKE '%fixture-b%' BEGIN SELECT RAISE(ABORT, 'fixture selection failure'); END");
    expect((await bulk(request("models/custom/bulk", body))).status).toBe(500);
    db.exec("DROP TRIGGER reject_fixture_custom");
    await reopen();
    expect(await getCustomModels()).toEqual([]);
    expect(await (await bulk(request("models/custom/bulk", body))).json()).toEqual({ success: true, added: 2, skipped: 0 });
    expect(await (await bulk(request("models/custom/bulk", body))).json()).toEqual({ success: true, added: 0, skipped: 2 });
    await reopen();
    expect((await getCustomModels()).map((model) => model.id).sort()).toEqual(["fixture-a", "fixture-b"]);
  });
});

it("reimport overwrites imported fields while preserving manual and optional metadata", async () => {
  await importModels({ provider: "openai", ids: ["fixture-a"] });
  const previous = db.get("SELECT overrideValue FROM modelCapabilityOverrides WHERE provider = 'openai' AND modelId = 'fixture-a' AND overrideKey = 'modelsDev'");
  const metadata = { ...JSON.parse(previous.overrideValue), operatorNote: "keep me" };
  db.run("UPDATE modelCapabilityOverrides SET overrideValue = ? WHERE provider = 'openai' AND modelId = 'fixture-a' AND overrideKey = 'modelsDev'", [JSON.stringify(metadata)]);
  const revised = structuredClone(catalog);
  delete revised.openai.models["fixture-a"].family;
  revised.openai.models["fixture-a"].cost = { input: 1.5, output: 6 };
  revised.openai.models["fixture-a"].limit.output = 8192;
  transport.fetch.mockResolvedValueOnce(new Response(JSON.stringify(revised)));
  expect((await refresh(request("models-dev/refresh"))).status).toBe(200);
  await importModels({ provider: "openai", ids: ["fixture-a"] });
  expect((await getUserPricing()).openai["fixture-a"]).toMatchObject({ input: 1.5, output: 11, note: "keep" });
  expect((await getImportedModelMetadata()).openai["fixture-a"]).toMatchObject({ family: "fixture", operatorNote: "keep me", caps: { maxOutput: 8192 } });
  await updatePricing({ openai: { "fixture-a": { input: 1.5 } } });
  await refresh(request("models-dev/refresh"));
  await importModels({ provider: "openai", ids: ["fixture-a"] });
  await reopen();
  expect((await getUserPricing()).openai["fixture-a"]).toMatchObject({ input: 1.5, output: 11, note: "keep" });
  expect((await getUserPricing()).openai["fixture-b"]).toEqual({ input: 99, secret: "untouched" });
});
