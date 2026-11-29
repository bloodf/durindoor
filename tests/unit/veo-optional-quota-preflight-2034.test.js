// Refs #2034. Real public route, SQLite, API key, account selection and strict
// proxies. Only quota observations and external upstream responses are synthetic.
import { expect, it, vi } from "vitest";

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

async function observeQuota(denied = null) {
  const auth = await import("../../src/sse/services/auth.js");
  const preflight = vi.spyOn(auth, "getProviderCredentialsWithQuotaPreflight");
  const quota = await import("@/shared/services/providerQuotaPreflight");
  const inspect = quota.inspectProviderQuota;
  // Veo has no live quota adapter. Inject only the observation that a refresh
  // is due; selection, eligibility, scopes, locks and proxy resolution stay real.
  vi.spyOn(quota, "inspectProviderQuota").mockImplementation(async (...args) => {
    const decisions = await inspect(...args);
    for (const decision of decisions.values()) if (!decision.skip) decision.shouldRefresh = true;
    return decisions;
  });
  const tracker = await import("@/shared/services/providerQuotaTracker");
  const refresh = vi.spyOn(tracker, "refreshProviderQuota").mockImplementation(async (row) => {
    if (row.id !== denied) return null; // existing unsupported-result fail-open
    const now = Date.now() - 1000;
    return { outcome: "success", snapshots: [{
      identity: { connectionId: row.id, provider: row.provider, resourceKey: "scope:account", dimensionKey: "requests" },
      state: "exhausted",
      timing: { observedAt: new Date(now).toISOString(), staleAt: new Date(now + 60000).toISOString(), resetAt: new Date(now + 60000).toISOString() },
      provenance: { sourceType: "response_headers", sourceId: "synthetic-quota" },
    }] };
  });
  return { preflight, refresh };
}

function succeed(network) {
  network.mockResolvedValueOnce(new Response('nonce":"abcdef"'))
    .mockResolvedValueOnce(new Response("synthetic-scene"))
    .mockResolvedValueOnce(new Response("https://cdn.example.com/video.mp4"));
}

it("preflights initial and excluded reselection, preserving scope, signal, proxy and one receipt", async () => {
  const ctx = await twoAccountVideoFlow("quota-both");
  try {
    const { preflight, refresh } = await observeQuota();
    ctx.flow.network.mockResolvedValueOnce(new Response("denied", { status: 401 }));
    succeed(ctx.flow.network);
    expect((await ctx.generate()).status).toBe(200);
    expect(preflight).toHaveBeenCalledTimes(2);
    expect(preflight.mock.calls[0]).toEqual(["veoaifree-web", null, "veo", { apiKeyId: ctx.client.id, noAuthPath: true, signal: expect.any(AbortSignal) }]);
    expect(preflight.mock.calls[1][1]).toEqual(new Set([ctx.a.id]));
    expect(preflight.mock.calls[1][3]).toEqual(preflight.mock.calls[0][3]);
    expect(refresh.mock.calls.map(([row]) => row.id)).toEqual([ctx.a.id, ctx.b.id]);
    for (const [, options] of refresh.mock.calls) expect(options.signal).toBe(preflight.mock.calls[0][3].signal);
    expect(ctx.calls().map((call) => call.proxy)).toEqual(["quota-both-a", "quota-both-b", "quota-both-b", "quota-both-b"]);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(ctx.usageRows()).toHaveLength(1);
    expect(ctx.usageRows()[0]).toMatchObject({ connectionId: ctx.b.id, apiKeyId: ctx.client.id });
  } finally { await ctx.flow.close(); }
}, 90000);

it.each(["initial", "fallback"])("does not dispatch a fresh quota denial during %s selection", async (phase) => {
  const ctx = await twoAccountVideoFlow(`quota-${phase}`, (a, b) => ({ providerConnectionIds: [a.id, b.id] }));
  try {
    const denied = phase === "initial" ? ctx.a.id : ctx.b.id;
    const { refresh } = await observeQuota(denied);
    if (phase === "fallback") ctx.flow.network.mockResolvedValueOnce(new Response("denied", { status: 401 }));
    else succeed(ctx.flow.network);
    const response = await ctx.generate();
    expect(response.status).toBe(phase === "initial" ? 200 : 401);
    expect(refresh.mock.calls.map(([row]) => row.id)).toContain(denied);
    expect(ctx.calls().map((call) => call.proxy)).toEqual(phase === "initial" ? Array(3).fill("quota-initial-b") : ["quota-fallback-a"]);
    if (phase === "fallback") expect(ctx.usageRows()).toEqual([]);
  } finally { await ctx.flow.close(); }
}, 90000);

it.each(["pin", "scope", "abort"])("keeps %s bounded during real preflight selection", async (boundary) => {
  const ctx = await twoAccountVideoFlow(`quota-${boundary}`, boundary === "scope" ? (a) => ({ providerConnectionIds: [a.id] }) : null);
  try {
    const { preflight, refresh } = await observeQuota();
    const controller = new AbortController();
    if (boundary === "abort") refresh.mockImplementationOnce(async (_row, { signal }) => {
      controller.abort();
      expect(signal.aborted).toBe(true);
      throw new DOMException("synthetic cancellation", "AbortError");
    });
    else ctx.flow.network.mockResolvedValueOnce(new Response("denied", { status: 401 }));
    const response = await ctx.generate({ id: boundary === "pin" ? ctx.a.id : undefined, signal: controller.signal });
    expect(response.status).toBe(boundary === "abort" ? 499 : 401);
    expect(ctx.calls().map((call) => call.proxy)).toEqual(boundary === "abort" ? [] : [`quota-${boundary}-a`]);
    expect(refresh.mock.calls.map(([row]) => row.id)).toEqual([ctx.a.id]);
    expect(preflight.mock.calls[0][3]).toMatchObject({ apiKeyId: ctx.client.id, noAuthPath: true });
    if (boundary === "pin") expect(preflight.mock.calls[0][3]).toMatchObject({ preferredConnectionId: ctx.a.id, strictConnectionId: ctx.a.id });
    expect(ctx.usageRows()).toEqual([]);
  } finally { await ctx.flow.close(); }
}, 90000);

it("normalizes only genuine no-row credentials and rejects missing or inactive bound sessions", async () => {
  const { cookiePublicFlow2034 } = await import("./helpers/cookiePublicFlow2034.js");
  const flow = await cookiePublicFlow2034("veoaifree-web");
  try {
    const { POST } = await import("../../src/app/api/v1/video/generations/route.js");
    const send = (id) => POST(new Request("https://dashboard.example/api/v1/video/generations", { method: "POST", headers: { "content-type": "application/json", ...(id ? { "x-connection-id": id } : {}) }, body: JSON.stringify({ model: "veo-free/veo", prompt: "rain" }) }));
    const auth = await import("../../src/sse/services/auth.js");
    const preflight = vi.spyOn(auth, "getProviderCredentialsWithQuotaPreflight");
    succeed(flow.network);
    expect((await send()).status).toBe(200);
    expect((await preflight.mock.results[0].value).connectionId).toBe("noauth");
    flow.network.mockClear();
    expect((await send("missing-row")).status).toBeGreaterThanOrEqual(400);
    expect(flow.network).not.toHaveBeenCalled();
    const row = await flow.imported({ action: "create", name: "invalid bound" }, body("synthetic-invalid"));
    await flow.db.updateProviderConnection(row.id, { isActive: false });
    expect((await send(row.id)).status).toBeGreaterThanOrEqual(400);
    expect(flow.network).not.toHaveBeenCalled();
  } finally { await flow.close(); }
}, 90000);
