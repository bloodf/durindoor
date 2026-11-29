import { beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("@/shared/constants/models", () => ({ PROVIDER_MODELS: { opencode: [{ id: "step-provenance-test", kind: "llm" }] } }));
vi.mock("@/lib/modelAutoSync/sharedMetadata.js", () => ({ getSharedModelMetadata: async () => null }));
vi.mock("@/lib/disabledModelsDb", () => ({ getDisabledModels: async () => ({}) }));
import { addCustomModel, updateCustomModel, getCustomModels, saveSyncedModelCatalog, updateSettings } from "@/lib/localDb";
import { GET } from "../../src/app/api/models/route.js";
const id = "step-provenance-test";
async function read() {
  const response = await GET();
  expect(response.status).toBe(200);
  return (await response.json()).models.find((row) => row.model === id);
}
describe("5124 real models route with persisted custom limits", () => {
  beforeAll(async () => {
    await addCustomModel({ providerAlias: "opencode", id, capabilities: { maxOutput: 4321 } });
  });
  it("reads persisted output after the actual custom override", async () => {
    expect((await getCustomModels()).find((row) => row.id === id).capabilities.maxOutput).toBe(4321);
    const row = await read();
    expect(row.caps).toMatchObject({ contextWindow: 128000, maxOutput: 4321 });
    expect(row.capsSource).toEqual({ contextWindow: "pattern:*step-*", maxOutput: `custom:opencode/${id}` });
    expect(row).toMatchObject({ model: id, kind: "llm", alias: id });
  });
  it("reads updated custom context without marking inherited output custom", async () => {
    await updateCustomModel({ providerAlias: "opencode", id, capabilities: { contextWindow: 65432, maxOutput: null } });
    const row = await read();
    expect(row.caps.contextWindow).toBe(65432);
    expect(row.capsSource).toEqual({ contextWindow: `custom:opencode/${id}`, maxOutput: "default" });
  });
  it("attributes persisted synced output after custom context and keeps per-limit precedence", async () => {
    await updateSettings({ modelAutoSyncProviders: { opencode: true } });
    await saveSyncedModelCatalog("opencode", { syncedAt: "2026-11-28T00:00:00Z", models: [{ id, kind: "llm", capabilities: { contextWindow: 99999, maxOutput: 9876 } }] });
    const row = await read();
    expect(row.caps).toMatchObject({ contextWindow: 65432, maxOutput: 9876 });
    expect(row.capsSource).toEqual({ contextWindow: `custom:opencode/${id}`, maxOutput: `catalog:opencode/${id}` });
  });
});
