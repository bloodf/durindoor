import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@/dashboardGuard", () => ({ canManageAccessConfig: vi.fn(async () => true) }));

let db, routes, nodeRoute, projectProviderCredentials, DefaultExecutor;

beforeAll(async () => {
  db = await import("@/lib/db/index.js");
  await db.initDb();
  routes = await import("@/app/api/provider-nodes/route.js");
  nodeRoute = await import("@/app/api/provider-nodes/[id]/route.js");
  ({ projectProviderCredentials } = await import("@/sse/services/auth.js"));
  ({ DefaultExecutor } = await import("../../open-sse/executors/default.js"));
});

const fields = (suffix, customHeaders) => ({
  type: "openai-compatible", apiType: "chat", name: `Node ${suffix}`,
  prefix: `test5731${suffix}`, providerIdSuffix: `test5731${suffix}`,
  baseUrl: "https://example.com/v1", customHeaders,
});
const request = (body) => new Request("http://localhost/api/provider-nodes", {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
});
const initial = [{ name: "X-Custom", value: "synthetic-one" }, { name: "X-Key", value: "{{API_KEY}}" }, { name: "Authorization", value: "Bearer override" }];
const updated = [{ name: "X-Custom", value: "synthetic-updated" }];

async function create(suffix, headers = initial) {
  const response = await routes.POST(request(fields(suffix, headers)));
  expect(response.status).toBe(201);
  return (await response.json()).node;
}

async function update(node, headers = updated) {
  const response = await nodeRoute.PUT(request(fields("updated", headers)), { params: Promise.resolve({ id: node.id }) });
  expect(response.status).toBe(200);
  return (await response.json()).node;
}

describe("#5731 compatible node custom-header boundary", () => {
  it("keeps omitted custom headers absent on create, read and update", async () => {
    const created = await routes.POST(request(fields("omitted", undefined)));
    expect(created.status).toBe(201);
    const node = (await created.json()).node;
    expect(node.customHeaders).toBeUndefined();
    expect((await db.getProviderNodeById(node.id)).customHeaders).toBeUndefined();
    const list = await (await routes.GET()).json();
    expect(list.nodes.find((item) => item.id === node.id).customHeaders).toBeUndefined();
    const response = await nodeRoute.PUT(request(fields("omitted-updated", undefined)), { params: Promise.resolve({ id: node.id }) });
    expect(response.status).toBe(200);
    const result = (await response.json()).node;
    expect(result.customHeaders).toBeUndefined();
    expect((await db.getProviderNodeById(node.id)).customHeaders).toBeUndefined();
    const afterUpdate = await (await routes.GET()).json();
    expect(afterUpdate.nodes.find((item) => item.id === node.id).customHeaders).toBeUndefined();
  });

  it("retains encrypted headers internally and masks create, list and update responses", async () => {
    const node = await create("boundary");
    expect(node.id).toBe("openai-compatible-chat-test5731boundary");
    expect(node.customHeaders).toEqual([{ name: "X-Custom", value: "••••••••" }, { name: "X-Key", value: "••••••••" }, { name: "Authorization", value: "••••••••" }]);
    expect((await db.getProviderNodeById(node.id)).customHeaders).toEqual(initial);
    const { getAdapter } = await import("@/lib/db/driver.js");
    const adapter = await getAdapter();
    const raw = adapter.get("SELECT data FROM providerNodes WHERE id = ?", [node.id]).data;
    expect(raw).not.toContain("synthetic-one");
    expect(raw).not.toContain("{{API_KEY}}");
    expect(raw).not.toContain("Bearer override");
    expect(JSON.parse(raw).customHeaders.map((entry) => entry.value.v)).toEqual([2, 2, 2]);
    const list = await (await routes.GET()).json();
    expect(list.nodes.find((item) => item.id === node.id).customHeaders).toEqual(node.customHeaders);
    expect(list.nodes.find((item) => item.id === node.id).customHeaders).toEqual([
      { name: "X-Custom", value: "••••••••" },
      { name: "X-Key", value: "••••••••" },
      { name: "Authorization", value: "••••••••" },
    ]);
    const result = await update(node);
    expect(result.customHeaders).toEqual([{ name: "X-Custom", value: "••••••••" }]);
    expect((await db.getProviderNodeById(node.id)).customHeaders).toEqual(updated);
    const afterUpdate = await (await routes.GET()).json();
    expect(afterUpdate.nodes.find((item) => item.id === node.id).customHeaders).toEqual([{ name: "X-Custom", value: "••••••••" }]);
    const persistedUpdate = adapter.get("SELECT data FROM providerNodes WHERE id = ?", [node.id]).data;
    expect(persistedUpdate).not.toContain("synthetic-updated");
    expect(persistedUpdate).not.toContain("synthetic-one");
    expect(JSON.parse(persistedUpdate).customHeaders).toEqual([
      { name: "X-Custom", value: { v: 2, iv: expect.any(String), ct: expect.any(String) } },
    ]);
  });

  it("retains the submitted custom headers on a created node", async () => {
    const node = await create("desired");
    expect((await db.getProviderNodeById(node.id)).customHeaders).toEqual(initial);
  });

  it("sends the selected stored connection's credential while private stored node headers remain unwired", async () => {
    const node = await create("send");
    const otherNode = await create("other", [{ name: "X-Other", value: "other-canary" }]);
    const selected = await db.createProviderConnection({ provider: node.id, authType: "apikey", name: "selected", apiKey: "selected-synthetic-key", providerSpecificData: { baseUrl: node.baseUrl, apiType: node.apiType } });
    const other = await db.createProviderConnection({ provider: node.id, authType: "apikey", name: "other", apiKey: "other-synthetic-key", providerSpecificData: { baseUrl: node.baseUrl, apiType: node.apiType } });
    const connection = await db.getProviderConnectionById(selected.id);
    const credentials = await projectProviderCredentials(connection);
    expect(credentials.connectionId).toBe(selected.id);
    expect(credentials.connectionId).not.toBe(other.id);
    const fetch = vi.fn(async () => new Response(JSON.stringify({ id: "synthetic", choices: [] }), { status: 200, headers: { "content-type": "application/json" } }));
    const result = await new DefaultExecutor(node.id).execute({ model: "synthetic-model", body: { messages: [{ role: "user", content: "hello" }] }, stream: false, credentials, directFetch: fetch });
    expect(result.response.status).toBe(200);
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, options] = fetch.mock.calls[0];
    expect(String(url)).toBe("https://example.com/v1/chat/completions");
    const headers = new Headers(options.headers);
    expect(headers.get("authorization")).toBe("Bearer selected-synthetic-key");
    expect(headers.get("x-custom")).toBeNull();
    expect(headers.get("x-key")).toBeNull();
    expect(headers.get("x-other")).toBeNull();
    expect(JSON.stringify(options)).not.toContain("other-synthetic-key");
  });
});
