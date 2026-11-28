import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

const six = {
  overrideEnabled: true,
  enabled: true,
  rtkEnabled: false,
  headroomEnabled: true,
  cavemanEnabled: false,
  ponytailEnabled: true,
};
const other = {
  overrideEnabled: true,
  enabled: true,
  rtkEnabled: true,
  headroomEnabled: false,
  cavemanEnabled: true,
  ponytailEnabled: false,
};
const createdPolicy = {
  allowedModels: [],
  maxTokens: null,
  maxCostUsd: null,
  tokenSaver: six,
};

const originalDataDir = process.env.DATA_DIR;
const originalAdapter = global._dbAdapter;
let tempDir;
let cleanup = async () => {};

function request(url, method, body) {
  return new Request(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function setup(authorized = true) {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "durindoor-5203-api-"));
  process.env.DATA_DIR = tempDir;
  delete global._dbAdapter;
  vi.resetModules();
  vi.doMock("next/server", () => ({
    NextResponse: {
      json: (body, init = {}) => new Response(JSON.stringify(body), {
        status: init.status || 200,
        headers: { "Content-Type": "application/json" },
      }),
    },
  }));
  vi.doMock("@/dashboardGuard", () => ({
    canManageAccessConfig: async () => authorized,
    isOperatorRequest: async () => authorized,
  }));
  const keys = await import("../../src/app/api/keys/route.js");
  const item = await import("../../src/app/api/keys/[id]/route.js");
  const db = await import("../../src/lib/localDb.js");
  const { getAdapter } = await import("../../src/lib/db/driver.js");
  return { keys, item, db, adapter: await getAdapter() };
}

afterEach(async () => {
  await cleanup();
  cleanup = async () => {};
  const adapter = global._dbAdapter?.instance;
  if (adapter && adapter !== originalAdapter?.instance && adapter.close) {
    try { await adapter.close(); } catch { /* the temp file is removed next */ }
  }
  if (originalAdapter === undefined) delete global._dbAdapter;
  else global._dbAdapter = originalAdapter;
  if (originalDataDir === undefined) delete process.env.DATA_DIR;
  else process.env.DATA_DIR = originalDataDir;
  if (tempDir) fs.rmSync(tempDir, { recursive: true, force: true });
  tempDir = undefined;
  vi.resetModules();
});

describe("per-key token saver API", () => {
  it("creates, updates, reopens and isolates two keys without rewriting secrets", async () => {
    const ctx = await setup();
    const created = await ctx.keys.POST(request("https://d.local/api/keys", "POST", { name: "One", tokenSaver: six }));
    expect(created.status).toBe(201);
    const first = await created.json();
    expect(first.tokenSaver).toEqual(six);
    expect(first.policy).toEqual(createdPolicy);
    expect(first.key).toMatch(/^sk-/);
    const secret = first.key;

    const secondResponse = await ctx.keys.POST(request("https://d.local/api/keys", "POST", {
      name: "Two",
      policy: { maxTokens: 9, tokenSaver: other },
      tokenSaver: other,
    }));
    expect(secondResponse.status).toBe(201);
    const second = await secondResponse.json();
    expect(second.tokenSaver).toEqual(other);
    expect(second.policy.tokenSaver).toEqual(other);
    expect(second.policy.maxTokens).toBe(9);
    expect(second.key).not.toBe(secret);

    const listed = await (await ctx.keys.GET()).json();
    const listedOne = listed.keys.find((key) => key.id === first.id);
    const listedTwo = listed.keys.find((key) => key.id === second.id);
    expect(listedOne.tokenSaver).toEqual(six);
    expect(listedOne.policy.tokenSaver).toEqual(six);
    expect(listedOne.maskedKey).toBe("sk-••••••••");
    expect(JSON.stringify(listedOne)).not.toContain(secret);
    expect(listedTwo.tokenSaver).toEqual(other);

    const params = { params: Promise.resolve({ id: first.id }) };
    const kept = await ctx.item.PUT(request(`https://d.local/api/keys/${first.id}`, "PUT", { name: "Renamed" }), params);
    expect(kept.status).toBe(200);
    const keptBody = await kept.json();
    expect(keptBody.key.name).toBe("Renamed");
    expect(keptBody.key.tokenSaver).toEqual(six);
    expect(keptBody.key.policy.tokenSaver).toEqual(six);
    expect(JSON.stringify(keptBody)).not.toContain(secret);

    const patched = await ctx.item.PUT(request(`https://d.local/api/keys/${first.id}`, "PUT", { maxTokens: 12 }), params);
    expect(patched.status).toBe(200);
    expect((await patched.json()).key.policy).toEqual({ ...createdPolicy, maxTokens: 12 });

    const replaced = await ctx.item.PUT(request(`https://d.local/api/keys/${first.id}`, "PUT", {
      policy: { maxTokens: 3, futureFlag: "keep" },
      tokenSaver: six,
    }), params);
    expect(replaced.status).toBe(200);
    const replacedBody = await replaced.json();
    expect(replacedBody.key.policy).toEqual({ maxTokens: 3, futureFlag: "keep", tokenSaver: six });
    expect(replacedBody.key.tokenSaver).toEqual(six);

    const cleared = await ctx.item.PUT(request(`https://d.local/api/keys/${first.id}`, "PUT", { tokenSaver: null }), params);
    expect(cleared.status).toBe(200);
    const clearedBody = await cleared.json();
    expect(clearedBody.key.tokenSaver).toBeNull();
    expect(clearedBody.key.policy).toEqual({ maxTokens: 3, futureFlag: "keep" });
    expect((await ctx.db.getApiKeyById(second.id)).policy.tokenSaver).toEqual(other);
    expect((await ctx.db.getApiKeyById(first.id)).key).toBe(secret);

    const row = ctx.adapter.get("SELECT key, policy FROM apiKeys WHERE id = ?", [first.id]);
    expect(row.key).toBe(secret);
    expect(JSON.parse(row.policy).tokenSaver).toBeUndefined();
    expect(ctx.adapter.all("PRAGMA table_info(apiKeys)").some((column) => column.name === "tokenSaver")).toBe(false);

    if (ctx.adapter.close) await ctx.adapter.close();
    delete global._dbAdapter;
    vi.resetModules();
    vi.doMock("next/server", () => ({
      NextResponse: { json: (body, init = {}) => new Response(JSON.stringify(body), { status: init.status || 200 }) },
    }));
    vi.doMock("@/dashboardGuard", () => ({ canManageAccessConfig: async () => true, isOperatorRequest: async () => true }));
    const reopenedDb = await import("../../src/lib/localDb.js");
    const item = await import("../../src/app/api/keys/[id]/route.js");
    const reopened = await reopenedDb.getApiKeyById(first.id);
    expect(reopened.key).toBe(secret);
    expect(reopened.policy).toEqual({ maxTokens: 3, futureFlag: "keep" });
    const detail = await item.GET(request(`https://d.local/api/keys/${first.id}`, "GET"), params);
    expect(detail.status).toBe(200);
    const detailBody = await detail.json();
    expect(detailBody.key.tokenSaver).toBeNull();
    expect(detailBody.key.policy.futureFlag).toBe("keep");
    expect(JSON.stringify(detailBody)).not.toContain(secret);
    expect((await reopenedDb.getApiKeyById(second.id)).key).toBe(second.key);
    expect((await reopenedDb.getApiKeyById(second.id)).policy.tokenSaver).toEqual(other);
  });

  it("rejects invalid, unknown and conflicting savers without changing the stored key", async () => {
    const ctx = await setup();
    const badCreate = await ctx.keys.POST(request("https://d.local/api/keys", "POST", { name: "Bad", tokenSaver: { ...six, enabled: 1 } }));
    expect(badCreate.status).toBe(400);
    expect((await badCreate.json()).error).toBe("tokenSaver.enabled must be a boolean");
    expect(await ctx.db.getApiKeys()).toEqual([]);
    const created = await (await ctx.keys.POST(request("https://d.local/api/keys", "POST", { name: "One", tokenSaver: six }))).json();
    const params = { params: Promise.resolve({ id: created.id }) };
    const before = await ctx.db.getApiKeyById(created.id);
    const cases = [
      [{ tokenSaver: {} }, "tokenSaver.overrideEnabled must be a boolean"],
      [{ tokenSaver: { ...six, enabled: "true" } }, "tokenSaver.enabled must be a boolean"],
      [{ tokenSaver: { ...six, pxpipeEnabled: true } }, "tokenSaver contains unsupported fields"],
      [{ tokenSaver: [] }, "tokenSaver must be null or a policy object"],
      [{ policy: { tokenSaver: { ...six, customPromptEnabled: true } } }, "tokenSaver contains unsupported fields"],
      [{ policy: { tokenSaver: six }, tokenSaver: { ...six, enabled: false } }, "tokenSaver conflicts with policy.tokenSaver"],
      [{ policy: null, tokenSaver: six }, "tokenSaver conflicts with policy null"],
    ];
    for (const [body, message] of cases) {
      const response = await ctx.item.PUT(request(`https://d.local/api/keys/${created.id}`, "PUT", body), params);
      expect(response.status).toBe(400);
      expect((await response.json()).error).toBe(message);
      const current = await ctx.db.getApiKeyById(created.id);
      expect(current.policy).toEqual(before.policy);
      expect(current.key).toBe(created.key);
      expect(current.name).toBe("One");
    }
    const missing = await ctx.item.PUT(request("https://d.local/api/keys/missing", "PUT", { tokenSaver: null }), { params: Promise.resolve({ id: "missing" }) });
    expect(missing.status).toBe(404);
    expect(await ctx.db.getApiKeys()).toHaveLength(1);
  });

  it("refuses create and update without an operator, and does not store a saver", async () => {
    const ctx = await setup(false);
    const created = await ctx.keys.POST(request("https://d.local/api/keys", "POST", { name: "Denied", tokenSaver: six }));
    expect(created.status).toBe(403);
    expect(await ctx.db.getApiKeys()).toEqual([]);
    const planted = await ctx.db.createApiKey("planted", "machine-5203", [], null, null, { policy: { tokenSaver: six } });
    const updated = await ctx.item.PUT(
      request(`https://d.local/api/keys/${planted.id}`, "PUT", { tokenSaver: null, name: "hacked" }),
      { params: Promise.resolve({ id: planted.id }) }
    );
    expect(updated.status).toBe(403);
    const still = await ctx.db.getApiKeyById(planted.id);
    expect(still.name).toBe("planted");
    expect(still.key).toBe(planted.key);
    expect(still.policy.tokenSaver).toEqual(six);
  });
});
