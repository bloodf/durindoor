/**
 * Offline proof for the frozen upstream 9router #4764 contract.
 *
 * Upstream head a759781a502ce92108351467882734aa030923e7 (base
 * ce4460ef79382bfddb4aa5fc0ff9f3cb0d5f95a8) adds:
 *   1. `POST /api/keys` accepts an access rule, so a key can be created already
 *      restricted (validated exactly like the update route);
 *   2. the created access rule is stored and read back unchanged;
 *   3. a "provider/*" entry grants every model of that provider at request
 *      time (by provider alias or full id), never a combo;
 *   4. the same rule drives the /v1/models list filter and the provider-as-model
 *      (search/fetch) gate.
 *
 * DurinDoor implements the same contract with the per-key policy rule
 * `policy.modelAccess` (`{ mode: "all" | "allow" | "deny", patterns }`, see
 * src/lib/db/helpers/apiKeyPolicy.js) instead of upstream's
 * `access: { restricted, allow }` list: a provider-wide grant is the glob
 * pattern "provider/*". This test exercises the real modules — the keys API
 * route handler, the API-key repository (private DATA_DIR database) and the
 * request-time access check — with no mocks of the code under test.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

import { disposeLoadedRequestDetailsRepo } from "../utils/requestDetailsCleanup.js";

const originalDataDir = process.env.DATA_DIR;
const CLI_TOKEN_HEADER = "x-9r-cli-token";
const CLI_TOKEN_SALT = "9r-cli-auth";

let tempDir;
let db;
let keysRoute;
let policyService;
let modelAccess;
let getModelInfo;
let cliToken;

/** Operator request for the keys API (machine-bound CLI token, no dashboard cookie). */
function operatorRequest(body, method = "POST", url = "http://127.0.0.1:20128/api/keys") {
  return new Request(url, {
    method,
    headers: { "Content-Type": "application/json", [CLI_TOKEN_HEADER]: cliToken },
    body: method === "GET" ? undefined : JSON.stringify(body),
  });
}

/** Client request carrying only the caller's API key. */
function apiRequest(apiKey, url = "http://127.0.0.1:20128/v1/chat/completions") {
  return new Request(url, { method: "POST", headers: { authorization: `Bearer ${apiKey}` } });
}

async function createRestrictedKey(patterns, name = "restricted") {
  const response = await keysRoute.POST(operatorRequest({
    name,
    policy: { modelAccess: { mode: "allow", patterns } },
  }));
  expect(response.status).toBe(201);
  const body = await response.json();
  return body;
}

/** Request-time access check: null means allowed, a response means denied. */
async function accessVerdict(apiKey, model) {
  const denied = await policyService.enforceApiKeyModelPolicy(apiRequest(apiKey), model, apiKey, { limits: false });
  return denied ? denied.status : null;
}

/**
 * The request path resolves the requested model first and enforces the policy
 * against the resolved identity (src/sse/handlers/chat/singleModel/admission.js:167),
 * so a user-defined model alias is judged by the model it points at.
 */
async function resolvedAccessVerdict(apiKey, modelStr) {
  const info = await getModelInfo(modelStr);
  const identity = info?.provider && info?.model ? `${info.provider}/${info.model}` : modelStr;
  return accessVerdict(apiKey, identity);
}

beforeAll(async () => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "durindoor-proof-4764-"));
  process.env.DATA_DIR = tempDir;
  delete global._dbAdapter;
  delete global._apiKeyLimitState;
  vi.resetModules();
  db = await import("@/lib/db/index.js");
  keysRoute = await import("@/app/api/keys/route.js");
  policyService = await import("@/sse/services/apiKeyPolicy.js");
  modelAccess = await import("@/sse/services/modelAccess.js");
  ({ getModelInfo } = await import("@/sse/services/model.js"));
  const { getConsistentMachineId } = await import("@/shared/utils/machineId.js");
  cliToken = await getConsistentMachineId(CLI_TOKEN_SALT);
});

afterAll(async () => {
  if (originalDataDir === undefined) delete process.env.DATA_DIR;
  else process.env.DATA_DIR = originalDataDir;
  delete global._dbAdapter;
  delete global._apiKeyLimitState;
  await disposeLoadedRequestDetailsRepo();
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe("frozen 9router #4764: restricted create round-trips the provider wildcard", () => {
  it("creates a key that is already restricted and stores the access rule unchanged", async () => {
    const created = await createRestrictedKey(["cx/*", " cx/* ", "CX/*"]);

    expect(created.key).toMatch(/^sk-/);
    expect(created.name).toBe("restricted");
    // Trimmed and de-duplicated case-insensitively, like upstream's access input.
    expect(created.policy.modelAccess).toEqual({ mode: "allow", patterns: ["cx/*"] });

    // Storage round trip: the same rule comes back from the repository.
    const byId = await db.getApiKeyById(created.id);
    expect(byId.policy.modelAccess).toEqual({ mode: "allow", patterns: ["cx/*"] });
    const byKey = await db.getApiKeyByKey(created.key);
    expect(byKey.policy.modelAccess).toEqual({ mode: "allow", patterns: ["cx/*"] });

    // The management list shows the rule and never the secret.
    const listed = await keysRoute.GET();
    const body = await listed.json();
    const entry = body.keys.find((key) => key.id === created.id);
    expect(entry.policy.modelAccess).toEqual({ mode: "allow", patterns: ["cx/*"] });
    expect(entry).not.toHaveProperty("key");
  });

  it("rejects a malformed access rule at create time without storing a key", async () => {
    const before = (await db.getApiKeys()).length;
    const response = await keysRoute.POST(operatorRequest({
      name: "malformed",
      policy: { modelAccess: { mode: "block", patterns: ["cx/*"] } },
    }));

    expect(response.status).toBe(400);
    expect((await response.json()).error).toContain("modelAccess.mode");
    expect((await db.getApiKeys()).length).toBe(before);
  });
});

describe("frozen 9router #4764: the provider wildcard grants every model of that provider", () => {
  it("grants every model of the provider, by alias or full id", async () => {
    const byAlias = await createRestrictedKey(["cx/*"], "alias-wildcard");
    const byId = await createRestrictedKey(["codex/*"], "id-wildcard");

    // Provider alias and provider id name the same provider: both spellings work.
    for (const key of [byAlias, byId]) {
      expect(await accessVerdict(key.key, "cx/gpt-5")).toBeNull();
      expect(await accessVerdict(key.key, "codex/gpt-5")).toBeNull();
      // Every model of that provider, not just the one named at create time.
      expect(await accessVerdict(key.key, "cx/anything-else")).toBeNull();
      // Another provider is not granted.
      expect(await accessVerdict(key.key, "openai/gpt-4o")).toBe(403);
      expect(await accessVerdict(key.key, "anthropic/claude-x")).toBe(403);
    }
  });

  it("denies with the policy message and leaves other providers untouched", async () => {
    const key = await createRestrictedKey(["openai/*"], "openai-wildcard");

    expect(await accessVerdict(key.key, "openai/gpt-4o")).toBeNull();
    expect(await accessVerdict(key.key, "openai/gpt-4o-mini")).toBeNull();

    const denied = await policyService.enforceApiKeyModelPolicy(
      apiRequest(key.key), "cx/gpt-5", key.key, { limits: false }
    );
    expect(denied.status).toBe(403);
    expect((await denied.json()).error.message).toMatch(/not allowed for this API key/);
  });

  it("does not grant a combo or an alias that resolves to another provider", async () => {
    const key = await createRestrictedKey(["cx/*"], "no-combo-wildcard");
    const candidatesFor = await modelAccess.getModelAccessCandidateBuilder();

    // A combo name is never covered by a provider wildcard.
    expect(modelAccess.isModelAccessAllowed({ mode: "allow", patterns: ["cx/*"] }, candidatesFor("Main"))).toBe(false);
    expect(await accessVerdict(key.key, "Main")).toBe(403);

    // A model alias pointing at another provider is not granted either.
    await db.setModelAlias("quick", "openai/model-a");
    expect(await db.getModelAliases()).toMatchObject({ quick: "openai/model-a" });
    expect(modelAccess.isModelAccessAllowed({ mode: "allow", patterns: ["cx/*"] }, candidatesFor("quick"))).toBe(false);
    expect(await resolvedAccessVerdict(key.key, "quick")).toBe(403);
    expect(await accessVerdict(key.key, "quick")).toBe(403);
  });

  it("grants an alias that resolves into the granted provider", async () => {
    // Upstream matches the RESOLVED identity, so an alias of a granted model is
    // granted as well; the request path resolves the model before the check.
    await db.setModelAlias("fast", "codex/gpt-5");
    const key = await createRestrictedKey(["cx/*"], "alias-into-provider");

    expect(await resolvedAccessVerdict(key.key, "fast")).toBeNull();
    expect(await resolvedAccessVerdict(key.key, "codex/gpt-5")).toBeNull();
    expect(await resolvedAccessVerdict(key.key, "cx/gpt-5")).toBeNull();
  });

  it("applies the wildcard to the resolved gate, the provider-as-model gate and /v1/models", async () => {
    const key = await createRestrictedKey(["cx/*"], "resolved-gate");

    // Resolved gate: the provider id of the granted provider.
    expect(await accessVerdict(key.key, "codex/gpt-5")).toBeNull();
    expect(await accessVerdict(key.key, "openai/x")).toBe(403);

    // Provider-as-model (search/fetch) requests carry "<providerId>/search"
    // (src/sse/handlers/search.js:156) and "<providerId>/fetch"
    // (src/sse/handlers/fetch.js:197).
    const searchKey = await createRestrictedKey(["tavily/*"], "search-wildcard");
    expect(await accessVerdict(searchKey.key, "tavily/search")).toBeNull();
    expect(await accessVerdict(searchKey.key, "tavily/fetch")).toBeNull();
    expect(await accessVerdict(searchKey.key, "openai/search")).toBe(403);
    expect(await accessVerdict(searchKey.key, "codex/search")).toBe(403);

    // /v1/models filtering keeps only the granted provider's entries.
    const list = [
      { id: "Main", owned_by: "combo" },
      { id: "cx/gpt-5", owned_by: "cx" },
      { id: "codex/gpt-5", owned_by: "codex" },
      { id: "openai/model-a", owned_by: "openai" },
    ];
    const filtered = await modelAccess.filterModelsForRequest(apiRequest(key.key), list);
    expect(filtered.map((model) => model.id)).toEqual(["cx/gpt-5", "codex/gpt-5"]);
  });

  it("keeps an exact provider entry distinct from a provider-wide grant", async () => {
    // "cx" names one entry; "cx/*" names every model of that provider.
    const exact = await createRestrictedKey(["cx"], "exact-entry");
    expect(await accessVerdict(exact.key, "cx")).toBeNull();
    expect(await accessVerdict(exact.key, "cx/gpt-5")).toBe(403);

    const wildcard = await createRestrictedKey(["cx/*"], "wildcard-entry");
    expect(await accessVerdict(wildcard.key, "cx/gpt-5")).toBeNull();
  });

  it("resolves a custom provider-node prefix like a request does", async () => {
    await db.createProviderNode({
      id: "openai-compatible-chat-n1",
      type: "openai-compatible",
      name: "Mock Node",
      prefix: "mock",
      apiType: "chat",
      baseUrl: "https://provider-node.test/v1",
    });
    const key = await createRestrictedKey(["mock/*"], "node-wildcard");

    expect(await accessVerdict(key.key, "mock/glm-5")).toBeNull();
    expect(await accessVerdict(key.key, "openai-compatible-chat-n1/glm-5")).toBeNull();
    expect(await accessVerdict(key.key, "openai/glm-5")).toBe(403);
  });
});
