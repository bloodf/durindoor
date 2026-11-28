import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { disposeLoadedRequestDetailsRepo } from "../utils/requestDetailsCleanup.js";

const control = vi.hoisted(() => ({ authorized: true, afterRead: null }));
vi.mock("@/dashboardGuard", () => ({ canManageAccessConfig: vi.fn(async () => control.authorized) }));
vi.mock("@/lib/localDb", async () => {
  const actual = await vi.importActual("@/lib/localDb");
  return { ...actual, getProviderNodeById: async (id) => {
    const node = await actual.getProviderNodeById(id);
    if (control.afterRead) {
      const run = control.afterRead;
      control.afterRead = null;
      await run(id);
    }
    return node;
  } };
});
let dir, database, adapter, routes, item;
const previousDataDir = process.env.DATA_DIR;
const list = [{ name: "X-Neutral", value: "private-route-secret" }, { name: "X-Delete", value: "" }];
const masked = [{ name: "X-Neutral", value: "••••••••" }, { name: "X-Delete", value: "" }];
const fields = (suffix, extras = {}) => ({
  type: "openai-compatible", apiType: "chat", name: `Node ${suffix}`, prefix: `route5731${suffix}`,
  providerIdSuffix: suffix, baseUrl: "https://example.com/v1", ...extras,
});
const request = (body) => new Request("https://local.invalid/api/provider-nodes", {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
});
const params = (id) => ({ params: Promise.resolve({ id }) });
async function create(suffix, extras = { customHeaders: list }) {
  const response = await routes.POST(request(fields(suffix, extras)));
  expect(response.status).toBe(201);
  return (await response.json()).node;
}
beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "private-5731-routes-"));
  process.env.DATA_DIR = dir;
  delete global._dbAdapter;
  database = await import("@/lib/db/index.js");
  adapter = await (await import("@/lib/db/driver.js")).getAdapter();
  routes = await import("@/app/api/provider-nodes/route.js");
  item = await import("@/app/api/provider-nodes/[id]/route.js");
});
afterAll(async () => {
  await disposeLoadedRequestDetailsRepo();
  await adapter?.close();
  delete global._dbAdapter;
  if (previousDataDir === undefined) delete process.env.DATA_DIR;
  else process.env.DATA_DIR = previousDataDir;
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("private masked node CRUD", () => {
  it("masks POST, GET and PUT, preserves deletion values and leaves internal reads usable", async () => {
    const node = await create("masked");
    expect(node.id).toBe("openai-compatible-chat-masked");
    expect(node.customHeaders).toEqual(masked);
    expect((await database.getProviderNodeById(node.id)).customHeaders).toEqual(list);
    const response = await routes.GET();
    const body = await response.json();
    expect(body.nodes.find((n) => n.id === node.id).customHeaders).toEqual(masked);
    expect(JSON.stringify(body)).not.toContain("private-route-secret");
    const update = await item.PUT(request(fields("masked", { customHeaders: masked })), params(node.id));
    expect(update.status).toBe(200);
    expect((await update.json()).node.customHeaders).toEqual(masked);
    const stored = adapter.get("SELECT data FROM providerNodes WHERE id = ?", [node.id]).data;
    expect(stored).not.toContain("private-route-secret");
    expect(JSON.parse(stored).customHeaders[1].value).toMatchObject({ v: 2 });
    const deleted = await item.DELETE(request({}), params(node.id));
    expect(deleted.status).toBe(200);
    expect(await deleted.json()).toEqual({ success: true });
    expect(await database.getProviderNodeById(node.id)).toBeNull();
  });

  it("resolves a mask against a concurrent repository edit after the route's stale read", async () => {
    const node = await create("concurrent");
    control.afterRead = (id) => database.updateProviderNode(id, { customHeaders: [{ name: "X-Neutral", value: "newest-secret" }] });
    const response = await item.PUT(request(fields("concurrent", { customHeaders: [{ name: " x-NEUTRAL ", value: "••••••••" }] })), params(node.id));
    expect(response.status).toBe(200);
    expect((await response.json()).node.customHeaders).toEqual([{ name: "x-NEUTRAL", value: "••••••••" }]);
    expect((await database.getProviderNodeById(node.id)).customHeaders).toEqual([{ name: "x-NEUTRAL", value: "newest-secret" }]);
  });

  it("preserves omissions, clears [], and refuses create/rename masks and invalid values without echo or mutation", async () => {
    const node = await create("edits");
    const omitted = await item.PUT(request(fields("edits")), params(node.id));
    expect(omitted.status).toBe(200);
    expect((await database.getProviderNodeById(node.id)).customHeaders).toEqual(list);
    for (const customHeaders of [[{ name: "X-Renamed", value: "••••••••" }], [{ name: " ", value: "••••••••" }], [{ name: "Host", value: "sensitive-invalid" }], [{ name: "X-Neutral", value: "sensitive-invalid\r" }], [{ name: "X-A", value: "one" }, { name: "x-a", value: "two" }]]) {
      const response = await item.PUT(request(fields("edits", { customHeaders })), params(node.id));
      expect(response.status).toBe(400);
      const text = await response.text();
      expect(text).not.toContain("sensitive-invalid");
      expect(text).not.toContain("private-route-secret");
      expect((await database.getProviderNodeById(node.id)).customHeaders).toEqual(list);
    }
    const sentinel = await routes.POST(request(fields("newmask", { customHeaders: masked })));
    expect(sentinel.status).toBe(400);
    expect(await database.getProviderNodeById("openai-compatible-chat-newmask")).toBeNull();
    const cleared = await item.PUT(request(fields("edits", { customHeaders: [] })), params(node.id));
    expect(cleared.status).toBe(200);
    expect((await cleared.json()).node.customHeaders).toEqual([]);
  });

  it("retains the write authorization guard, insert-only ID and unsupported-node boundaries", async () => {
    const node = await create("guard");
    control.authorized = false;
    try {
      expect((await routes.POST(request(fields("unauthorized", { customHeaders: list })))).status).toBe(403);
      expect((await item.PUT(request(fields("guard", { customHeaders: [] })), params(node.id))).status).toBe(403);
      expect((await item.DELETE(request({}), params(node.id))).status).toBe(403);
      expect((await database.getProviderNodeById(node.id)).customHeaders).toEqual(list);
      expect(await database.getProviderNodeById("openai-compatible-chat-unauthorized")).toBeNull();
    } finally { control.authorized = true; }
    expect((await routes.POST(request(fields("guard", { customHeaders: [] })))).status).toBe(409);
    const unsupported = await routes.POST(request(fields("embedding", { type: "custom-embedding", customHeaders: list })));
    expect(unsupported.status).toBe(400);
    const missing = await item.DELETE(request({}), params("openai-compatible-missing"));
    expect(missing.status).toBe(404);
    expect((await database.getProviderNodeById(node.id)).customHeaders).toEqual(list);
  });

  it("retains headers on Anthropic-compatible nodes without expanding templates", async () => {
    const node = await create("anthropic", { type: "anthropic-compatible", customHeaders: [{ name: "X-Key", value: "{{API_KEY}}" }] });
    expect(node.id).toBe("anthropic-compatible-anthropic");
    expect(node.customHeaders).toEqual([{ name: "X-Key", value: "••••••••" }]);
    expect((await database.getProviderNodeById(node.id)).customHeaders).toEqual([{ name: "X-Key", value: "{{API_KEY}}" }]);
  });
});
