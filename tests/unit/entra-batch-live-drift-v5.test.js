// Entra batch authority drift BETWEEN admitted rows (#1113).
//
// The static matrices in entra-inference-gateway/principals tests change
// authority before one resolution. This file changes it while a local batch is
// running, after an earlier row was already sent upstream and billed.
//
// Contract:
// - every row re-reads local authority; a tenant switch, group remap, template
//   fingerprint change, manual shadow disable or expiry extension past the
//   lowered ceiling denies the next row and every later row with a 401;
// - a denied row is never sent upstream and nothing is retried or re-sent;
// - rows admitted earlier keep their output and usage, byte for byte, and no
//   shadow or binding is recreated, re-enabled or re-provisioned;
// - an independent static key still runs a batch under the changed authority;
// - the access token is verified once, at batch creation. Rows carry the
//   `entra:` shadow sentinel, and the token is not written under DATA_DIR.
//
// Real: SQLite database and repositories, Entra settings writer, token
// verifier (locally signed RS256), principal admission, batch ownership,
// batch runner, row executor and its app runtime, chat handler, provider
// executor and usage ledger. The batch is started with the same three calls as
// POST /v1/batches, except concurrency is 1 so "between rows" is exact.
// Faked: the JWKS and provider network responses. No listener or live account.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import "../translator/registerAll.js";
import { disposeLoadedRequestDetailsRepo } from "../utils/requestDetailsCleanup.js";

const jwks = vi.hoisted(() => {
  globalThis.fetch = () => { throw new Error("Unexpected network access"); };
  return { fetch: vi.fn() };
});
vi.mock("open-sse/utils/outboundUrlGuard.js", async (original) => ({
  ...(await original()),
  guardedProbeFetch: jwks.fetch,
}));
vi.mock("open-sse/services/liveModelLimits.js", async (original) => ({
  ...(await original()),
  warmLiveModelLimits: vi.fn(),
}));
vi.mock("@/lib/entra/verifyToken.js", async (original) => {
  const real = await original();
  return { ...real, verifyEntraAccessToken: vi.fn(real.verifyEntraAccessToken) };
});

const oldDataDir = process.env.DATA_DIR;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "entra-batch-drift-"));
process.env.DATA_DIR = dataDir;
delete global._dbAdapter;
vi.resetModules();

const db = await import("../../src/lib/db/index.js");
const { getAdapter } = await import("../../src/lib/db/driver.js");
const { updateEntraSettings } = await import("../../src/lib/entra/settings.js");
const { verifyEntraAccessToken } = await import("../../src/lib/entra/verifyToken.js");
const { resolveResourceOwner } = await import("../../src/sse/services/resourceOwnership.js");
const { batchRuntime } = await import("../../src/sse/services/batchRuntime.js");
const { makeDefaultExecutor } = await import("../../open-sse/handlers/localBatchExecutor.js");
// The app adapter the v1 files/batches routes bind: same core registry, and the
// DATA_DIR resolver evaluated per storage access, including the deferred runner.
const { uploadFile, createOpenAIBatch, getBatch, getBatchOutputText, _waitForBatch, _resetBatches } =
  await import("../../src/sse/services/localFilesBatches.js");
await import("../../src/sse/handlers/chat.js");
const { __setOriginalFetchForTesting } = await import("../../open-sse/utils/proxyFetch.js");

const TENANT = "11111111-aaaa-4aaa-8aaa-111111111111";
const OTHER_TENANT = "99999999-aaaa-4aaa-8aaa-999999999999";
const CLIENT = "33333333-cccc-4ccc-8ccc-333333333333";
const GROUP = "aaaaaaaa-1111-4111-8111-111111111111";
const AUDIENCE = "api://durindoor-inference";
const CONNECTION = "drift-openai";
const PROVIDER_SECRET = "fixture-provider-secret";
const MODEL = "openai/gpt-4o-mini";
const TEMPLATE_EXPIRY = "2100-01-01T00:00:00.000Z";
const SHORTENED_EXPIRY = "2090-01-01T00:00:00.000Z";
const EXTENDED_EXPIRY = "2095-01-01T00:00:00.000Z";
const USAGE = { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 };

const pair = await generateKeyPair("RS256", { extractable: true });
const jwk = { ...(await exportJWK(pair.publicKey)), kid: "drift-key", alg: "RS256", use: "sig" };

let adapter;
let restoreFetch;
let upstream;
let person = 0;
let fixture;

const entraConfig = (templateId, extra = {}) => ({
  enabled: true, tenantId: TENANT, audience: AUDIENCE, requiredScope: "Inference.Call",
  allowedClientIds: [CLIENT], groupMappings: [{ groupId: GROUP, apiKeyId: templateId }], ...extra,
});

function signToken(oid) {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({
    ver: "2.0", tid: TENANT, oid, azp: CLIENT, groups: [GROUP], scp: "Inference.Call",
    iss: `https://login.microsoftonline.com/${TENANT}/v2.0`, aud: AUDIENCE, iat: now - 30, nbf: now - 30, exp: now + 600,
  }).setProtectedHeader({ alg: "RS256", kid: "drift-key" }).sign(pair.privateKey);
}

async function createKey(name) {
  const key = await db.createApiKey(name, "drift-machine", [], null, TEMPLATE_EXPIRY);
  await db.updateApiKey(key.id, { policy: { allowedModels: [MODEL], rpmLimit: 100 }, providerConnectionIds: [CONNECTION] });
  return key;
}

const usageOf = (apiKeyId) => adapter.all("SELECT * FROM usageHistory WHERE apiKeyId = ? ORDER BY id", [apiKeyId]);
const totalsOf = (apiKeyId) => adapter.get("SELECT totalTokens, totalRequests FROM apiKeyUsageTotals WHERE apiKeyId = ?", [apiKeyId]);
const shadowRows = () => adapter.all("SELECT id, key FROM apiKeys WHERE key LIKE 'entra:%' ORDER BY id");
const binding = (shadowId) => adapter.get("SELECT * FROM entraPrincipals WHERE shadowApiKeyId = ?", [shadowId]);

function filesUnder(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? filesUnder(full) : [full];
  });
}

/**
 * Create a batch from an HTTP-shaped creating request and run it to the end.
 * `between[customId]` runs after that row returned and before the next starts.
 */
async function runBatch(credential, customIds, between = {}) {
  const creating = new Request("http://fixture.invalid/v1/batches", {
    method: "POST", headers: { authorization: `Bearer ${credential}`, "content-type": "application/json" },
  });
  const ownership = await resolveResourceOwner(creating);
  expect(ownership.authorized).toBe(true);

  const dispatched = [];
  const runtime = {
    ...batchRuntime,
    handleChat: (request) => {
      dispatched.push(Object.fromEntries(request.headers));
      return batchRuntime.handleChat(request);
    },
  };
  const execute = makeDefaultExecutor(creating, runtime);
  const hookFailures = [];
  const executor = async (row) => {
    const result = await execute(row);
    try {
      await between[row.custom_id]?.(ownership.ownerId);
    } catch (error) {
      // The runner would turn this into a row error; surface it to the test.
      hookFailures.push(error);
    }
    return result;
  };

  const input = customIds.map((custom_id) => JSON.stringify({
    custom_id, method: "POST", url: "/v1/chat/completions",
    body: { model: MODEL, stream: false, messages: [{ role: "user", content: `${ownership.ownerId}:${custom_id}` }] },
  })).join("\n");
  const file = await uploadFile({ filename: "drift.jsonl", bytes: input, purpose: "batch" }, ownership);
  const created = await createOpenAIBatch({ input_file_id: file.id }, { executor, concurrency: 1, ...ownership });
  await _waitForBatch(created.id);

  expect(hookFailures).toEqual([]);
  expect((await getBatch(created.id, { surface: "openai", ...ownership })).status).toBe("completed");
  const output = (await getBatchOutputText(created.id, "output", ownership)).trim().split("\n").map((line) => JSON.parse(line));
  return { ownerId: ownership.ownerId, output, dispatched };
}

const statuses = (output) => output.map((record) => [record.custom_id, record.response.status_code]);
const sentContents = () => upstream.map((call) => call.body.messages.at(-1).content);

/** Wait for the ledger, then freeze what the admitted rows have billed. */
async function billed(apiKeyId, rows) {
  await vi.waitFor(() => expect(usageOf(apiKeyId)).toHaveLength(rows));
  expect(totalsOf(apiKeyId)).toEqual({ totalTokens: rows * USAGE.total_tokens, totalRequests: rows });
  return usageOf(apiKeyId);
}

beforeAll(async () => {
  await db.initDb();
  adapter = await getAdapter();
  const now = new Date().toISOString();
  adapter.run(
    `INSERT INTO providerConnections(id, provider, authType, name, priority, isActive, data, createdAt, updatedAt)
     VALUES(?, 'openai', 'apikey', 'fixture', 1, 1, ?, ?, ?)`,
    [CONNECTION, JSON.stringify({ apiKey: PROVIDER_SECRET }), now, now],
  );
  await db.updateSettings({ requireApiKey: true, rtkEnabled: false, headroomEnabled: false, pxpipeEnabled: false });
  jwks.fetch.mockImplementation(async () => new Response(JSON.stringify({ keys: [jwk] })));
  restoreFetch = __setOriginalFetchForTesting(async (url, init) => {
    const body = JSON.parse(init.body);
    upstream.push({ url: String(url), headers: JSON.stringify(Object.fromEntries(new Headers(init.headers))), body });
    return Response.json({
      id: "fixture", object: "chat.completion", model: body.model,
      choices: [{ index: 0, message: { role: "assistant", content: "ok" }, finish_reason: "stop" }], usage: USAGE,
    });
  });
});

beforeEach(async () => {
  _resetBatches();
  upstream = [];
  verifyEntraAccessToken.mockClear();
  const template = await createKey("template");
  const remapTarget = await createKey("remap-target");
  const independent = await createKey("independent-static");
  await updateEntraSettings(entraConfig(template.id));
  person += 1;
  const token = await signToken(`22222222-bbbb-4bbb-8bbb-${String(person).padStart(12, "0")}`);
  fixture = { template, remapTarget, independent, token };
});

afterAll(async () => {
  restoreFetch?.();
  await disposeLoadedRequestDetailsRepo();
  global._dbAdapter?.instance?.close?.();
  delete global._dbAdapter;
  if (oldDataDir === undefined) delete process.env.DATA_DIR;
  else process.env.DATA_DIR = oldDataDir;
  fs.rmSync(dataDir, { recursive: true, force: true });
});

/** Static-key independence and token hygiene, checked after every schedule. */
async function expectStaticUnaffectedAndNoToken({ dispatched, ownerId, admittedRows }) {
  const sentinel = adapter.get("SELECT key FROM apiKeys WHERE id = ?", [ownerId]).key;
  const entraBilled = usageOf(ownerId);
  const entraUpstream = upstream.length;
  const bindingBefore = binding(ownerId);

  const other = await runBatch(fixture.independent.key, ["static-row"]);
  expect(other.ownerId).toBe(fixture.independent.id);
  expect(statuses(other.output)).toEqual([["static-row", 200]]);
  await billed(fixture.independent.id, 1);
  expect(upstream.slice(entraUpstream).map((call) => call.body.messages.at(-1).content))
    .toEqual([`${fixture.independent.id}:static-row`]);
  expect(usageOf(ownerId)).toEqual(entraBilled);
  expect(binding(ownerId)).toEqual(bindingBefore);

  // One verification, at creation. Rows present the shadow sentinel only.
  expect(verifyEntraAccessToken).toHaveBeenCalledTimes(1);
  expect(entraUpstream).toBe(admittedRows);
  for (const headers of dispatched) expect(headers.authorization).toBe(`Bearer ${sentinel}`);
  const [, payload, signature] = fixture.token.split(".");
  const wire = JSON.stringify([upstream, dispatched]);
  await disposeLoadedRequestDetailsRepo();
  const stored = filesUnder(dataDir).map((file) => fs.readFileSync(file, "latin1")).join("\n");
  // Positive control: the scan really reads the database and the batch files.
  expect(stored).toContain(sentinel);
  expect(stored).toContain(`${ownerId}:row-1`);
  for (const secret of [payload, signature]) {
    expect(stored).not.toContain(secret);
    expect(wire).not.toContain(secret);
  }
  expect(JSON.stringify(upstream)).not.toContain(sentinel);
}

describe("authority changes between rows of a running Entra batch", () => {
  it.each([
    ["the tenant is switched", () => updateEntraSettings(entraConfig(fixture.template.id, { tenantId: OTHER_TENANT })), true],
    ["the group is remapped", () => updateEntraSettings(entraConfig(fixture.remapTarget.id)), true],
    ["the template fingerprint changes", () => db.updateApiKey(fixture.template.id, { policy: { allowedModels: [MODEL], rpmLimit: 99 } }), true],
    // The executor's own active check stops this one before the chat handler.
    ["the shadow is manually disabled", (shadowId) => db.updateApiKey(shadowId, { isActive: false }), false],
  ])("fails closed on the next row when %s", async (_label, change, reachesHandler) => {
    const shadowsBefore = shadowRows().length;
    let earlier;
    let bound;
    let shadows;
    const run = await runBatch(fixture.token, ["row-1", "row-2", "row-3"], {
      "row-1": async (shadowId) => {
        earlier = await billed(shadowId, 1);
        await change(shadowId);
        bound = binding(shadowId);
        shadows = shadowRows();
      },
    });

    expect(statuses(run.output)).toEqual([["row-1", 200], ["row-2", 401], ["row-3", 401]]);
    expect(run.output[0].response.body.choices[0].message.content).toBe("ok");
    for (const record of run.output.slice(1)) expect(record.response.body.error.message).toBe("Invalid API key");
    expect(sentContents()).toEqual([`${run.ownerId}:row-1`]);
    expect(run.dispatched).toHaveLength(reachesHandler ? 3 : 1);

    expect(usageOf(run.ownerId)).toEqual(earlier);
    expect(totalsOf(run.ownerId)).toEqual({ totalTokens: 5, totalRequests: 1 });
    // The denials repaired, recreated and re-enabled nothing.
    expect(binding(run.ownerId)).toEqual(bound);
    expect(shadowRows()).toEqual(shadows);
    expect(shadows).toHaveLength(shadowsBefore + 1);
    if (!reachesHandler) expect((await db.getApiKeyById(run.ownerId)).isActive).toBe(false);

    await expectStaticUnaffectedAndNoToken({ ...run, admittedRows: 1 });
  });

  it("remembers a shortening seen by one row and denies a later extension on the next", async () => {
    let first;
    let second;
    const run = await runBatch(fixture.token, ["row-1", "row-2", "row-3"], {
      "row-1": async (shadowId) => {
        first = await billed(shadowId, 1);
        expect(JSON.parse(binding(shadowId).shadowExpiresAtCeiling)).toBe(TEMPLATE_EXPIRY);
        await db.updateApiKey(shadowId, { expiresAt: SHORTENED_EXPIRY });
      },
      "row-2": async (shadowId) => {
        second = await billed(shadowId, 2);
        expect(JSON.parse(binding(shadowId).shadowExpiresAtCeiling)).toBe(SHORTENED_EXPIRY);
        // Below the template expiry, but past the ceiling row 2 recorded.
        await db.updateApiKey(shadowId, { expiresAt: EXTENDED_EXPIRY });
      },
    });

    expect(statuses(run.output)).toEqual([["row-1", 200], ["row-2", 200], ["row-3", 401]]);
    expect(sentContents()).toEqual([`${run.ownerId}:row-1`, `${run.ownerId}:row-2`]);
    expect(second[0]).toEqual(first[0]);
    expect(usageOf(run.ownerId)).toEqual(second);
    expect(JSON.parse(binding(run.ownerId).shadowExpiresAtCeiling)).toBe(SHORTENED_EXPIRY);
    expect((await db.getApiKeyById(run.ownerId)).expiresAt).toBe(EXTENDED_EXPIRY);

    await expectStaticUnaffectedAndNoToken({ ...run, admittedRows: 2 });
  });
});
