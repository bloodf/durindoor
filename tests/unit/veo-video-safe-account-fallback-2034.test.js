// #2034: same-request Veo account fallback on the public video route. Real
// pairing, import, SQLite repository, API-key scope and per-account strict
// proxies; only the operator check and the external network are replaced.
// A refusal proven to come before the billable submit moves an unpinned
// request to the next eligible row; accepted or ambiguous work never does.
import { expect, it } from "vitest";

const origin = "https://veoaifree.com";
const name = `wordpress_logged_in_${"a".repeat(32)}`;
const body = (value) => ({ provider: "veoaifree-web", origin, cookies: [{ name, value, domain: "veoaifree.com", secure: true }] });

/**
 * Shared setup for the cases below: two stored sessions on
 * the real repository, each behind its own strict proxy, A ordered before B,
 * and a stored client key presented on every public video request.
 */
async function twoAccountVideoFlow(label, keyScope = null) {
  const { cookiePublicFlow2034 } = await import("./helpers/cookiePublicFlow2034.js");
  const flow = await cookiePublicFlow2034("veoaifree-web");
  const a = await flow.imported({ action: "create", name: `${label} A` }, body(`synthetic-${label}-a`));
  const b = await flow.imported({ action: "create", name: `${label} B` }, body(`synthetic-${label}-b`));
  await flow.db.updateProviderConnection(a.id, { priority: 1 });
  await flow.db.updateProviderConnection(b.id, { priority: 2 });
  const proxyA = await flow.bind(a.id, `${label}-a`);
  const proxyB = await flow.bind(b.id, `${label}-b`);
  const client = await flow.db.createApiKey(`${label} client`, `machine-${label}`, [], null, null, keyScope ? keyScope(a, b) : undefined);
  await flow.db.updateSettings({ requireApiKey: true });
  const { POST } = await import("../../src/app/api/v1/video/generations/route.js");
  const videos = await import("../../src/app/api/v1/videos/[[...path]]/route.js");
  const { getAdapter } = await import("@/lib/db/driver.js");
  const sql = await getAdapter();
  const responses = [];
  // Every response body and header is kept for the final redaction sweep.
  const keep = async (response) => { responses.push(`${response.status} ${JSON.stringify([...response.headers])} ${await response.clone().text()}`); return response; };
  const generate = ({ id, signal, key = client.key, payload = { model: "veo-free/veo", prompt: "synthetic rain" } } = {}) => POST(new Request("https://dashboard.example/api/v1/video/generations", {
    method: "POST", headers: { "content-type": "application/json", ...(key ? { authorization: `Bearer ${key}` } : {}), ...(id ? { "x-connection-id": id } : {}) },
    body: JSON.stringify(payload), signal,
  })).then(keep);
  const usageRows = () => sql.all("SELECT connectionId, apiKeyId, endpoint, cost, status, meta, model, comboName FROM usageHistory WHERE provider = ? ORDER BY id", ["veoaifree-web"]);
  const calls = () => flow.network.mock.calls.map(([url, init]) => ({ url: String(url), method: init.method, proxy: init.dispatcher?.label ?? null, cookie: init.headers?.Cookie ?? null, action: init.body ? new URLSearchParams(init.body).get("actionType") : null }));
  return { flow, a, b, proxyA, proxyB, client, generate, videos, sql, usageRows, calls, keep, responses };
}

it("retries a proven pre-submit refusal on B in the same request and records only B's finished job", async () => {
  const ctx = await twoAccountVideoFlow("same");
  const { flow, a, b, client, generate, usageRows, calls } = ctx;
  try {
    flow.network.mockResolvedValueOnce(new Response("synthetic denial", { status: 401 }))
      .mockResolvedValueOnce(new Response('nonce":"abcdef"'))
      .mockResolvedValueOnce(new Response("synthetic-scene"))
      .mockResolvedValueOnce(new Response("https://cdn.example.com/video.mp4"));
    const response = await generate();
    expect(response.status).toBe(200);
    expect(response.headers.get("x-durindoor-accepted-job")).toBeNull();
    expect((await response.clone().json()).data).toEqual([{ url: "https://cdn.example.com/video.mp4", type: "video" }]);
    await new Promise((resolve) => setTimeout(resolve, 50));
    // A saw one cookie-less GET; the billable submit and the poll ran once, on B only.
    expect(calls()).toEqual([
      { url: origin, method: "GET", proxy: "same-a", cookie: null, action: null },
      { url: origin, method: "GET", proxy: "same-b", cookie: null, action: null },
      { url: "https://veoaifree.com/wp-admin/admin-ajax.php", method: "POST", proxy: "same-b", cookie: `${name}=synthetic-same-b`, action: "full-video-generate" },
      { url: "https://veoaifree.com/wp-admin/admin-ajax.php", method: "POST", proxy: "same-b", cookie: `${name}=synthetic-same-b`, action: "final-video-results" },
    ]);
    // The refusal on A is account evidence, not work: no usage row names A.
    const rows = usageRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ connectionId: b.id, apiKeyId: client.id, endpoint: "/v1/video/generations", model: "veo" });
    expect(rows[0].status).not.toBe("accepted");
    expect(Object.keys(await flow.db.getProviderConnectionById(a.id))).toContain("modelLock_veo");
    expect(Object.keys(await flow.db.getProviderConnectionById(b.id)).some((key) => key.startsWith("modelLock_"))).toBe(false);
  } finally { await flow.close(); }
}, 90000);

it("keeps pinned, key-scoped, aborted and exhausted requests off any other account and anonymous", async () => {
  const deny = () => new Response("synthetic denial", { status: 401 });
  // Pinned to A: A refuses before submit and the request ends on A.
  let ctx = await twoAccountVideoFlow("pin");
  try {
    ctx.flow.network.mockResolvedValueOnce(deny());
    const pinned = await ctx.generate({ id: ctx.a.id });
    expect(pinned.status).toBe(401);
    expect(ctx.calls().map((call) => [call.method, call.proxy])).toEqual([["GET", "pin-a"]]);
    expect(ctx.usageRows()).toEqual([]);
  } finally { await ctx.flow.close(); }

  // A key scoped to A never widens to B.
  ctx = await twoAccountVideoFlow("scope", (a) => ({ providerConnectionIds: [a.id] }));
  try {
    ctx.flow.network.mockResolvedValueOnce(deny());
    const scoped = await ctx.generate();
    expect(scoped.status).toBe(401);
    expect(ctx.calls().map((call) => [call.method, call.proxy])).toEqual([["GET", "scope-a"]]);
    expect(ctx.usageRows()).toEqual([]);
  } finally { await ctx.flow.close(); }

  // The caller leaves during A's nonce GET: no fallback, no cooling, no receipt.
  ctx = await twoAccountVideoFlow("leave");
  try {
    const controller = new AbortController();
    ctx.flow.network.mockImplementationOnce(async () => { controller.abort(); throw new Error("synthetic-leave-a"); });
    const left = await ctx.generate({ signal: controller.signal });
    expect(left.status).toBe(499);
    expect(left.headers.get("x-durindoor-accepted-job")).toBeNull();
    expect(ctx.calls().map((call) => [call.method, call.proxy])).toEqual([["GET", "leave-a"]]);
    expect(ctx.usageRows()).toEqual([]);
    expect(Object.keys(await ctx.flow.db.getProviderConnectionById(ctx.a.id)).some((key) => key.startsWith("modelLock_"))).toBe(false);
  } finally { await ctx.flow.close(); }

  // Both rows refuse before submit: each is tried once, the last refusal is answered,
  // and the request never falls back to an anonymous call.
  ctx = await twoAccountVideoFlow("both");
  try {
    ctx.flow.network.mockResolvedValueOnce(deny()).mockResolvedValueOnce(new Response("synthetic limit", { status: 429 }));
    const both = await ctx.generate();
    expect(both.status).toBe(429);
    expect(both.headers.get("x-durindoor-accepted-job")).toBeNull();
    expect(ctx.calls().map((call) => [call.method, call.proxy, call.cookie])).toEqual([["GET", "both-a", null], ["GET", "both-b", null]]);
    expect(ctx.usageRows()).toEqual([]);
    ctx.flow.network.mockReset();
    expect((await ctx.generate()).status).toBeGreaterThanOrEqual(400);
    expect(ctx.flow.network).not.toHaveBeenCalled();
    const observable = JSON.stringify([ctx.responses, ctx.flow.logs.flatMap((spy) => spy.mock.calls)]);
    for (const value of [ctx.client.key, "synthetic-both-a", "synthetic-both-b"]) expect(observable).not.toContain(value);
  } finally { await ctx.flow.close(); }
}, 90000);

it("never moves an unpinned request to B once A accepted or may have accepted the submit", async () => {
  const ctx = await twoAccountVideoFlow("taken");
  const { flow, a, client, generate, usageRows, calls } = ctx;
  try {
    // A takes the billable submit and answers `0`: the job may exist upstream.
    flow.network.mockResolvedValueOnce(new Response('nonce":"abcdef"')).mockResolvedValueOnce(new Response("0"));
    const response = await generate();
    expect(response.status).toBe(502);
    expect(response.headers.get("x-durindoor-accepted-job")).toBe("1");
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(calls()).toEqual([
      { url: origin, method: "GET", proxy: "taken-a", cookie: null, action: null },
      { url: "https://veoaifree.com/wp-admin/admin-ajax.php", method: "POST", proxy: "taken-a", cookie: `${name}=synthetic-taken-a`, action: "full-video-generate" },
    ]);
    expect(JSON.stringify(flow.network.mock.calls)).not.toContain("synthetic-taken-b");
    // Exactly one unknown-cost receipt, on the account that took the submit.
    const rows = usageRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ connectionId: a.id, apiKeyId: client.id, status: "accepted", model: "veo" });
    expect(rows[0].cost ?? 0).toBe(0);
    expect(JSON.parse(rows[0].meta)).toMatchObject({ costStatus: "unknown", costSource: "accepted-job", jobState: "submit-unknown" });
  } finally { await flow.close(); }
}, 90000);
