// Durable Entra principal bindings (#1113): first-use shadow provisioning,
// per-request admission rechecks, operator re-provisioning in place, and the
// apiKeysRepo guards that keep the shadow sentinel from acting as a static
// credential. Runs against an in-memory better-sqlite3 database behind the
// real NUL bind sanitizer. All ids are synthetic; no network, files,
// listeners or credentials.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Database from "better-sqlite3";

const state = vi.hoisted(() => ({ db: null, fail: false }));

vi.mock("@/lib/db/driver.js", async () => {
  const { withNullByteSafeParams } = await import("../../src/lib/db/helpers/nullBytes.js");
  const guard = (fn) => (...args) => {
    if (state.fail) throw new Error("disk I/O error at /secret/path sk-raw-value");
    return fn(...args);
  };
  return {
    getAdapter: async () => withNullByteSafeParams({
      driver: "better-sqlite3",
      all: guard((sql, params = []) => state.db.prepare(sql).all(...params)),
      get: guard((sql, params = []) => state.db.prepare(sql).get(...params)),
      run: guard((sql, params = []) => state.db.prepare(sql).run(...params)),
      exec: (sql) => state.db.exec(sql),
      transaction: (fn) => state.db.transaction(fn)(),
    }),
  };
});

const { TABLES, SCHEMA_VERSION, buildCreateTableSql } = await import("../../src/lib/db/schema.js");
const migration041 = (await import("../../src/lib/db/migrations/041-entra-principals.js")).default;
const { MIGRATIONS, latestVersion } = await import("../../src/lib/db/migrations/index.js");
const pgIndex = await import("../../src/lib/db/migrations/postgres/index.js");
const pg041 = (await import("../../src/lib/db/migrations/postgres/041-entra-principals.js")).default;
const { translateCreateTable } = await import("../../src/lib/db/dialects/postgres/translate.js");
const { resolveEntraPrincipal, reprovisionEntraPrincipal, revalidateEntraPrincipalKey } = await import("../../src/lib/db/repos/entraPrincipalsRepo.js");
const apiKeys = await import("../../src/lib/db/repos/apiKeysRepo.js");

const NOW = Date.parse("2026-06-01T00:00:00.000Z");
const tid = "11111111-aaaa-4aaa-8aaa-111111111111";
const oid = "22222222-bbbb-4bbb-8bbb-222222222222";
const groupA = "aaaaaaaa-1111-1111-1111-111111111111";
const groupB = "bbbbbbbb-2222-2222-2222-222222222222";
const unrelated = "cccccccc-3333-3333-3333-333333333333";
const SHADOW_KEY = /^entra:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const config = (groupMappings = [{ groupId: groupA, apiKeyId: "tpl-a" }, { groupId: groupB, apiKeyId: "tpl-b" }]) => ({
  tenantId: tid, audience: "api://x", requiredScope: "x", groupMappings,
});
const principal = (overrides = {}) => ({ tid, oid, groups: [groupA, unrelated], ...overrides });
const resolve = (p = principal(), options = {}) => resolveEntraPrincipal(p, { config: config(), now: NOW, ...options });
const reprovision = (p = { tid, oid }, options = {}) => reprovisionEntraPrincipal(p, { config: config(), now: NOW, ...options });
const denied = (code, status = 403) => expect.objectContaining({ code, status, message: "Entra inference authorization denied" });

const policyA = { allowedModels: ["openai/gpt-a"], rpmLimit: 10, modelAccess: { mode: "allow", patterns: ["openai/*"] } };
const keyRow = (id) => state.db.prepare("SELECT * FROM apiKeys WHERE id = ?").get(id);
const bindingRow = () => state.db.prepare("SELECT * FROM entraPrincipals WHERE tid = ? AND oid = ?").get(tid, oid);
const scopeOf = (id) => state.db.prepare("SELECT connectionId FROM apiKeyProviderConnections WHERE apiKeyId = ? ORDER BY connectionId").all(id).map((r) => r.connectionId);
// Every apiKeys row that is not a fixture template is a provisioned shadow.
const shadowCount = () => state.db.prepare("SELECT COUNT(*) AS n FROM apiKeys WHERE id NOT IN ('tpl-a', 'tpl-b', 'tpl-open')").get().n;
const bindingCount = () => state.db.prepare("SELECT COUNT(*) AS n FROM entraPrincipals").get().n;
const setKey = (id, column, value) => state.db.prepare(`UPDATE apiKeys SET ${column} = ? WHERE id = ?`).run(value, id);

function insertKey(id, overrides = {}) {
  const row = {
    id, key: `sk-${id}-secret`, name: id, machineId: "machine", isActive: 1,
    allowedCombos: JSON.stringify(["fast"]), dailyLimitTokens: 5000, policy: JSON.stringify(policyA),
    expiresAt: "2027-01-01T00:00:00.000Z", isAdmin: 0, createdAt: "2026-01-01T00:00:00.000Z", ...overrides,
  };
  state.db.prepare(`INSERT INTO apiKeys(${Object.keys(row).join(", ")}) VALUES(${Object.keys(row).map(() => "?").join(", ")})`).run(...Object.values(row));
  return row;
}

beforeEach(() => {
  state.fail = false;
  state.db = new Database(":memory:");
  state.db.exec("PRAGMA foreign_keys = ON");
  for (const name of ["providerConnections", "apiKeys", "apiKeyProviderConnections", "apiKeyUsageTotals", "usageHistory"]) {
    state.db.exec(buildCreateTableSql(name, TABLES[name]));
  }
  migration041.up({ driver: "better-sqlite3", exec: (sql) => state.db.exec(sql) });
  for (const id of ["conn-1", "conn-2"]) {
    state.db.prepare("INSERT INTO providerConnections(id, provider, authType, data, createdAt, updatedAt) VALUES(?, 'openai', 'apikey', '{}', 'now', 'now')").run(id);
  }
  insertKey("tpl-a");
  insertKey("tpl-b", { allowedCombos: JSON.stringify(["smart"]), dailyLimitTokens: 100 });
  for (const id of ["conn-1", "conn-2"]) state.db.prepare("INSERT INTO apiKeyProviderConnections(apiKeyId, connectionId) VALUES('tpl-a', ?)").run(id);
});

afterEach(() => {
  vi.unstubAllEnvs();
  state.db.close();
});

describe("migration 041 and schema", () => {
  it("registers version 41 on both engines with the declared table shape", () => {
    // The registry head moved to 042 (usage cache-read completeness); 041 stays
    // registered on both engines with the same shape.
    expect(SCHEMA_VERSION).toBe(42);
    expect(latestVersion()).toBe(42);
    expect(MIGRATIONS.filter((m) => m.version === 41)).toEqual([migration041]);
    expect(migration041.name).toBe("entra-principals");
    expect(pgIndex.pgLatestVersion()).toBe(42);
    expect(pg041).toBe(migration041);
    expect(pgIndex.PG_MIGRATIONS.filter((m) => m.version === 41)).toEqual([migration041]);

    const columns = state.db.prepare("PRAGMA table_info(entraPrincipals)").all();
    expect(columns.map((c) => c.name)).toEqual(Object.keys(TABLES.entraPrincipals.columns));
    expect(columns.filter((c) => c.pk > 0).sort((a, b) => a.pk - b.pk).map((c) => c.name)).toEqual(["tid", "oid"]);
    expect(columns.every((c) => c.notnull === 1)).toBe(true);
    const unique = state.db.prepare("PRAGMA index_list(entraPrincipals)").all().filter((i) => i.unique && i.origin === "u");
    expect(unique.map((i) => state.db.prepare(`PRAGMA index_info(${JSON.stringify(i.name)})`).all().map((c) => c.name))).toEqual([["shadowApiKeyId"]]);
    // No foreign key: a deleted shadow leaves a tombstone binding.
    expect(state.db.prepare("PRAGMA foreign_key_list(entraPrincipals)").all()).toEqual([]);

    migration041.up({ driver: "better-sqlite3", exec: (sql) => state.db.exec(sql) });
    const pgSql = [];
    migration041.up({ driver: "pg", exec: (sql) => pgSql.push(sql) });
    expect(pgSql).toEqual([translateCreateTable("entraPrincipals", TABLES.entraPrincipals).createSql]);
    expect(pgSql[0]).toContain("PRIMARY KEY (tid, oid)");
    expect(pgSql[0]).toContain('"shadowApiKeyId" TEXT UNIQUE NOT NULL');
  });
});

describe("first-use provisioning", () => {
  it("clones the template into one non-admin shadow and reuses it", async () => {
    const templateBefore = keyRow("tpl-a");
    const shadow = await resolve();
    expect(shadow.key).toMatch(SHADOW_KEY);
    expect(shadow.apiKeyId).not.toBe("tpl-a");

    const row = keyRow(shadow.apiKeyId);
    expect(row).toMatchObject({
      key: shadow.key, isActive: 1, isAdmin: 0, machineId: null,
      policy: templateBefore.policy, allowedCombos: templateBefore.allowedCombos,
      dailyLimitTokens: 5000, expiresAt: "2027-01-01T00:00:00.000Z",
    });
    expect(scopeOf(shadow.apiKeyId)).toEqual(["conn-1", "conn-2"]);
    expect(keyRow("tpl-a")).toEqual(templateBefore);
    expect(bindingRow()).toMatchObject({
      shadowApiKeyId: shadow.apiKeyId, templateApiKeyId: "tpl-a",
      lastGroups: JSON.stringify([groupA, unrelated].sort()), createdAt: new Date(NOW).toISOString(),
    });
    expect(bindingRow().fingerprint).toMatch(/^v1:[0-9a-f]{64}$/);

    expect(await resolve(principal({ tid: tid.toUpperCase(), oid: oid.toUpperCase(), groups: [groupA.toUpperCase()] }))).toEqual(shadow);
    expect(shadowCount()).toBe(1);
    expect(bindingCount()).toBe(1);
  });

  it("gives simultaneous first uses exactly one identity and no orphans", async () => {
    const results = await Promise.all(Array.from({ length: 8 }, () => resolve()));
    expect(new Set(results.map((r) => r.apiKeyId)).size).toBe(1);
    expect(new Set(results.map((r) => r.key)).size).toBe(1);
    expect(shadowCount()).toBe(1);
    expect(bindingCount()).toBe(1);
    expect(state.db.prepare("SELECT COUNT(*) AS n FROM apiKeys").get().n).toBe(3);
  });

  it("keeps an unscoped template unscoped and a null policy null", async () => {
    insertKey("tpl-open", { policy: null, allowedCombos: null, dailyLimitTokens: null, expiresAt: null });
    const shadow = await resolve(principal({ groups: [groupB] }), { config: config([{ groupId: groupB, apiKeyId: "tpl-open" }]) });
    expect(keyRow(shadow.apiKeyId)).toMatchObject({ policy: null, allowedCombos: null, dailyLimitTokens: null, expiresAt: null, isAdmin: 0 });
    expect(scopeOf(shadow.apiKeyId)).toEqual([]);
  });

  it.each([
    ["admin template", () => setKey("tpl-a", "isAdmin", 1), "ENTRA_TEMPLATE_ADMIN"],
    ["malformed admin flag", () => setKey("tpl-a", "isAdmin", "no"), "ENTRA_TEMPLATE_INVALID"],
    ["inactive template", () => setKey("tpl-a", "isActive", 0), "ENTRA_TEMPLATE_INACTIVE"],
    ["malformed active flag", () => setKey("tpl-a", "isActive", null), "ENTRA_TEMPLATE_INVALID"],
    ["expired template", () => setKey("tpl-a", "expiresAt", "2026-05-01T00:00:00.000Z"), "ENTRA_TEMPLATE_EXPIRED"],
    ["malformed expiry", () => setKey("tpl-a", "expiresAt", "someday"), "ENTRA_TEMPLATE_EXPIRED"],
    ["malformed policy JSON", () => setKey("tpl-a", "policy", "{not json"), "ENTRA_TEMPLATE_POLICY_INVALID"],
    ["malformed combos JSON", () => setKey("tpl-a", "allowedCombos", "[\"fast\""), "ENTRA_TEMPLATE_POLICY_INVALID"],
    ["static sentinel template", () => setKey("tpl-a", "key", "entra:static"), "ENTRA_TEMPLATE_INVALID"],
    ["missing template", () => state.db.prepare("DELETE FROM apiKeys WHERE id = 'tpl-a'").run(), "ENTRA_TEMPLATE_MISSING"],
  ])("denies a %s and creates nothing", async (_label, mutate, code) => {
    mutate();
    await expect(resolve()).rejects.toThrow(denied(code));
    expect(shadowCount()).toBe(0);
    expect(bindingCount()).toBe(0);
  });

  it("refuses another principal's shadow as a template", async () => {
    const shadow = await resolve();
    const other = "33333333-cccc-4ccc-8ccc-333333333333";
    const map = config([{ groupId: groupA, apiKeyId: shadow.apiKeyId }]);
    await expect(resolveEntraPrincipal(principal({ oid: other }), { config: map, now: NOW })).rejects.toThrow(denied("ENTRA_TEMPLATE_INVALID"));
    expect(shadowCount()).toBe(1);
  });

  it.each([
    ["unmapped groups", principal({ groups: [unrelated] }), "ENTRA_GROUP_UNMAPPED"],
    ["ambiguous groups", principal({ groups: [groupA, groupB] }), "ENTRA_GROUP_AMBIGUOUS"],
    ["group overage marker", principal({ hasgroups: true }), "ENTRA_GROUPS_OVERAGE"],
    ["claim names overage", principal({ _claim_names: { groups: "src1" } }), "ENTRA_GROUPS_OVERAGE"],
    ["too many groups", principal({ groups: Array.from({ length: 257 }, () => groupA) }), "ENTRA_GROUPS_OVERAGE"],
    ["malformed group", principal({ groups: [groupA, "admins"] }), "ENTRA_GROUPS_INVALID"],
    ["NUL group", principal({ groups: [`${groupA}\0`] }), "ENTRA_GROUPS_INVALID"],
    ["NUL oid", principal({ oid: `${oid.slice(0, 8)}\0${oid.slice(8)}` }), "ENTRA_PRINCIPAL_INVALID"],
    ["NUL tid", principal({ tid: `\0${tid}` }), "ENTRA_PRINCIPAL_INVALID"],
    ["malformed oid", principal({ oid: "not-a-guid" }), "ENTRA_PRINCIPAL_INVALID"],
    ["foreign tenant", principal({ tid: "99999999-aaaa-4aaa-8aaa-999999999999" }), "ENTRA_PRINCIPAL_INVALID"],
    ["missing principal", null, "ENTRA_PRINCIPAL_INVALID"],
  ])("denies %s", async (_label, input, code) => {
    await expect(resolve(input)).rejects.toThrow(denied(code));
    expect(shadowCount()).toBe(0);
    expect(bindingCount()).toBe(0);
  });

  it("denies malformed configuration, mappings and clocks", async () => {
    await expect(resolveEntraPrincipal(principal(), { config: null, now: NOW })).rejects.toThrow(denied("ENTRA_CONFIG_INVALID"));
    await expect(resolveEntraPrincipal(principal(), { config: { ...config(), tenantId: `${tid}\0` }, now: NOW })).rejects.toThrow(denied("ENTRA_CONFIG_INVALID"));
    await expect(resolveEntraPrincipal(principal(), { config: config([{ groupId: groupA, apiKeyId: "tpl\0-a" }]), now: NOW })).rejects.toThrow(denied("ENTRA_MAPPING_INVALID"));
    await expect(resolve(principal(), { now: Number.NaN })).rejects.toThrow(denied("ENTRA_CLOCK_INVALID"));
    expect(shadowCount()).toBe(0);
  });

  it("sanitizes storage faults to a generic 503", async () => {
    state.fail = true;
    const error = await resolve().catch((e) => e);
    expect(error).toEqual(denied("ENTRA_PRINCIPAL_UNAVAILABLE", 503));
    expect(JSON.stringify({ ...error, message: error.message })).not.toMatch(/secret|sk-raw|disk/);
  });
});

describe("admission rechecks", () => {
  it("denies when the mapping moves the principal to another template", async () => {
    await resolve();
    await expect(resolve(principal({ groups: [groupB] }))).rejects.toThrow(denied("ENTRA_POLICY_DRIFT"));
    // The latest signed groups are recorded for an operator re-provision.
    expect(bindingRow().lastGroups).toBe(JSON.stringify([groupB]));
    const remapped = config([{ groupId: groupA, apiKeyId: "tpl-b" }]);
    await expect(resolveEntraPrincipal(principal(), { config: remapped, now: NOW })).rejects.toThrow(denied("ENTRA_POLICY_DRIFT"));
    expect(shadowCount()).toBe(1);
  });

  it.each([
    ["template policy", () => setKey("tpl-a", "policy", JSON.stringify({ ...policyA, rpmLimit: 99 }))],
    ["template combos", () => setKey("tpl-a", "allowedCombos", JSON.stringify(["fast", "smart"]))],
    ["template daily limit", () => setKey("tpl-a", "dailyLimitTokens", 6000)],
    ["template provider scope", () => state.db.prepare("DELETE FROM apiKeyProviderConnections WHERE apiKeyId = 'tpl-a' AND connectionId = 'conn-2'").run()],
    ["deleted provider connection", () => state.db.prepare("DELETE FROM providerConnections WHERE id = 'conn-1'").run()],
    ["shadow policy", (id) => setKey(id, "policy", JSON.stringify({ ...policyA, rpmLimit: 1 }))],
    ["shadow provider scope", (id) => state.db.prepare("DELETE FROM apiKeyProviderConnections WHERE apiKeyId = ?").run(id)],
  ])("denies drift in %s", async (_label, mutate) => {
    const shadow = await resolve();
    mutate(shadow.apiKeyId);
    await expect(resolve()).rejects.toThrow(denied("ENTRA_POLICY_DRIFT"));
  });

  it.each([
    ["template disabled", () => setKey("tpl-a", "isActive", 0), "ENTRA_TEMPLATE_INACTIVE"],
    ["template expired", () => setKey("tpl-a", "expiresAt", "2026-05-01T00:00:00.000Z"), "ENTRA_TEMPLATE_EXPIRED"],
    ["template made admin", () => setKey("tpl-a", "isAdmin", 1), "ENTRA_TEMPLATE_ADMIN"],
    ["template deleted", () => state.db.prepare("DELETE FROM apiKeys WHERE id = 'tpl-a'").run(), "ENTRA_TEMPLATE_MISSING"],
    ["template malformed", () => setKey("tpl-a", "policy", "[["), "ENTRA_TEMPLATE_POLICY_INVALID"],
    ["shadow escalated to admin", (id) => setKey(id, "isAdmin", 1), "ENTRA_SHADOW_ADMIN"],
    ["shadow expired", (id) => setKey(id, "expiresAt", "2026-05-01T00:00:00.000Z"), "ENTRA_SHADOW_EXPIRED"],
    ["shadow given a static key", (id) => setKey(id, "key", "sk-static"), "ENTRA_SHADOW_INVALID"],
    ["binding fingerprint malformed", () => state.db.prepare("UPDATE entraPrincipals SET fingerprint = 'v2:x'").run(), "ENTRA_BINDING_INVALID"],
    ["binding groups malformed", () => state.db.prepare("UPDATE entraPrincipals SET lastGroups = '{'").run(), "ENTRA_BINDING_INVALID"],
  ])("denies when the %s", async (_label, mutate, code) => {
    const shadow = await resolve();
    mutate(shadow.apiKeyId);
    await expect(resolve()).rejects.toThrow(denied(code));
    expect(shadowCount()).toBe(1);
  });

  it("keeps a manually disabled shadow disabled and never reactivates it", async () => {
    const shadow = await resolve();
    setKey(shadow.apiKeyId, "isActive", 0);
    await expect(resolve()).rejects.toThrow(denied("ENTRA_SHADOW_DISABLED"));
    await expect(resolve()).rejects.toThrow(denied("ENTRA_SHADOW_DISABLED"));
    expect(keyRow(shadow.apiKeyId).isActive).toBe(0);
  });

  it("honors a shorter manual shadow expiry", async () => {
    const shadow = await resolve();
    setKey(shadow.apiKeyId, "expiresAt", "2026-07-01T00:00:00.000Z");
    expect(await resolve()).toEqual(shadow);
    await expect(resolve(principal(), { now: Date.parse("2026-07-02T00:00:00.000Z") })).rejects.toThrow(denied("ENTRA_SHADOW_EXPIRED"));
  });

  it("denies a deleted shadow through its tombstone and never recreates it", async () => {
    const shadow = await resolve();
    await apiKeys.deleteApiKey(shadow.apiKeyId);
    await expect(resolve()).rejects.toThrow(denied("ENTRA_SHADOW_MISSING"));
    await expect(reprovision()).rejects.toThrow(denied("ENTRA_SHADOW_MISSING"));
    expect(shadowCount()).toBe(0);
    expect(bindingRow().shadowApiKeyId).toBe(shadow.apiKeyId);
  });
});

describe("operator re-provision", () => {
  async function withUsage() {
    const shadow = await resolve();
    state.db.prepare("INSERT INTO apiKeyUsageTotals(apiKeyId, totalTokens, totalCost, totalRequests, unknownCostRequests, updatedAt) VALUES(?, 1234, 5.5, 7, 1, 'then')").run(shadow.apiKeyId);
    state.db.prepare("INSERT INTO usageHistory(timestamp, apiKeyId, promptTokens, completionTokens) VALUES('2026-05-31T00:00:00.000Z', ?, 10, 20)").run(shadow.apiKeyId);
    return shadow;
  }
  const usage = (id) => ({
    totals: state.db.prepare("SELECT * FROM apiKeyUsageTotals WHERE apiKeyId = ?").get(id),
    history: state.db.prepare("SELECT * FROM usageHistory WHERE apiKeyId = ?").all(id),
  });

  it("refreshes authority in place and keeps key, usage and creation", async () => {
    const shadow = await withUsage();
    const before = { row: keyRow(shadow.apiKeyId), usage: usage(shadow.apiKeyId) };
    const tighter = { ...policyA, rpmLimit: 3 };
    setKey("tpl-a", "policy", JSON.stringify(tighter));
    state.db.prepare("DELETE FROM apiKeyProviderConnections WHERE apiKeyId = 'tpl-a' AND connectionId = 'conn-2'").run();
    await expect(resolve()).rejects.toThrow(denied("ENTRA_POLICY_DRIFT"));

    expect(await reprovision()).toEqual(shadow);
    const after = keyRow(shadow.apiKeyId);
    expect(after).toEqual({ ...before.row, policy: JSON.stringify(tighter) });
    expect(scopeOf(shadow.apiKeyId)).toEqual(["conn-1"]);
    expect(usage(shadow.apiKeyId)).toEqual(before.usage);
    expect(await resolve()).toEqual(shadow);
    expect(shadowCount()).toBe(1);
  });

  it("follows the stored signed groups to the current template", async () => {
    const shadow = await withUsage();
    await expect(resolve(principal({ groups: [groupB] }))).rejects.toThrow(denied("ENTRA_POLICY_DRIFT"));
    expect(await reprovision()).toEqual(shadow);
    expect(keyRow(shadow.apiKeyId)).toMatchObject({ key: shadow.key, allowedCombos: JSON.stringify(["smart"]), dailyLimitTokens: 100 });
    expect(scopeOf(shadow.apiKeyId)).toEqual([]);
    expect(bindingRow().templateApiKeyId).toBe("tpl-b");
    expect(await resolve(principal({ groups: [groupB] }))).toEqual(shadow);
  });

  it("keeps a disabled shadow disabled and only ever shortens expiry", async () => {
    const shadow = await withUsage();
    setKey(shadow.apiKeyId, "isActive", 0);
    setKey(shadow.apiKeyId, "expiresAt", "2026-09-01T00:00:00.000Z");
    setKey("tpl-a", "expiresAt", "2028-01-01T00:00:00.000Z");
    await reprovision();
    expect(keyRow(shadow.apiKeyId)).toMatchObject({ isActive: 0, expiresAt: "2026-09-01T00:00:00.000Z", key: shadow.key });

    setKey("tpl-a", "expiresAt", "2026-08-01T00:00:00.000Z");
    await reprovision();
    expect(keyRow(shadow.apiKeyId)).toMatchObject({ isActive: 0, expiresAt: "2026-08-01T00:00:00.000Z" });
    await expect(resolve()).rejects.toThrow(denied("ENTRA_SHADOW_DISABLED"));
  });

  it("refuses an escalated shadow, invalid templates and missing bindings", async () => {
    const shadow = await withUsage();
    setKey(shadow.apiKeyId, "isAdmin", 1);
    await expect(reprovision()).rejects.toThrow(denied("ENTRA_SHADOW_ADMIN"));
    setKey(shadow.apiKeyId, "isAdmin", 0);

    setKey("tpl-a", "isAdmin", 1);
    const before = keyRow(shadow.apiKeyId);
    await expect(reprovision()).rejects.toThrow(denied("ENTRA_TEMPLATE_ADMIN"));
    expect(keyRow(shadow.apiKeyId)).toEqual(before);

    const stranger = "44444444-dddd-4ddd-8ddd-444444444444";
    await expect(reprovision({ tid, oid: stranger })).rejects.toThrow(denied("ENTRA_BINDING_MISSING"));
    await expect(reprovision({ tid, oid: `${oid}\0` })).rejects.toThrow(denied("ENTRA_PRINCIPAL_INVALID"));
    expect(shadowCount()).toBe(1);
    expect(bindingCount()).toBe(1);
  });
});

describe("expiry binding", () => {
  const ORIGINAL = "2027-01-01T00:00:00.000Z";
  const json = (value) => JSON.stringify(value);
  const setBinding = (column, value) => state.db.prepare(`UPDATE entraPrincipals SET ${column} = ?`).run(value);
  const usage = (id) => ({
    totals: state.db.prepare("SELECT * FROM apiKeyUsageTotals WHERE apiKeyId = ?").get(id),
    history: state.db.prepare("SELECT * FROM usageHistory WHERE apiKeyId = ?").all(id),
  });
  async function withUsage() {
    const shadow = await resolve();
    state.db.prepare("INSERT INTO apiKeyUsageTotals(apiKeyId, totalTokens, totalCost, totalRequests, unknownCostRequests, updatedAt) VALUES(?, 1234, 5.5, 7, 1, 'then')").run(shadow.apiKeyId);
    state.db.prepare("INSERT INTO usageHistory(timestamp, apiKeyId, promptTokens, completionTokens) VALUES('2026-05-31T00:00:00.000Z', ?, 10, 20)").run(shadow.apiKeyId);
    return shadow;
  }

  it("records the full template fingerprint, expiry baseline and ceiling on provision", async () => {
    await resolve();
    const binding = bindingRow();
    expect(binding).toMatchObject({ templateExpiresAt: json(ORIGINAL), shadowExpiresAtCeiling: json(ORIGINAL) });
    expect(binding.templateFingerprint).toMatch(/^v1:[0-9a-f]{64}$/);
    expect(binding.templateFingerprint).not.toBe(binding.fingerprint);

    insertKey("tpl-open", { policy: null, allowedCombos: null, dailyLimitTokens: null, expiresAt: null });
    const open = config([{ groupId: groupB, apiKeyId: "tpl-open" }]);
    const other = { tid, oid: "55555555-eeee-4eee-8eee-555555555555", groups: [groupB] };
    await resolveEntraPrincipal(other, { config: open, now: NOW });
    expect(state.db.prepare("SELECT templateExpiresAt, shadowExpiresAtCeiling FROM entraPrincipals WHERE oid = ?").get(other.oid))
      .toEqual({ templateExpiresAt: "null", shadowExpiresAtCeiling: "null" });
  });

  it.each([
    ["extended", "2028-01-01T00:00:00.000Z"],
    ["shortened", "2026-12-01T00:00:00.000Z"],
    ["removed", null],
  ])("denies template expiry drift when it is %s", async (_label, value) => {
    const shadow = await resolve();
    setKey("tpl-a", "expiresAt", value);
    await expect(resolve()).rejects.toThrow(denied("ENTRA_POLICY_DRIFT"));
    expect(keyRow(shadow.apiKeyId).expiresAt).toBe(ORIGINAL);
    expect(bindingRow()).toMatchObject({ templateExpiresAt: json(ORIGINAL), shadowExpiresAtCeiling: json(ORIGINAL) });
  });

  it.each([
    ["extended", "2028-01-01T00:00:00.000Z"],
    ["removed", null],
  ])("denies a shadow expiry %s past the ceiling", async (_label, value) => {
    const shadow = await resolve();
    setKey(shadow.apiKeyId, "expiresAt", value);
    await expect(resolve()).rejects.toThrow(denied("ENTRA_POLICY_DRIFT"));
    await expect(resolve()).rejects.toThrow(denied("ENTRA_POLICY_DRIFT"));
    expect(bindingRow().shadowExpiresAtCeiling).toBe(json(ORIGINAL));
  });

  it("persists a shortening, then denies a later extension even below the original", async () => {
    const shadow = await resolve();
    setKey(shadow.apiKeyId, "expiresAt", "2026-09-01T00:00:00.000Z");
    expect(await resolve()).toEqual(shadow);
    expect(bindingRow()).toMatchObject({ shadowExpiresAtCeiling: json("2026-09-01T00:00:00.000Z"), templateExpiresAt: json(ORIGINAL) });

    setKey(shadow.apiKeyId, "expiresAt", "2026-10-01T00:00:00.000Z");
    await expect(resolve()).rejects.toThrow(denied("ENTRA_POLICY_DRIFT"));
    setKey(shadow.apiKeyId, "expiresAt", null);
    await expect(resolve()).rejects.toThrow(denied("ENTRA_POLICY_DRIFT"));
    // Equality with the ceiling is accepted; one millisecond later is not.
    setKey(shadow.apiKeyId, "expiresAt", "2026-09-01T00:00:00.001Z");
    await expect(resolve()).rejects.toThrow(denied("ENTRA_POLICY_DRIFT"));
    setKey(shadow.apiKeyId, "expiresAt", "2026-09-01T00:00:00.000Z");
    expect(await resolve()).toEqual(shadow);
    expect(bindingRow().shadowExpiresAtCeiling).toBe(json("2026-09-01T00:00:00.000Z"));
  });

  it("persists a shortening even when admission is then denied", async () => {
    const shadow = await resolve();
    setKey(shadow.apiKeyId, "expiresAt", "2026-08-01T00:00:00.000Z");
    setKey("tpl-a", "dailyLimitTokens", 6000);
    await expect(resolve()).rejects.toThrow(denied("ENTRA_POLICY_DRIFT"));
    expect(bindingRow().shadowExpiresAtCeiling).toBe(json("2026-08-01T00:00:00.000Z"));

    setKey(shadow.apiKeyId, "expiresAt", "2026-05-01T00:00:00.000Z");
    setKey(shadow.apiKeyId, "isActive", 0);
    await expect(resolve()).rejects.toThrow(denied("ENTRA_SHADOW_DISABLED"));
    expect(bindingRow().shadowExpiresAtCeiling).toBe(json("2026-05-01T00:00:00.000Z"));
    setKey(shadow.apiKeyId, "isActive", 1);
    setKey("tpl-a", "dailyLimitTokens", 5000);
    await expect(resolve()).rejects.toThrow(denied("ENTRA_SHADOW_EXPIRED"));
    setKey(shadow.apiKeyId, "expiresAt", ORIGINAL);
    await expect(resolve()).rejects.toThrow(denied("ENTRA_POLICY_DRIFT"));
  });

  it.each([
    ["malformed shadow expiry", (id) => setKey(id, "expiresAt", "someday"), "ENTRA_SHADOW_INVALID"],
    ["non-canonical shadow expiry", (id) => setKey(id, "expiresAt", "2026-09-01T00:00:00Z"), "ENTRA_SHADOW_INVALID"],
    ["numeric shadow expiry", (id) => setKey(id, "expiresAt", 1798761600000), "ENTRA_SHADOW_INVALID"],
    ["malformed template fingerprint", () => setBinding("templateFingerprint", "v2:x"), "ENTRA_BINDING_INVALID"],
    ["malformed baseline JSON", () => setBinding("templateExpiresAt", "{"), "ENTRA_BINDING_INVALID"],
    ["empty baseline", () => setBinding("templateExpiresAt", ""), "ENTRA_BINDING_INVALID"],
    ["malformed ceiling", () => setBinding("shadowExpiresAtCeiling", json("someday")), "ENTRA_BINDING_INVALID"],
    ["non-canonical ceiling", () => setBinding("shadowExpiresAtCeiling", json("2027-01-01T00:00:00Z")), "ENTRA_BINDING_INVALID"],
    ["raw ceiling text", () => setBinding("shadowExpiresAtCeiling", ORIGINAL), "ENTRA_BINDING_INVALID"],
    ["unlimited ceiling over a dated baseline", () => setBinding("shadowExpiresAtCeiling", "null"), "ENTRA_BINDING_INVALID"],
    ["ceiling later than baseline", () => setBinding("shadowExpiresAtCeiling", json("2028-01-01T00:00:00.000Z")), "ENTRA_BINDING_INVALID"],
  ])("fails closed on a %s", async (_label, mutate, code) => {
    const shadow = await resolve();
    const before = keyRow(shadow.apiKeyId);
    mutate(shadow.apiKeyId);
    await expect(resolve()).rejects.toThrow(denied(code));
    await expect(reprovision()).rejects.toThrow(denied(code));
    expect(keyRow(shadow.apiKeyId)).toMatchObject({ isActive: before.isActive, policy: before.policy, key: shadow.key });
  });

  it("denies a binding stored without expiry columns instead of reading it as unlimited", async () => {
    const shadow = await resolve();
    const legacy = { ...TABLES.entraPrincipals, columns: { ...TABLES.entraPrincipals.columns } };
    for (const column of ["templateFingerprint", "templateExpiresAt", "shadowExpiresAtCeiling"]) delete legacy.columns[column];
    const row = bindingRow();
    state.db.exec("DROP TABLE entraPrincipals");
    state.db.exec(buildCreateTableSql("entraPrincipals", legacy));
    state.db.prepare("INSERT INTO entraPrincipals(tid, oid, shadowApiKeyId, templateApiKeyId, fingerprint, lastGroups, createdAt, updatedAt) VALUES(?, ?, ?, ?, ?, ?, ?, ?)")
      .run(row.tid, row.oid, row.shadowApiKeyId, row.templateApiKeyId, row.fingerprint, row.lastGroups, row.createdAt, row.updatedAt);
    await expect(resolve()).rejects.toThrow(denied("ENTRA_BINDING_INVALID"));
    await expect(reprovision()).rejects.toThrow(denied("ENTRA_BINDING_INVALID"));
    expect(keyRow(shadow.apiKeyId).expiresAt).toBe(ORIGINAL);
    const fresh = await resolve(principal({ oid: "66666666-ffff-4fff-8fff-666666666666" })).catch((e) => e);
    expect(fresh).toEqual(denied("ENTRA_PRINCIPAL_UNAVAILABLE", 503));
    expect(shadowCount()).toBe(1);
  });

  it("re-provisions in place keeping a shortened ceiling and every counter", async () => {
    const shadow = await withUsage();
    setKey(shadow.apiKeyId, "expiresAt", "2026-09-01T00:00:00.000Z");
    expect(await resolve()).toEqual(shadow);
    setKey(shadow.apiKeyId, "expiresAt", "2026-12-01T00:00:00.000Z");
    setKey("tpl-a", "expiresAt", "2028-01-01T00:00:00.000Z");
    await expect(resolve()).rejects.toThrow(denied("ENTRA_POLICY_DRIFT"));
    const before = { row: keyRow(shadow.apiKeyId), usage: usage(shadow.apiKeyId) };

    expect(await reprovision()).toEqual(shadow);
    expect(keyRow(shadow.apiKeyId)).toEqual({ ...before.row, expiresAt: "2026-09-01T00:00:00.000Z" });
    expect(usage(shadow.apiKeyId)).toEqual(before.usage);
    expect(bindingRow()).toMatchObject({
      shadowApiKeyId: shadow.apiKeyId,
      templateExpiresAt: json("2028-01-01T00:00:00.000Z"),
      shadowExpiresAtCeiling: json("2026-09-01T00:00:00.000Z"),
    });
    expect(await resolve()).toEqual(shadow);

    setKey("tpl-a", "expiresAt", "2026-08-01T00:00:00.000Z");
    await expect(resolve()).rejects.toThrow(denied("ENTRA_POLICY_DRIFT"));
    expect(await reprovision()).toEqual(shadow);
    expect(keyRow(shadow.apiKeyId).expiresAt).toBe("2026-08-01T00:00:00.000Z");
    expect(bindingRow()).toMatchObject({
      templateExpiresAt: json("2026-08-01T00:00:00.000Z"),
      shadowExpiresAtCeiling: json("2026-08-01T00:00:00.000Z"),
    });
    expect(await resolve()).toEqual(shadow);
    expect(shadowCount()).toBe(1);
  });

  it("keeps a shadow whose ceiling already expired expired after re-provision", async () => {
    const shadow = await withUsage();
    setKey(shadow.apiKeyId, "expiresAt", "2026-05-01T00:00:00.000Z");
    await expect(resolve()).rejects.toThrow(denied("ENTRA_SHADOW_EXPIRED"));
    setKey(shadow.apiKeyId, "expiresAt", ORIGINAL);
    setKey(shadow.apiKeyId, "isActive", 0);
    const before = { usage: usage(shadow.apiKeyId) };

    expect(await reprovision()).toEqual(shadow);
    expect(keyRow(shadow.apiKeyId)).toMatchObject({ isActive: 0, key: shadow.key, expiresAt: "2026-05-01T00:00:00.000Z" });
    expect(bindingRow().shadowExpiresAtCeiling).toBe(json("2026-05-01T00:00:00.000Z"));
    expect(usage(shadow.apiKeyId)).toEqual(before.usage);
    await expect(resolve()).rejects.toThrow(denied("ENTRA_SHADOW_DISABLED"));
    setKey(shadow.apiKeyId, "isActive", 1);
    await expect(resolve()).rejects.toThrow(denied("ENTRA_SHADOW_EXPIRED"));
    expect(shadowCount()).toBe(1);
  });
});

describe("apiKeysRepo shadow guard", () => {
  it("never validates the sentinel, including a NUL-obfuscated alias", async () => {
    const shadow = await resolve();
    const obfuscated = `en\0tra:${shadow.key.slice("entra:".length)}`;
    expect(await apiKeys.validateApiKey(shadow.key, NOW)).toBe(false);
    expect(await apiKeys.validateApiKey(obfuscated, NOW)).toBe(false);
    expect(await apiKeys.validateApiKey(`${shadow.key}\0`, NOW)).toBe(false);
    expect(await apiKeys.validateApiKey("sk-tpl-a-secret", NOW)).toBe(true);
    expect(await apiKeys.validateApiKey("sk-tpl-a\0-secret", NOW)).toBe(true);
    expect(apiKeys.isEntraShadowKey("sk-tpl-a-secret")).toBe(false);
    expect(keyRow("tpl-a").key).toBe("sk-tpl-a-secret");
  });

  it("still resolves the sentinel by key for downstream policy", async () => {
    const shadow = await resolve();
    expect(await apiKeys.getApiKeyByKey(shadow.key)).toMatchObject({ id: shadow.apiKeyId, key: shadow.key, isAdmin: false, isActive: true, allowedCombos: ["fast"], dailyLimitTokens: 5000, policy: policyA });
  });

  it("refuses to rotate a shadow into a static key but rotates ordinary keys", async () => {
    const shadow = await resolve();
    expect(await apiKeys.rotateApiKey(shadow.apiKeyId, "machine")).toEqual({ status: "not_found" });
    expect(keyRow(shadow.apiKeyId).key).toBe(shadow.key);

    // A bound shadow whose sentinel was rewritten is still not rotatable.
    setKey(shadow.apiKeyId, "key", "sk-rewritten");
    expect(await apiKeys.rotateApiKey(shadow.apiKeyId, "machine")).toEqual({ status: "not_found" });
    expect(keyRow(shadow.apiKeyId).key).toBe("sk-rewritten");

    vi.stubEnv("API_KEY_SECRET", "synthetic-test-only-secret");
    const rotated = await apiKeys.rotateApiKey("tpl-b", "machine");
    expect(rotated.status).toBe("rotated");
    expect(rotated.key.id).toBe("tpl-b");
    expect(rotated.key.key).not.toBe("sk-tpl-b-secret");
  });
});

describe("batch revalidation of local authority", () => {
  const json = (value) => JSON.stringify(value);
  const revalidate = (id, options = {}) => revalidateEntraPrincipalKey(id, { config: config(), now: NOW, ...options });
  const tables = () => ["apiKeys", "apiKeyProviderConnections", "apiKeyUsageTotals", "usageHistory", "entraPrincipals"]
    .map((name) => state.db.prepare(`SELECT * FROM ${name}`).all());

  it("re-admits an unchanged shadow without writing, provisioning or touching counters", async () => {
    const shadow = await resolve();
    state.db.prepare("INSERT INTO apiKeyUsageTotals(apiKeyId, totalTokens, totalCost, totalRequests, unknownCostRequests, updatedAt) VALUES(?, 9, 1, 2, 0, 'then')").run(shadow.apiKeyId);
    const before = tables();
    expect(await revalidate(shadow.apiKeyId)).toEqual(shadow);
    expect(await revalidate(shadow.apiKeyId)).toEqual(shadow);
    expect(tables()).toEqual(before);
  });

  it.each([
    ["template disabled", () => setKey("tpl-a", "isActive", 0), "ENTRA_TEMPLATE_INACTIVE"],
    ["template deleted", () => state.db.prepare("DELETE FROM apiKeys WHERE id = 'tpl-a'").run(), "ENTRA_TEMPLATE_MISSING"],
    ["template promoted to admin", () => setKey("tpl-a", "isAdmin", 1), "ENTRA_TEMPLATE_ADMIN"],
    ["template expired", () => setKey("tpl-a", "expiresAt", "2026-05-01T00:00:00.000Z"), "ENTRA_TEMPLATE_EXPIRED"],
    ["template models drift", () => setKey("tpl-a", "policy", JSON.stringify({ ...policyA, allowedModels: ["openai/gpt-b"] })), "ENTRA_POLICY_DRIFT"],
    ["template policy drift", () => setKey("tpl-a", "policy", JSON.stringify({ ...policyA, rpmLimit: 99 })), "ENTRA_POLICY_DRIFT"],
    ["template combos drift", () => setKey("tpl-a", "allowedCombos", JSON.stringify(["fast", "smart"])), "ENTRA_POLICY_DRIFT"],
    ["template budget drift", () => setKey("tpl-a", "dailyLimitTokens", 6000), "ENTRA_POLICY_DRIFT"],
    ["template provider scope drift", () => state.db.prepare("DELETE FROM apiKeyProviderConnections WHERE apiKeyId = 'tpl-a' AND connectionId = 'conn-2'").run(), "ENTRA_POLICY_DRIFT"],
    ["template expiry drift", () => setKey("tpl-a", "expiresAt", "2028-01-01T00:00:00.000Z"), "ENTRA_POLICY_DRIFT"],
    ["shadow policy drift", (id) => setKey(id, "policy", JSON.stringify({ ...policyA, rpmLimit: 1 })), "ENTRA_POLICY_DRIFT"],
    ["shadow provider scope drift", (id) => state.db.prepare("INSERT INTO apiKeyProviderConnections(apiKeyId, connectionId) VALUES(?, 'conn-9')").run(id), "ENTRA_POLICY_DRIFT"],
    ["shadow manually disabled", (id) => setKey(id, "isActive", 0), "ENTRA_SHADOW_DISABLED"],
    ["shadow escalated to admin", (id) => setKey(id, "isAdmin", 1), "ENTRA_SHADOW_ADMIN"],
    ["shadow deleted", (id) => state.db.prepare("DELETE FROM apiKeys WHERE id = ?").run(id), "ENTRA_SHADOW_MISSING"],
    ["binding deleted", () => state.db.prepare("DELETE FROM entraPrincipals").run(), "ENTRA_BINDING_MISSING"],
    ["binding groups malformed", () => state.db.prepare("UPDATE entraPrincipals SET lastGroups = '{'").run(), "ENTRA_BINDING_INVALID"],
  ])("denies when the %s, never repairing or recreating", async (_label, mutate, code) => {
    const shadow = await resolve();
    state.db.pragma("foreign_keys = OFF");
    mutate(shadow.apiKeyId);
    const before = tables();
    await expect(revalidate(shadow.apiKeyId)).rejects.toThrow(denied(code));
    expect(tables()).toEqual(before);
  });

  it.each([
    ["mapping removed", [{ groupId: groupB, apiKeyId: "tpl-b" }], "ENTRA_GROUP_UNMAPPED"],
    ["group remapped to another template", [{ groupId: groupA, apiKeyId: "tpl-b" }], "ENTRA_POLICY_DRIFT"],
    ["mapping ambiguous", [{ groupId: groupA, apiKeyId: "tpl-a" }, { groupId: unrelated, apiKeyId: "tpl-b" }], "ENTRA_GROUP_AMBIGUOUS"],
  ])("denies when the %s, from the last verified groups", async (_label, mappings, code) => {
    const shadow = await resolve();
    const before = tables();
    await expect(revalidate(shadow.apiKeyId, { config: config(mappings) })).rejects.toThrow(denied(code));
    expect(tables()).toEqual(before);
    expect(await revalidate(shadow.apiKeyId)).toEqual(shadow);
  });

  it("follows the groups last recorded by a verified admission, without updating them itself", async () => {
    const shadow = await resolve();
    await expect(resolve(principal({ groups: [groupB] }))).rejects.toThrow(denied("ENTRA_POLICY_DRIFT"));
    await expect(revalidate(shadow.apiKeyId)).rejects.toThrow(denied("ENTRA_POLICY_DRIFT"));
    expect(bindingRow().lastGroups).toBe(JSON.stringify([groupB]));
  });

  it("denies the old tenant's binding after a tenant switch", async () => {
    const shadow = await resolve();
    const switched = { ...config(), tenantId: "99999999-aaaa-4aaa-8aaa-999999999999" };
    await expect(revalidate(shadow.apiKeyId, { config: switched })).rejects.toThrow(denied("ENTRA_PRINCIPAL_INVALID"));
    expect(bindingCount()).toBe(1);
  });

  it("lowers the ceiling monotonically, even when a later check denies", async () => {
    const shadow = await resolve();
    setKey(shadow.apiKeyId, "expiresAt", "2026-09-01T00:00:00.000Z");
    expect(await revalidate(shadow.apiKeyId)).toEqual(shadow);
    expect(bindingRow().shadowExpiresAtCeiling).toBe(json("2026-09-01T00:00:00.000Z"));
    setKey(shadow.apiKeyId, "expiresAt", "2026-10-01T00:00:00.000Z");
    await expect(revalidate(shadow.apiKeyId)).rejects.toThrow(denied("ENTRA_POLICY_DRIFT"));
    setKey(shadow.apiKeyId, "expiresAt", null);
    await expect(revalidate(shadow.apiKeyId)).rejects.toThrow(denied("ENTRA_POLICY_DRIFT"));

    setKey(shadow.apiKeyId, "expiresAt", "2026-08-01T00:00:00.000Z");
    setKey("tpl-a", "dailyLimitTokens", 6000);
    await expect(revalidate(shadow.apiKeyId)).rejects.toThrow(denied("ENTRA_POLICY_DRIFT"));
    expect(bindingRow().shadowExpiresAtCeiling).toBe(json("2026-08-01T00:00:00.000Z"));
    setKey("tpl-a", "dailyLimitTokens", 5000);
    setKey(shadow.apiKeyId, "expiresAt", "2026-09-01T00:00:00.000Z");
    await expect(revalidate(shadow.apiKeyId)).rejects.toThrow(denied("ENTRA_POLICY_DRIFT"));
    expect(bindingRow().shadowExpiresAtCeiling).toBe(json("2026-08-01T00:00:00.000Z"));

    // An expired shadow stays expired: the shorter ceiling is the only write.
    setKey(shadow.apiKeyId, "expiresAt", "2026-05-01T00:00:00.000Z");
    await expect(revalidate(shadow.apiKeyId)).rejects.toThrow(denied("ENTRA_SHADOW_EXPIRED"));
    expect(bindingRow().shadowExpiresAtCeiling).toBe(json("2026-05-01T00:00:00.000Z"));
    setKey(shadow.apiKeyId, "expiresAt", "2026-08-01T00:00:00.000Z");
    await expect(revalidate(shadow.apiKeyId)).rejects.toThrow(denied("ENTRA_POLICY_DRIFT"));
    expect(keyRow(shadow.apiKeyId).isActive).toBe(1);
  });

  it("refuses non-shadow rows, malformed ids, configs and clocks", async () => {
    const shadow = await resolve();
    for (const id of ["tpl-a", "unknown", "", " ", `${shadow.apiKeyId}\0`, null, 7]) {
      await expect(revalidate(id)).rejects.toThrow(expect.objectContaining({ status: 403 }));
    }
    await expect(revalidate(shadow.apiKeyId, { config: null })).rejects.toThrow(denied("ENTRA_CONFIG_INVALID"));
    await expect(revalidate(shadow.apiKeyId, { config: { ...config(), tenantId: "common" } })).rejects.toThrow(denied("ENTRA_CONFIG_INVALID"));
    await expect(revalidate(shadow.apiKeyId, { now: Number.NaN })).rejects.toThrow(denied("ENTRA_CLOCK_INVALID"));
    expect(shadowCount()).toBe(1);
  });

  it("sanitizes storage faults to a generic 503", async () => {
    const shadow = await resolve();
    state.fail = true;
    const error = await revalidate(shadow.apiKeyId).catch((caught) => caught);
    expect(error).toMatchObject({ code: "ENTRA_PRINCIPAL_UNAVAILABLE", status: 503 });
    expect(String(error.message)).not.toMatch(/secret|disk|sk-/);
  });
});
