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
  it("accepts the source-shaped input but drops it on create, read and update", async () => {
    const node = await create("boundary");
    expect(node.id).toBe("openai-compatible-chat-test5731boundary");
    expect(node.customHeaders).toBeUndefined();
    expect((await db.getProviderNodeById(node.id)).customHeaders).toBeUndefined();
    const list = await (await routes.GET()).json();
    expect(list.nodes.find((item) => item.id === node.id).customHeaders).toBeUndefined();
    const result = await update(node);
    expect(result.customHeaders).toBeUndefined();
    expect((await db.getProviderNodeById(node.id)).customHeaders).toBeUndefined();
    const afterUpdate = await (await routes.GET()).json();
    expect(afterUpdate.nodes.find((item) => item.id === node.id).customHeaders).toBeUndefined();
  });

  it.fails("retains the submitted custom headers on a created node", async () => {
    const node = await create("desired");
    expect((await db.getProviderNodeById(node.id)).customHeaders).toEqual(initial);
  });

  it("sends the selected stored connection's credential without the discarded node headers or another account", async () => {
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
