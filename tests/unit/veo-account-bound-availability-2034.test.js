/**
 * #2034: the default public video route must not send the anonymous Veo
 * availability probe (a direct, cookie-less GET from the gateway) when the
 * caller can only be served by saved sessions behind strict outbound routes.
 * Those accounts decide; the shared anonymous result can neither admit nor
 * exclude them. Anonymous callers with no saved account keep the probe, its
 * cache, and its outcomes. Real SQLite, cookie import, proxy pools and the
 * public route; only the network and operator authority are replaced.
 */
import { expect, it, vi } from "vitest";

const origin = "https://veoaifree.com";
const submitUrl = `${origin}/wp-admin/admin-ajax.php`;
const name = `wordpress_logged_in_${"a".repeat(32)}`;
const cookie = (value) => ({ provider: "veoaifree-web", origin, cookies: [{ name, value, domain: "veoaifree.com", secure: true }] });
const down = async () => { throw new TypeError("synthetic probe failure"); };
const up = async () => new Response("synthetic probe");

/**
 * One isolated gateway with a stored client key and the default video route
 * set to the Veo model. `accounts` imports strict-proxied sessions in order
 * (A before B). `seed` runs before any account exists, so it can only fill the
 * anonymous probe cache.
 */
async function veoRouteFlow({ accounts = [], scope = null, seed = null } = {}) {
  const { cookiePublicFlow2034 } = await import("./helpers/cookiePublicFlow2034.js");
  const flow = await cookiePublicFlow2034("veoaifree-web");
  const keyless = await import("../../src/sse/services/keylessAvailability.js");
  if (seed) await keyless.isKeylessProviderWorking("veoaifree-web", { fetchImpl: seed });
  const rows = [];
  const proxies = [];
  for (const label of accounts) rows.push(await flow.imported({ action: "create", name: `Veo ${label}` }, cookie(`synthetic-bound-${label}`)));
  for (const [index, row] of rows.entries()) await flow.db.updateProviderConnection(row.id, { priority: index + 1 });
  for (const [index, row] of rows.entries()) proxies.push(await flow.bind(row.id, `bound-${accounts[index]}`));
  const client = await flow.db.createApiKey("bound client", "machine-bound", [], null, null, scope ? scope(rows) : undefined);
  await flow.db.updateSettings({ requireApiKey: true, mediaRoutes: { video: ["veo-free/veo"] } });
  const { POST } = await import("../../src/app/api/v1/video/generations/route.js");
  const generate = ({ id, key = client.key } = {}) => POST(new Request("https://dashboard.example/api/v1/video/generations", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${key}`, ...(id ? { "x-connection-id": id } : {}) },
    body: JSON.stringify({ prompt: "synthetic rain" }),
  }));
  const calls = () => flow.network.mock.calls.map(([url, init]) => ({ url: String(url), method: init.method, proxy: init.dispatcher?.label ?? null, cookie: init.headers?.Cookie ?? null }));
  const direct = () => calls().filter((call) => !call.proxy);
  // Vendor answers for one successful generation; a call without a proxy is never answered.
  const succeed = () => {
    const answers = ['nonce":"abc123"', "synthetic-scene", "https://cdn.example.com/video.mp4"];
    flow.network.mockReset();
    flow.network.mockImplementation(async (url, init) => {
      if (!init.dispatcher) throw new TypeError("synthetic direct egress");
      return new Response(answers.shift());
    });
  };
  return { flow, keyless, rows, proxies, client, generate, calls, direct, succeed };
}

it("keeps the anonymous probe, its cache and both outcomes for a caller with no saved account", async () => {
  const ctx = await veoRouteFlow();
  const { flow, keyless, generate, calls } = ctx;
  try {
    flow.network.mockImplementation(down);
    const refused = await generate();
    expect(refused.status).toBe(400);
    expect((await refused.json()).error).toMatchObject({ code: "no_provider_for_kind" });
    expect(calls()).toEqual([{ url: origin, method: "GET", proxy: null, cookie: null }]);
    // The cached negative answers the next request without another probe.
    flow.network.mockClear();
    expect((await generate()).status).toBe(400);
    expect(flow.network).not.toHaveBeenCalled();

    keyless.clearKeylessAvailabilityCache();
    const answers = ["synthetic probe", 'nonce":"abc123"', "synthetic-scene", "https://cdn.example.com/video.mp4"];
    flow.network.mockReset();
    flow.network.mockImplementation(async () => new Response(answers.shift()));
    const ok = await generate();
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ data: [{ url: "https://cdn.example.com/video.mp4", type: "video" }] });
    // Probe first, then the anonymous job, all direct and without a session.
    expect(calls().map(({ url, method, proxy, cookie: sent }) => [url, method, proxy, sent])).toEqual([
      [origin, "GET", null, null], [origin, "GET", null, null], [submitUrl, "POST", null, null], [submitUrl, "POST", null, null],
    ]);
  } finally { await flow.close(); }
}, 150000);

it("sends no direct probe for strict saved accounts and dispatches only through the selected account's proxy", async () => {
  // The anonymous probe already failed and is cached as not working.
  const ctx = await veoRouteFlow({ accounts: ["a", "b"], seed: down });
  const { flow, rows: [a, b], generate, calls, direct, succeed } = ctx;
  try {
    succeed();
    const first = await generate();
    expect(first.status).toBe(200);
    expect(direct()).toEqual([]);
    expect(calls()).toEqual([
      { url: origin, method: "GET", proxy: "bound-a", cookie: null },
      { url: submitUrl, method: "POST", proxy: "bound-a", cookie: `${name}=synthetic-bound-a` },
      { url: submitUrl, method: "POST", proxy: "bound-a", cookie: `${name}=synthetic-bound-a` },
    ]);

    // With no cached answer at all, the route still sends no direct probe.
    ctx.keyless.clearKeylessAvailabilityCache();
    succeed();
    expect((await generate()).status).toBe(200);
    expect(direct()).toEqual([]);
    expect(calls().every((call) => call.proxy === "bound-a")).toBe(true);

    succeed();
    const pinned = await generate({ id: b.id });
    expect(pinned.status).toBe(200);
    expect(direct()).toEqual([]);
    expect(calls().every((call) => call.proxy === "bound-b")).toBe(true);
    expect(calls()[1].cookie).toBe(`${name}=synthetic-bound-b`);

    // A refuses before anything billable; the unpinned request then selects B, still with no direct call.
    const answers = [new Response("synthetic denial", { status: 401 }), 'nonce":"abc123"', "synthetic-scene", "https://cdn.example.com/video.mp4"];
    flow.network.mockReset();
    flow.network.mockImplementation(async (url, init) => {
      if (!init.dispatcher) throw new TypeError("synthetic direct egress");
      const next = answers.shift();
      return next instanceof Response ? next : new Response(next);
    });
    const moved = await generate();
    expect(moved.status).toBe(200);
    expect(direct()).toEqual([]);
    expect(calls().map((call) => call.proxy)).toEqual(["bound-a", "bound-b", "bound-b", "bound-b"]);
    expect(JSON.stringify(flow.network.mock.calls.slice(1))).not.toContain("synthetic-bound-a");
    expect(Object.keys(await flow.db.getProviderConnectionById(a.id))).toContain("modelLock_veo");
  } finally { await flow.close(); }
}, 150000);

it("never turns an out-of-scope, unknown or inactive pin into an anonymous request, even when the probe cache says working", async () => {
  // The anonymous probe already succeeded and is cached as working.
  const ctx = await veoRouteFlow({ accounts: ["a", "b"], scope: ([a]) => ({ providerConnectionIds: [a.id] }), seed: up });
  const { flow, rows: [a, b], generate, calls, direct, succeed } = ctx;
  try {
    const open = await flow.db.createApiKey("open client", "machine-open");
    flow.network.mockReset();
    for (const attempt of [{ id: b.id }, { id: "synthetic-missing-connection" }]) {
      const response = await generate(attempt);
      expect(response.status).toBeGreaterThanOrEqual(400);
      expect(response.headers.get("x-durindoor-accepted-job")).toBeNull();
    }
    await flow.db.updateProviderConnection(b.id, { isActive: false });
    const inactive = await generate({ id: b.id, key: open.key });
    expect(inactive.status).toBeGreaterThanOrEqual(400);
    expect(flow.network).not.toHaveBeenCalled();

    // The scoped key's own account still works, only through its proxy.
    succeed();
    const ok = await generate();
    expect(ok.status).toBe(200);
    expect(direct()).toEqual([]);
    expect(calls().every((call) => call.proxy === "bound-a")).toBe(true);

    // Once the scoped key's only account is inactive, the provider is gone for that key: no probe, no anonymous job.
    await flow.db.updateProviderConnection(a.id, { isActive: false });
    flow.network.mockReset();
    const gone = await generate();
    expect(gone.status).toBe(400);
    expect(flow.network).not.toHaveBeenCalled();
  } finally { await flow.close(); }
}, 150000);

it("leaves other keyless providers and Veo rows without a strict route on the probe", async () => {
  const ctx = await veoRouteFlow();
  const { flow, keyless } = ctx;
  try {
    const probe = vi.fn(up);
    expect(await keyless.isKeylessProviderWorking("coqui", { pinnedConnectionId: "synthetic-pin", fetchImpl: probe })).toBe(true);
    expect(probe).toHaveBeenCalledTimes(1);

    // A saved Veo session with no proxy pool: no strict route, so the anonymous probe still decides.
    await flow.imported({ action: "create", name: "Veo direct" }, cookie("synthetic-direct"));
    keyless.clearKeylessAvailabilityCache();
    const failing = vi.fn(down);
    expect(await keyless.isKeylessProviderWorking("veoaifree-web", { fetchImpl: failing })).toBe(false);
    expect(failing).toHaveBeenCalledTimes(1);
    expect(failing.mock.calls[0][0]).toBe(origin);
    expect(failing.mock.calls[0][1].headers).toBeUndefined();
  } finally { await flow.close(); }
}, 150000);
