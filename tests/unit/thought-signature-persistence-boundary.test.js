// #2314: the shared thought-signature store takes its SQLite persistence from an
// app-injected port; `handleAppChatCore` installs the real app adapter first.
// Real chat core, translators, AntigravityExecutor, driver and kv helpers; only
// outbound HTTP and request logging are mocked. Synthetic ids, no provider account.
// Cases run in file order: the first request is the one that installs the port.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import "../translator/registerAll.js";

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(), agy: null, queue: [], translations: [], onTranslate: null,
  syncClosed: false, failOpens: 0, gate: null,
}));

// The real driver, with switches for a not-yet-open adapter, a transiently
// failing open ("database is locked") and a delayed open.
vi.mock("../../src/lib/db/driver.js", async (importOriginal) => {
  const real = await importOriginal();
  return {
    ...real,
    getAdapterSync: () => {
      if (mocks.syncClosed) throw new Error("[DB] adapter not initialized — await getAdapter() first");
      return real.getAdapterSync();
    },
    getAdapter: async () => {
      if (mocks.gate) await mocks.gate;
      if (mocks.failOpens > 0) {
        mocks.failOpens--;
        throw Object.assign(new Error("database is locked"), { code: "SQLITE_BUSY" });
      }
      return real.getAdapter();
    },
  };
});
// Observe the store from inside the actual request translation.
vi.mock("../../open-sse/translator/index.js", async (importOriginal) => {
  const real = await importOriginal();
  return {
    ...real,
    translateRequest: (...args) => {
      mocks.onTranslate?.();
      return real.translateRequest(...args);
    },
  };
});
vi.mock("../../open-sse/utils/proxyFetch.js", async (importOriginal) => ({
  ...(await importOriginal()),
  proxyAwareFetch: mocks.fetch,
}));
vi.mock("../../open-sse/executors/index.js", () => ({
  getExecutor: () => ({ noAuth: true, execute: (options) => mocks.agy.execute(options) }),
}));
vi.mock("../../open-sse/utils/clientDetector.js", () => ({
  detectClientTool: vi.fn(() => null),
  isNativePassthrough: vi.fn(() => false),
  isCodexOriginatedHeaders: vi.fn(() => false),
}));
vi.mock("../../open-sse/utils/requestLogger.js", () => ({
  createRequestLogger: async () => ({
    logClientRawRequest: vi.fn(), logRawRequest: vi.fn(), logTargetRequest: vi.fn(),
    logProviderResponse: vi.fn(), logConvertedResponse: vi.fn(), logError: vi.fn(),
  }),
}));
vi.mock("@/lib/usageDb.js", () => ({
  trackPendingRequest: vi.fn(), finishActiveSession: vi.fn(),
  appendRequestLog: vi.fn(async () => {}), saveRequestDetail: vi.fn(async () => {}),
  saveRequestUsage: vi.fn(async () => {}), saveUsageStats: vi.fn(async () => {}),
}));

const originalDataDir = process.env.DATA_DIR;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "thought-signature-boundary-"));
process.env.DATA_DIR = dataDir;
afterAll(() => {
  if (originalDataDir === undefined) delete process.env.DATA_DIR;
  else process.env.DATA_DIR = originalDataDir;
  fs.rmSync(dataDir, { recursive: true, force: true });
});

const store = await import("../../open-sse/services/thoughtSignatureStore.js");
const appPersistence = await import("../../src/sse/services/thoughtSignaturePersistence.js");
const { handleAppChatCore } = await import("../../src/sse/services/chatCoreRuntime.js");
const { AntigravityExecutor } = await import("../../open-sse/executors/antigravity.js");
const driver = await import("../../src/lib/db/driver.js");

const SCOPE = "gemini_thought_signatures";
const GEMINI = "gemini-4-argon";
const HOUR = 60 * 60 * 1000;
const UPSERT = "INSERT INTO kv(scope, key, value) VALUES(?, ?, ?) ON CONFLICT(scope, key) DO UPDATE SET value = excluded.value";
const log = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
const TOOLS = [{ type: "function", function: { name: "read", parameters: { type: "object", properties: {} } } }];

const json = (body) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
const envelope = (parts) => ({
  response: { responseId: "r1", candidates: [{ content: { role: "model", parts }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1, totalTokenCount: 2 } },
});
const isGeneration = (url) => !String(url).includes(":countTokens");
const sentCalls = () => mocks.fetch.mock.calls.filter(([url]) => isGeneration(url))
  .map(([, init]) => JSON.parse(init.body)).at(-1).request.contents.flatMap((c) => c.parts).filter((p) => p.functionCall);

const rawSource = (file) => fs.readFileSync(path.resolve(import.meta.dirname, "../..", file), "utf8");
const importsOf = (file) => [...rawSource(file).matchAll(/^\s*import\s[^;]*?from\s+"([^"]+)"/gm)].map((m) => m[1]);
const readRow = (db, key) => {
  const row = db.get("SELECT value FROM kv WHERE scope = ? AND key = ?", [SCOPE, key]);
  return row ? JSON.parse(row.value) : null;
};
const putRow = (db, key, value) => db.run(UPSERT, [SCOPE, key, JSON.stringify(value)]);
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

function replayTurn(callId) {
  mocks.agy = new AntigravityExecutor();
  mocks.queue.push(json(envelope([{ text: "ok" }])));
  mocks.fetch.mockImplementation(async (url) => (isGeneration(url) ? mocks.queue.shift() : json({ totalTokens: 5 })));
  return handleAppChatCore({
    body: {
      model: GEMINI, stream: false, max_tokens: 64, tools: TOOLS,
      messages: [
        { role: "user", content: "inspect" },
        { role: "assistant", content: null, tool_calls: [{ id: callId, type: "function", function: { name: "read", arguments: "{}" } }] },
        { role: "tool", tool_call_id: callId, content: "done" },
      ],
    },
    modelInfo: { provider: "antigravity", model: GEMINI },
    credentials: { accessToken: "synthetic-token", projectId: "synthetic-project", connectionId: "acct-A" },
    connectionId: "acct-A",
    sourceFormatOverride: "openai",
    clientRawRequest: { endpoint: "/v1/chat/completions", headers: {} },
    log,
  });
}

describe("thought-signature persistence boundary (#2314)", () => {
  it("keeps the shared store free of app database imports; the app adapter owns them", async () => {
    // The type predicates were relocated into the shared runtime layer, so the
    // pure implementation now lives in open-sse and
    // `src/shared/utils/typeChecks.js` is only the app compatibility re-export.
    // The store imports the canonical pure module directly, which keeps it
    // app-independent. Pin that exact path: the DB boundary below must stay
    // about the app database, not about a particular helper location.
    expect(importsOf("open-sse/services/thoughtSignatureStore.js")).toEqual(["../utils/typeChecks.js"]);
    expect(rawSource("open-sse/services/thoughtSignatureStore.js")).not.toMatch(/src\/lib|@\/lib|makeKv|driver\.js/);
    // The one module the store may import is itself pure: it imports nothing and
    // reaches no app database, so it cannot smuggle the driver in transitively.
    expect(importsOf("open-sse/utils/typeChecks.js")).toEqual([]);
    expect(rawSource("open-sse/utils/typeChecks.js")).not.toMatch(/src\/lib|@\/lib|makeKv|driver\.js|require\(/);
    // The app surface is a bare re-export of that same module, and the relocated
    // import resolves to the identical bindings, so it cannot diverge.
    expect(importsOf("src/shared/utils/typeChecks.js")).toEqual([]);
    expect(rawSource("src/shared/utils/typeChecks.js")).toMatch(/^export \* from "\.\.\/\.\.\/\.\.\/open-sse\/utils\/typeChecks\.js";$/m);
    const canonical = await import("../../open-sse/utils/typeChecks.js");
    const appSurface = await import("../../src/shared/utils/typeChecks.js");
    for (const name of ["isString", "isFunction", "isRecord"]) {
      expect(appSurface[name]).toBe(canonical[name]);
    }
    expect(importsOf("src/sse/services/thoughtSignaturePersistence.js")).toEqual(expect.arrayContaining([
      "@/lib/db/driver.js", "@/lib/db/helpers/jsonCol.js", "@/lib/db/helpers/kvStore.js",
    ]));
  });

  it("the first handleAppChatCore request installs the port before translating and drains earlier captures", async () => {
    expect(store.isThoughtSignaturePersistenceInstalled()).toBe(false);
    const db = await driver.getAdapter();
    const now = Date.now();
    // Rows that exist only in SQLite (RAM is cold in this fresh module).
    putRow(db, "conn-k:call-keyed", { signature: "SIG-KEYED", family: "gemini", createdAt: now, expiresAt: now + HOUR });
    putRow(db, "call-replay", { signature: "SIG-REPLAY", family: "gemini", createdAt: now, expiresAt: now + HOUR, account: "acct-A" });

    // A capture before installation: kept in RAM and pending, never acknowledged.
    store.storeGeminiThoughtSignature("call-pre", "SIG-PRE", "sess-pre", GEMINI, "acct-A");
    await tick();
    expect(readRow(db, "sess-pre:call-pre")).toBeNull();
    expect(store.getKeyedThoughtSignature("conn-k:call-keyed")).toBeNull();
    await expect(store.getGeminiThoughtSignature("call-replay", null, GEMINI)).resolves.toBeNull();
    expect(store.getProvenThoughtSignatureSync("call-pre", { accountId: "acct-A", sessionId: "sess-pre", model: GEMINI })).toBe("SIG-PRE");

    mocks.onTranslate = () => mocks.translations.push({
      installed: store.isThoughtSignaturePersistenceInstalled(),
      keyed: store.getKeyedThoughtSignature("conn-k:call-keyed"),
    });
    const result = await replayTurn("call-replay");
    mocks.onTranslate = null;

    expect(result.success).toBe(true);
    expect(mocks.translations[0]).toEqual({ installed: true, keyed: "SIG-KEYED" });
    // The first request replays a signature that exists only in SQLite.
    expect(sentCalls()[0]).toMatchObject({ functionCall: { id: "call-replay" }, thoughtSignature: "SIG-REPLAY" });
    await vi.waitFor(() => {
      expect(readRow(db, "sess-pre:call-pre")).toMatchObject({ signature: "SIG-PRE", family: "gemini", account: "acct-A" });
      expect(readRow(db, "call-pre")).toMatchObject({ signature: "SIG-PRE", primary: "sess-pre:call-pre", account: "acct-A" });
    });
  });

  it("reinstalling the same port is a no-op and a different port is rejected", () => {
    expect(appPersistence.installAppThoughtSignaturePersistence()).toBe(false);
    expect(store.installThoughtSignaturePersistence(appPersistence.thoughtSignaturePersistence)).toBe(false);
    expect(() => store.installThoughtSignaturePersistence({ ...appPersistence.thoughtSignaturePersistence })).toThrow(/already installed/);
    expect(store.isThoughtSignaturePersistenceInstalled()).toBe(true);
  });

  it("retries a transiently failed write on the cold read; the newest capture stays authoritative", async () => {
    const db = await driver.getAdapter();
    const now = Date.now();
    putRow(db, "sess-t:call-t", { signature: "OLD", family: "gemini", createdAt: now - 1000, expiresAt: now + HOUR });

    mocks.syncClosed = true;
    mocks.failOpens = 1;
    store.storeGeminiThoughtSignature("call-t", "NEW", "sess-t", GEMINI);
    await tick();
    expect(readRow(db, "sess-t:call-t").signature).toBe("OLD");
    mocks.syncClosed = false;
    store.clearThoughtSignatureMemory();
    await expect(store.getGeminiThoughtSignature("call-t", "sess-t", GEMINI)).resolves.toBe("NEW");
    expect(readRow(db, "sess-t:call-t").signature).toBe("NEW");

    // An older write still opening the adapter cannot overwrite a newer capture.
    let release;
    mocks.gate = new Promise((resolve) => { release = resolve; });
    mocks.syncClosed = true;
    store.storeGeminiThoughtSignature("call-t", "V1", "sess-t", GEMINI);
    store.storeGeminiThoughtSignature("call-t", "V2", "sess-t", GEMINI);
    mocks.gate = null;
    mocks.syncClosed = false;
    release();
    await vi.waitFor(() => expect(readRow(db, "sess-t:call-t").signature).toBe("V2"));
    await tick();
    expect(readRow(db, "sess-t:call-t").signature).toBe("V2");
  });

  it("keeps provenance, TTL removal and the prune cap on SQLite rows through the port", async () => {
    const db = await driver.getAdapter();
    const now = Date.now();
    putRow(db, "call-acct", { signature: "SIG-ACCT", family: "gemini", createdAt: now, expiresAt: now + HOUR, account: "acct-A" });
    store.clearThoughtSignatureMemory();
    await expect(store.getProvenThoughtSignature("call-acct", { accountId: "acct-B", model: GEMINI })).resolves.toBeNull();
    await expect(store.getGeminiThoughtSignature("call-acct", null, GEMINI)).resolves.toBeNull();
    await expect(store.getProvenThoughtSignature("call-acct", { accountId: "acct-A", model: GEMINI })).resolves.toBe("SIG-ACCT");

    putRow(db, "call-dead", { signature: "SIG-DEAD", family: "gemini", createdAt: now - 2 * HOUR, expiresAt: now - HOUR });
    await expect(store.getGeminiThoughtSignature("call-dead", null, GEMINI)).resolves.toBeNull();
    await vi.waitFor(() => expect(readRow(db, "call-dead")).toBeNull());

    await store.clearThoughtSignatures();
    putRow(db, "s:old", { signature: "a", createdAt: now - 2, expiresAt: now + HOUR });
    putRow(db, "old", { signature: "a", primary: "s:old", createdAt: now - 2, expiresAt: now + HOUR });
    putRow(db, "s:new", { signature: "b", createdAt: now - 1, expiresAt: now + HOUR });
    store.pruneForTests(1);
    expect(db.all("SELECT key FROM kv WHERE scope = ?", [SCOPE]).map((r) => r.key)).toEqual(["s:new"]);
  });

  it("an unconfigured store stays RAM-only and fail-open, and prunes a given db with pure JSON decoding", async () => {
    vi.resetModules();
    const fresh = await import("../../open-sse/services/thoughtSignatureStore.js");
    expect(fresh.isThoughtSignaturePersistenceInstalled()).toBe(false);
    expect(() => fresh.installThoughtSignaturePersistence({ getAdapter() {} })).toThrow(TypeError);
    await expect(fresh.clearThoughtSignatures()).resolves.toBeUndefined();
    fresh.storeKeyedThoughtSignature("conn:call-ram", "SIG-RAM");
    fresh.clearThoughtSignatureMemory();
    // No adapter: the sync read is RAM-only. The pending row is acknowledged
    // nowhere, but the async cold read still returns it as written.
    expect(fresh.getKeyedThoughtSignature("conn:call-ram")).toBeNull();
    await expect(fresh.getGeminiThoughtSignature("call-ram", null, GEMINI)).resolves.toBe("SIG-RAM");

    const now = Date.now();
    const rows = new Map([
      ["dead", JSON.stringify({ signature: "x", expiresAt: now - 1 })],
      ["junk", "{not json"],
      ["s:a", JSON.stringify({ signature: "a", createdAt: now - 2 })],
      ["a", JSON.stringify({ signature: "a", primary: "s:a", createdAt: now - 2 })],
      ["s:b", JSON.stringify({ signature: "b", createdAt: now - 1 })],
    ]);
    const fakeDb = {
      all: () => [...rows].map(([key, value]) => ({ key, value })),
      run: (_sql, [, key]) => rows.delete(key),
    };
    fresh.prunePersistedNow(fakeDb, now, 1);
    expect([...rows.keys()]).toEqual(["s:b"]);
  });
});
