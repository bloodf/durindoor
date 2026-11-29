// #2034: the optional-session Veo video route selects saved rows through the
// live quota preflight, on the first pick and on every same-request
// reselection. Real pairing, import, SQLite repository, API-key scope, strict
// per-account proxies and the real selector + preflight wrapper run end to
// end. Only the operator check, the external network, the provider's quota
// config lookup (veoaifree-web has none, so it is given a minimal one) and
// the quota refresh observation are replaced. The selector entry points are
// wrapped by pass-through recording spies only.
import { expect, it, vi } from "vitest";

const origin = "https://veoaifree.com";
const name = `wordpress_logged_in_${"a".repeat(32)}`;
const body = (value) => ({ provider: "veoaifree-web", origin, cookies: [{ name, value, domain: "veoaifree.com", secure: true }] });
const SOURCE_ID = "veoaifree-web:synthetic-quota:v1";

/**
 * Two saved sessions (A before B) on the real repository, each behind its own
 * strict proxy, a stored client key, and quota observations keyed by row:
 * `observe.set(id, "exhausted")` makes that row's live refresh report a fresh
 * account-wide denial (persisted, as the real tracker does); a row with no
 * entry answers like an unsupported refresh (null, fail-open).
 */
async function quotaVideoFlow(label, { rows = 2, keyScope = null } = {}) {
  const { cookiePublicFlow2034 } = await import("./helpers/cookiePublicFlow2034.js");
  const flow = await cookiePublicFlow2034("veoaifree-web");
  const ids = [];
  for (const suffix of ["a", "b"].slice(0, rows)) {
    const row = await flow.imported({ action: "create", name: `${label} ${suffix}` }, body(`synthetic-${label}-${suffix}`));
    ids.push(row.id);
  }
  // Priorities are set once every row exists, then each row gets its strict proxy.
  for (const [index, id] of ids.entries()) await flow.db.updateProviderConnection(id, { priority: index + 1 });
  for (const [index, id] of ids.entries()) await flow.bind(id, `${label}-${"ab"[index]}`);
  const [a, b] = ids;
  const client = await flow.db.createApiKey(`${label} client`, `machine-${label}`, [], null, null, keyScope ? keyScope(a, b) : undefined);
  await flow.db.updateSettings({ requireApiKey: true });

  const quotaConfig = await import("open-sse/config/providerQuota.js");
  const original = quotaConfig.getProviderQuotaConfig;
  vi.spyOn(quotaConfig, "getProviderQuotaConfig").mockImplementation((provider) => provider === "veoaifree-web" ?
    { adapter: "synthetic", sourceId: SOURCE_ID, preflightPolicy: { gates: [] } } : original(provider));
  const observe = new Map();
  const refreshed = [];
  let onRefresh = null;
  const tracker = await import("@/shared/services/providerQuotaTracker");
  vi.spyOn(tracker, "refreshProviderQuota").mockImplementation(async (connection, { signal } = {}) => {
    refreshed.push(connection.id);
    await onRefresh?.(connection);
    if (signal?.aborted) throw new DOMException("synthetic abort", "AbortError");
    if (observe.get(connection.id) !== "exhausted") return null;
    const now = Date.now();
    const snapshot = {
      identity: { connectionId: connection.id, provider: "veoaifree-web", accountKey: "scope:connection", resourceKey: "scope:account", dimensionKey: "generations:daily" },
      state: "exhausted",
      amounts: { limitKind: "bounded", limit: 10, used: 10, remaining: 0, remainingRatio: 0, unit: "requests" },
      timing: { observedAt: new Date(now - 5000).toISOString(), staleAt: new Date(now + 600000).toISOString(), resetAt: new Date(now + 3600000).toISOString(), cooldownUntil: null },
      provenance: { sourceType: "response_headers", sourceId: SOURCE_ID, reasonCode: null, metadata: {} },
    };
    // Persisted like the real tracker: the repository fills the canonical account/resource identity.
    const { connectionId, provider, dimensionKey } = snapshot.identity;
    await flow.db.upsertProviderQuotaSnapshot({ ...snapshot, identity: { connectionId, provider, dimensionKey } });
    return { outcome: "success", snapshots: [snapshot] };
  });

  const auth = await import("../../src/sse/services/auth.js");
  const wrapper = vi.spyOn(auth, "getProviderCredentialsWithQuotaPreflight");
  const noAuth = vi.spyOn(auth, "getNoAuthProviderCredentials");

  const { POST } = await import("../../src/app/api/v1/video/generations/route.js");
  const { getAdapter } = await import("@/lib/db/driver.js");
  const sql = await getAdapter();
  const generate = ({ id, signal, payload = { model: "veo-free/veo", prompt: "synthetic rain" } } = {}) => POST(new Request("https://dashboard.example/api/v1/video/generations", {
    method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${client.key}`, ...(id ? { "x-connection-id": id } : {}) },
    body: JSON.stringify(payload), signal,
  }));
  const usageRows = () => sql.all("SELECT connectionId, apiKeyId, status, model FROM usageHistory WHERE provider = ? ORDER BY id", ["veoaifree-web"]);
  const calls = () => flow.network.mock.calls.map(([url, init]) => ({ url: String(url), method: init.method, proxy: init.dispatcher?.label ?? null, cookie: init.headers?.Cookie ?? null, action: init.body ? new URLSearchParams(init.body).get("actionType") : null }));
  const veoSelections = (spy) => spy.mock.calls.filter(([provider]) => provider === "veoaifree-web");
  return {
    flow, a, b, client, generate, usageRows, calls, observe, refreshed, wrapper, noAuth, veoSelections,
    setOnRefresh: (fn) => { onRefresh = fn; },
  };
}

const success = (network) => network
  .mockResolvedValueOnce(new Response('nonce":"abcdef"'))
  .mockResolvedValueOnce(new Response("synthetic-scene"))
  .mockResolvedValueOnce(new Response("https://cdn.example.com/video.mp4"));

it("first selection runs the live preflight: a fresh denial on A is never dispatched and B serves", async () => {
  const ctx = await quotaVideoFlow("first");
  const { flow, a, b, client, generate, usageRows, calls, observe, refreshed, wrapper, noAuth, veoSelections } = ctx;
  try {
    observe.set(a, "exhausted");
    success(flow.network);
    const response = await generate();
    expect(response.status).toBe(200);
    expect((await response.clone().json()).data).toEqual([{ url: "https://cdn.example.com/video.mp4", type: "video" }]);
    // A was refreshed and denied before any network call; B was refreshed (unsupported, fail-open) and served.
    expect(refreshed).toEqual([a, b]);
    expect(calls().map((call) => [call.method, call.proxy, call.action])).toEqual([
      ["GET", "first-b", null], ["POST", "first-b", "full-video-generate"], ["POST", "first-b", "final-video-results"],
    ]);
    expect(JSON.stringify(flow.network.mock.calls)).not.toContain("synthetic-first-a");
    // Exactly one wrapper selection, carrying the optional-session no-auth path, key scope and caller signal.
    const selections = veoSelections(wrapper);
    expect(selections).toHaveLength(1);
    expect(selections[0][1]).toBeNull();
    expect(selections[0][3]).toMatchObject({ noAuthPath: true, apiKeyId: client.id });
    expect(selections[0][3].signal).toBeInstanceOf(AbortSignal);
    expect(veoSelections(noAuth)).toEqual([]);
    const rows = usageRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ connectionId: b, apiKeyId: client.id, model: "veo" });
  } finally { await flow.close(); }
}, 90000);

it("reselection runs the live preflight too: A's proven pre-submit refusal moves to B through the wrapper", async () => {
  const ctx = await quotaVideoFlow("again");
  const { flow, a, b, generate, usageRows, calls, refreshed, wrapper, veoSelections } = ctx;
  try {
    flow.network.mockResolvedValueOnce(new Response("synthetic denial", { status: 401 }));
    success(flow.network);
    const response = await generate();
    expect(response.status).toBe(200);
    expect(response.headers.get("x-durindoor-accepted-job")).toBeNull();
    // Both picks passed the preflight: A on the first, B on the reselection.
    expect(refreshed).toEqual([a, b]);
    const selections = veoSelections(wrapper);
    expect(selections).toHaveLength(2);
    expect(selections[0][1]).toBeNull();
    expect([...selections[1][1]]).toEqual([a]);
    for (const [, , , options] of selections) expect(options).toMatchObject({ noAuthPath: true });
    expect(calls().map((call) => [call.method, call.proxy, call.action])).toEqual([
      ["GET", "again-a", null], ["GET", "again-b", null], ["POST", "again-b", "full-video-generate"], ["POST", "again-b", "final-video-results"],
    ]);
    const rows = usageRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ connectionId: b, model: "veo" });
  } finally { await flow.close(); }
}, 90000);

it("a fresh denial on the reselected row ends the request with A's refusal, never B or anonymous", async () => {
  const ctx = await quotaVideoFlow("deny");
  const { flow, a, b, generate, usageRows, calls, observe, refreshed } = ctx;
  try {
    observe.set(b, "exhausted");
    flow.network.mockResolvedValueOnce(new Response("synthetic denial", { status: 401 }));
    const response = await generate();
    expect(response.status).toBe(401);
    expect(refreshed).toEqual([a, b]);
    expect(calls().map((call) => [call.method, call.proxy, call.cookie])).toEqual([["GET", "deny-a", null]]);
    expect(JSON.stringify(flow.network.mock.calls)).not.toContain("synthetic-deny-b");
    expect(usageRows()).toEqual([]);
  } finally { await flow.close(); }
}, 90000);

it("keeps pinned and key-scoped requests on their row when its live quota is denied", async () => {
  // Pinned to A, A freshly denied: no dispatch at all, never B, never anonymous.
  let ctx = await quotaVideoFlow("pin");
  try {
    ctx.observe.set(ctx.a, "exhausted");
    const pinned = await ctx.generate({ id: ctx.a });
    expect(pinned.status).toBe(429);
    expect(ctx.refreshed).toEqual([ctx.a]);
    expect(ctx.flow.network).not.toHaveBeenCalled();
    expect(ctx.usageRows()).toEqual([]);
    for (const [, , , options] of ctx.veoSelections(ctx.wrapper)) expect(options).toMatchObject({ preferredConnectionId: ctx.a, strictConnectionId: ctx.a, noAuthPath: true });
  } finally { await ctx.flow.close(); }

  // A key scoped to A, A freshly denied: a bounded 429, never B or anonymous.
  ctx = await quotaVideoFlow("scope", { keyScope: (a) => ({ providerConnectionIds: [a] }) });
  try {
    ctx.observe.set(ctx.a, "exhausted");
    const scoped = await ctx.generate();
    expect(scoped.status).toBe(429);
    expect(ctx.refreshed).toEqual([ctx.a]);
    expect(ctx.flow.network).not.toHaveBeenCalled();
    expect(ctx.usageRows()).toEqual([]);
  } finally { await ctx.flow.close(); }
}, 90000);

it("a caller that leaves during the preflight refresh gets 499 with no dispatch, cooling or receipt", async () => {
  const ctx = await quotaVideoFlow("leave");
  try {
    const controller = new AbortController();
    ctx.setOnRefresh(async () => controller.abort());
    const left = await ctx.generate({ signal: controller.signal });
    expect(left.status).toBe(499);
    expect(ctx.refreshed).toEqual([ctx.a]);
    expect(ctx.flow.network).not.toHaveBeenCalled();
    expect(ctx.usageRows()).toEqual([]);
    for (const id of [ctx.a, ctx.b]) expect(Object.keys(await ctx.flow.db.getProviderConnectionById(id)).some((key) => key.startsWith("modelLock_"))).toBe(false);
  } finally { await ctx.flow.close(); }
}, 90000);

it("with no saved row the request still runs anonymously through the wrapper, with no refresh", async () => {
  const ctx = await quotaVideoFlow("anon", { rows: 0 });
  try {
    success(ctx.flow.network);
    const response = await ctx.generate();
    expect(response.status).toBe(200);
    expect(ctx.refreshed).toEqual([]);
    expect(ctx.calls().map((call) => [call.method, call.proxy, call.cookie, call.action])).toEqual([
      ["GET", null, null, null], ["POST", null, null, "full-video-generate"], ["POST", null, null, "final-video-results"],
    ]);
    expect(ctx.veoSelections(ctx.wrapper)).toHaveLength(1);
    expect(ctx.usageRows()).toEqual([expect.objectContaining({ connectionId: null })]);
  } finally { await ctx.flow.close(); }
}, 90000);
