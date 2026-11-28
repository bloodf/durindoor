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

import { GET as dashboardModels } from "../../src/app/api/models/route.js";
import { buildModelsList } from "../../src/shared/models/modelListCore.js";
import { updateCustomModel } from "../../src/lib/db/repos/aliasRepo.js";
import { getResolvedMaxOutputTokens } from "../../src/lib/modelCapabilities.js";
import { setModelCapabilityOverride } from "../../src/lib/db/repos/modelCapabilityOverridesRepo.js";
import { loadCustomCapabilities } from "../../src/sse/services/model.js";
describe("canonical readers after SQLite reopen", () => {
  it("metadata alone grants no membership; explicit selection enriches both existing readers", async () => {
    const source = structuredClone(catalog);
    source.openai.models["gpt-4o"] = { ...source.openai.models["fixture-a"], id: "gpt-4o" };
    transport.fetch.mockResolvedValueOnce(new Response(JSON.stringify(source)));
    expect((await refresh(request("models-dev/refresh"))).status).toBe(200);
    await importModels({ provider: "openai", ids: ["fixture-a", "fixture-b", "gpt-4o"] });
    const before = (await (await dashboardModels()).json()).models;
    expect(before.some((model) => model.model === "fixture-a")).toBe(false);
    const originalPublicModels = await buildModelsList(["llm"]);
    expect(originalPublicModels.some((model) => model.id.endsWith("/fixture-a"))).toBe(false);
    expect((await bulk(request("models/custom/bulk", { providerAlias: "openai", ids: ["fixture-a", "gpt-4o"] }))).status).toBe(200);
    for (const id of ["fixture-a", "gpt-4o"]) await updateCustomModel({ providerAlias: "openai", id, capabilities: { tools: true, maxOutput: 4096 } });
    await reopen();
    const dashboardRows = (await (await dashboardModels()).json()).models;
    expect(dashboardRows.some((model) => model.model === "fixture-a")).toBe(false);
    const dashboard = dashboardRows.find((model) => model.fullModel === "openai/gpt-4o");
    expect(dashboard).toMatchObject({ caps: { contextWindow: 64000, maxOutput: 4096, tools: true, vision: true },
      capsSource: { contextWindow: "custom:openai/gpt-4o", maxOutput: "custom:openai/gpt-4o" } });
    expect(dashboardRows.filter((model) => model.fullModel !== "openai/gpt-4o")).toEqual(before.filter((model) => model.fullModel !== "openai/gpt-4o"));
    const models = await buildModelsList(["llm"]);
    const publicModel = models.find((model) => model.id.endsWith("/fixture-a"));
    expect(publicModel).toMatchObject({ context_length: 64000, max_completion_tokens: 4096, capabilities: { tools: true, vision: true, pdf: true } });
    expect(models.some((model) => model.id.endsWith("/fixture-b"))).toBe(false);
    expect(models.map((model) => model.id).sort()).toEqual([
      ...originalPublicModels.map((model) => model.id), "openai/fixture-a", "openai/gpt-4o",
    ].sort());
    expect(await loadCustomCapabilities("openai", "fixture-a", "openai")).toMatchObject({ tools: true, maxOutput: 4096, contextWindow: 64000 });
    await setModelCapabilityOverride("openai", "fixture-a", "max_token", 512);
    await importModels({ provider: "openai", ids: ["fixture-a"] });
    await reopen();
    expect(await getResolvedMaxOutputTokens("openai", "fixture-a")).toBe(512);
  });
});
