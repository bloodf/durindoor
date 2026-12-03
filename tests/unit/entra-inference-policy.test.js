import { describe, expect, it } from "vitest";
import { sameEntraPolicyFingerprint, selectEntraTemplateId, snapshotEntraPolicy } from "../../src/lib/entra/policyProjection.js";

const groupA = "aaaaaaaa-1111-1111-1111-111111111111";
const groupB = "bbbbbbbb-2222-2222-2222-222222222222";
const unrelated = "cccccccc-3333-3333-3333-333333333333";
const mappings = [{ groupId: groupA, apiKeyId: "template-a" }, { groupId: groupB, apiKeyId: "template-b" }];

const policy = {
  allowedModels: ["openai/gpt-a", "anthropic/claude-b"],
  allowAutoCombos: false,
  maxTokens: 1000,
  maxCostUsd: 2.5,
  rpmLimit: 10,
  monthlyBudget: 20,
  modelAccess: { mode: "allow", patterns: ["openai/*", "anthropic/*"], window: "night" },
  schedule: { timezone: "UTC", windows: [{ from: 1 }, { from: 2 }] },
  futureLimit: 7,
};

const row = (overrides = {}) => ({
  id: "template-a",
  key: "sk-secret-value",
  name: "Template",
  policy: JSON.stringify(policy),
  allowedCombos: JSON.stringify(["fast", "smart"]),
  dailyLimitTokens: 500,
  expiresAt: "2030-01-01T00:00:00.000Z",
  ...overrides,
});
const snapshot = (overrides, scope = ["conn-1", "conn-2"]) => snapshotEntraPolicy(row(overrides), scope);
const withPolicy = (changes) => snapshot({ policy: JSON.stringify({ ...policy, ...changes }) });
const denial = (code) => expect.objectContaining({ name: "EntraPolicyError", code, status: 403, message: "Entra inference authorization denied" });

describe("selectEntraTemplateId", () => {
  it("matches GUIDs case-insensitively and ignores unrelated signed groups", () => {
    expect(selectEntraTemplateId([unrelated, groupA.toUpperCase()], mappings)).toBe("template-a");
    expect(selectEntraTemplateId([groupB], [{ groupId: groupB.toUpperCase(), apiKeyId: "template-b" }])).toBe("template-b");
  });

  it("accepts several groups that map to one distinct template", () => {
    const shared = [{ groupId: groupA, apiKeyId: "one" }, { groupId: groupB, apiKeyId: "one" }];
    expect(selectEntraTemplateId([groupA, groupB, groupA], shared)).toBe("one");
  });

  it("denies zero and ambiguous matches", () => {
    for (const [groups, map] of [[[], mappings], [[unrelated], mappings], [[groupA], []]]) {
      expect(() => selectEntraTemplateId(groups, map)).toThrow(denial("ENTRA_GROUP_UNMAPPED"));
    }
    expect(() => selectEntraTemplateId([groupA, groupB], mappings)).toThrow(denial("ENTRA_GROUP_AMBIGUOUS"));
  });

  it("denies malformed groups and mappings even beside a valid match", () => {
    for (const groups of [undefined, null, groupA, { 0: groupA }, [groupA, "admins"], [groupA, 7], new Array(1)]) {
      expect(() => selectEntraTemplateId(groups, mappings)).toThrow(denial("ENTRA_GROUPS_INVALID"));
    }
    const bad = [null, "x", { groupId: "bad", apiKeyId: "x" }, { groupId: unrelated }, { groupId: unrelated, apiKeyId: " " }, { groupId: unrelated, apiKeyId: 3 }];
    for (const entry of bad) {
      expect(() => selectEntraTemplateId([groupA], [...mappings, entry])).toThrow(denial("ENTRA_MAPPING_INVALID"));
    }
    expect(() => selectEntraTemplateId([groupA], undefined)).toThrow(denial("ENTRA_MAPPING_INVALID"));
  });
});

describe("snapshotEntraPolicy", () => {
  it("preserves every stored policy field and returns only authority", () => {
    const result = snapshot();
    expect(Object.keys(result)).toEqual(["policy", "allowedCombos", "dailyLimitTokens", "expiresAt", "providerConnectionIds", "fingerprint"]);
    expect(result.policy).toEqual(policy);
    expect(result.allowedCombos).toEqual(["fast", "smart"]);
    expect(result.dailyLimitTokens).toBe(500);
    expect(result.fingerprint).toMatch(/^v1:[0-9a-f]{64}$/);
    expect(JSON.stringify(result)).not.toMatch(/sk-secret-value|template-a|Template/);
    expect(snapshot({ id: "other", key: "sk-other", name: "Other" }).fingerprint).toBe(result.fingerprint);
  });

  it("keeps SQL NULL semantics without inventing restrictions", () => {
    const result = snapshotEntraPolicy({ policy: null, allowedCombos: null, dailyLimitTokens: null, expiresAt: null }, []);
    expect(result).toMatchObject({ policy: null, allowedCombos: [], dailyLimitTokens: null, expiresAt: null, providerConnectionIds: [] });
    expect(snapshot({ policy: "{}" }).policy).toEqual({});
    expect(snapshot({ policy: "{}" }).fingerprint).not.toBe(snapshot({ policy: null }).fingerprint);
    expect(snapshot({ dailyLimitTokens: 0 }).dailyLimitTokens).toBe(0);
    expect(snapshot({ dailyLimitTokens: 0 }).fingerprint).not.toBe(snapshot({ dailyLimitTokens: null }).fingerprint);
  });

  it("accepts null-prototype driver rows and expired history", () => {
    const driverRow = Object.assign(Object.create(null), row({ expiresAt: "2000-01-01T00:00:00Z" }));
    expect(snapshotEntraPolicy(driverRow, []).expiresAt).toBe("2000-01-01T00:00:00.000Z");
  });

  it("does not mutate inputs and sorts a unique provider scope", () => {
    const input = Object.freeze(row());
    const scope = Object.freeze(["conn-2", "conn-1", "conn-2"]);
    expect(snapshotEntraPolicy(input, scope).providerConnectionIds).toEqual(["conn-1", "conn-2"]);
    expect(input).toEqual(row());
    expect(scope).toEqual(["conn-2", "conn-1", "conn-2"]);
  });

  it("is stable across key order, set order, scope order and equivalent spellings", () => {
    const reversed = Object.fromEntries(Object.entries(policy).reverse());
    const equivalent = snapshot({
      policy: JSON.stringify({
        ...reversed,
        allowedModels: ["anthropic/claude-b", "openai/gpt-a", "openai/gpt-a"],
        modelAccess: { window: "night", patterns: ["anthropic/*", "openai/*"], mode: "allow" },
        maxTokens: "1000",
        tpmLimit: 0,
      }),
      allowedCombos: JSON.stringify(["smart", "fast", "fast"]),
      expiresAt: "2029-12-31T21:00:00-03:00",
    }, ["conn-2", "conn-1"]);
    expect(sameEntraPolicyFingerprint(equivalent.fingerprint, snapshot().fingerprint)).toBe(true);
  });

  it.each([
    ["added model", () => withPolicy({ allowedModels: [...policy.allowedModels, "x/y"] })],
    ["model access mode", () => withPolicy({ modelAccess: { ...policy.modelAccess, mode: "deny" } })],
    ["model access pattern", () => withPolicy({ modelAccess: { ...policy.modelAccess, patterns: ["openai/*"] } })],
    ["unknown model access field", () => withPolicy({ modelAccess: { ...policy.modelAccess, window: "day" } })],
    ["auto combos", () => withPolicy({ allowAutoCombos: true })],
    ["token budget", () => withPolicy({ maxTokens: 1001 })],
    ["cost budget", () => withPolicy({ maxCostUsd: 3 })],
    ["windowed limit", () => withPolicy({ rpmLimit: 11 })],
    ["removed limit", () => withPolicy({ monthlyBudget: null })],
    ["unknown limit", () => withPolicy({ futureLimit: 8 })],
    ["schedule", () => withPolicy({ schedule: { ...policy.schedule, timezone: "Europe/Paris" } })],
    ["unknown array order", () => withPolicy({ schedule: { ...policy.schedule, windows: [{ from: 2 }, { from: 1 }] } })],
    ["cleared policy", () => snapshot({ policy: null })],
    ["combos", () => snapshot({ allowedCombos: JSON.stringify(["fast"]) })],
    ["cleared combos", () => snapshot({ allowedCombos: "[]" })],
    ["daily limit", () => snapshot({ dailyLimitTokens: 501 })],
    ["expiry", () => snapshot({ expiresAt: "2030-01-01T00:00:00.001Z" })],
    ["cleared expiry", () => snapshot({ expiresAt: null })],
    ["narrowed scope", () => snapshot({}, ["conn-1"])],
    ["replaced scope", () => snapshot({}, ["conn-1", "conn-3"])],
    ["deleted scope", () => snapshot({}, [])],
  ])("detects drift: %s", (_name, changed) => {
    expect(sameEntraPolicyFingerprint(changed().fingerprint, snapshot().fingerprint)).toBe(false);
  });

  it("detects a cascade deletion of the last provider binding", () => {
    const bound = snapshot({}, ["conn-1"]);
    const unbound = snapshot({}, []);
    expect(unbound.providerConnectionIds).toEqual([]);
    expect(sameEntraPolicyFingerprint(bound.fingerprint, unbound.fingerprint)).toBe(false);
  });

  it.each([
    ["policy text", { policy: "{not json" }],
    ["empty policy text", { policy: "" }],
    ["JSON null policy", { policy: "null" }],
    ["array policy", { policy: "[]" }],
    ["string policy", { policy: '"open"' }],
    ["pre-parsed policy", { policy: { maxTokens: 1 } }],
    ["bad allowlist", { policy: '{"allowedModels":"openai/x"}' }],
    ["bad budget", { policy: '{"maxTokens":"many"}' }],
    ["negative budget", { policy: '{"maxCostUsd":-1}' }],
    ["boolean limit", { policy: '{"rpmLimit":false}' }],
    ["array limit", { policy: '{"dailyBudget":[]}' }],
    ["blank limit", { policy: '{"tpmLimit":"  "}' }],
    ["bad model access", { policy: '{"modelAccess":{"mode":"some"}}' }],
    ["bad token saver", { policy: '{"tokenSaver":{"enabled":true}}' }],
    ["NaN literal", { policy: '{"futureLimit":NaN}' }],
    ["overflow number", { policy: '{"futureLimit":1e400}' }],
    ["unsafe integer", { policy: '{"futureLimit":9007199254740993}' }],
    ["__proto__ key", { policy: '{"__proto__":{"allowedModels":[]}}' }],
    ["nested constructor key", { policy: '{"schedule":[{"constructor":1}]}' }],
    ["prototype key", { policy: '{"schedule":{"prototype":1}}' }],
    ["excessive nesting", { policy: `{"deep":${"[".repeat(40)}${"]".repeat(40)}}` }],
    ["combo text", { allowedCombos: "fast" }],
    ["empty combo text", { allowedCombos: "" }],
    ["JSON null combos", { allowedCombos: "null" }],
    ["object combos", { allowedCombos: "{}" }],
    ["non-string combo", { allowedCombos: "[1]" }],
    ["pre-parsed combos", { allowedCombos: [] }],
    ["negative daily limit", { dailyLimitTokens: -1 }],
    ["fractional daily limit", { dailyLimitTokens: 1.5 }],
    ["NaN daily limit", { dailyLimitTokens: Number.NaN }],
    ["text daily limit", { dailyLimitTokens: "5" }],
    ["unsafe daily limit", { dailyLimitTokens: 2 ** 53 }],
    ["relative expiry", { expiresAt: "tomorrow" }],
    ["zoneless expiry", { expiresAt: "2030-01-01T00:00:00" }],
    ["impossible expiry", { expiresAt: "2030-02-30T00:00:00Z" }],
    ["numeric expiry", { expiresAt: 1900000000000 }],
  ])("denies malformed storage: %s", (_name, overrides) => {
    expect(() => snapshot(overrides)).toThrow(denial("ENTRA_TEMPLATE_POLICY_INVALID"));
  });

  it("denies missing rows, missing columns and malformed scope", () => {
    const invalid = denial("ENTRA_TEMPLATE_POLICY_INVALID");
    for (const bad of [undefined, null, [], "row"]) expect(() => snapshotEntraPolicy(bad, [])).toThrow(invalid);
    for (const column of ["policy", "allowedCombos", "dailyLimitTokens", "expiresAt"]) {
      const partial = row();
      delete partial[column];
      expect(() => snapshotEntraPolicy(partial, [])).toThrow(invalid);
    }
    for (const scope of [undefined, null, "conn-1", [""], [" "], [1], [null], new Array(1)]) {
      expect(() => snapshotEntraPolicy(row(), scope)).toThrow(invalid);
    }
  });
});

describe("database identifier safety", () => {
  // NUL is stripped at the bind boundary, so these would address "entra:x" or "conn-1".
  const unsafe = ["en\0tra:x", "conn-1\0", "\0", "a\nb", "a\tb", "a\u007fb", "a\u0085b"];

  it.each(unsafe)("refuses %j as a template id, scope id or combo name", (value) => {
    expect(() => selectEntraTemplateId([groupA], [{ groupId: groupA, apiKeyId: value }])).toThrow(denial("ENTRA_MAPPING_INVALID"));
    expect(() => selectEntraTemplateId([groupA], [...mappings, { groupId: unrelated, apiKeyId: value }])).toThrow(denial("ENTRA_MAPPING_INVALID"));
    expect(() => snapshot({}, ["conn-2", value])).toThrow(denial("ENTRA_TEMPLATE_POLICY_INVALID"));
    expect(() => snapshot({ allowedCombos: JSON.stringify(["fast", value]) })).toThrow(denial("ENTRA_TEMPLATE_POLICY_INVALID"));
  });

  it("preserves policy fields instead of stripping them", () => {
    expect(withPolicy({ futureNote: "line1\nline2\0" }).policy.futureNote).toBe("line1\nline2\0");
  });
});

describe("sameEntraPolicyFingerprint", () => {
  it("never matches missing, malformed or differently versioned values", () => {
    const { fingerprint } = snapshot();
    expect(sameEntraPolicyFingerprint(fingerprint, fingerprint)).toBe(true);
    for (const value of [undefined, null, "", "v1:abc", fingerprint.replace("v1:", "v2:"), fingerprint.slice(3)]) {
      expect(sameEntraPolicyFingerprint(value, value)).toBe(false);
      expect(sameEntraPolicyFingerprint(fingerprint, value)).toBe(false);
    }
  });
});
