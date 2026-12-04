// Clear / reset / prune lifecycle of the injected thought-signature persistence
// port (`installThoughtSignaturePersistence`, #2314) while port work is delayed.
//
// Contract under test:
// - Once `clearThoughtSignatures()` has resolved, nothing captured before the
//   call is served again, whatever was still in flight: a deferred write, a
//   write queued before the port was installed, or a cold read.
// - A capture made after another operation started is newer than it. A delayed
//   read, expired-row cleanup or clear must not replace or delete that capture.
// - A row that arrives after an await still passes the account and model-family
//   checks of the reader that asked.
// - Pruning ranks rows by capture time, not by the time a delayed write landed.
// - Clearing only touches the signature `kv` scope.
//
// A cold read that started before a clear may itself return the old value, so
// these cases assert what is served and stored afterwards, not that return value.
//
// The inert port models only what the port typedef allows: `getAdapter` and
// `kv.get` are promises that can settle late. A held `kv.get` has already taken
// its snapshot, like a query whose response is still on the way. The last block
// repeats schedules through the real app port on a private SQLite file.
// Synthetic ids and signatures only; cases within that block share the file.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ openGate: null }));

// The real driver with a switch that delays the adapter open.
vi.mock("../../src/lib/db/driver.js", async (importOriginal) => {
  const real = await importOriginal();
  return {
    ...real,
    getAdapter: async () => {
      if (mocks.openGate) await mocks.openGate;
      return real.getAdapter();
    },
  };
});

const SCOPE = "gemini_thought_signatures";
const GEMINI = "gemini-4-argon";
const CLAUDE = "claude-sonnet-4-5";
const HOUR = 60 * 60 * 1000;

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

// In-memory port: no database, no filesystem.
function inertPort() {
  const rows = new Map();
  const upserts = [];
  let syncOpen = true;
  let openGate = null;
  let heldRead = null;
  const db = {
    run(sql, params) {
      if (params[0] !== SCOPE) throw new Error(`unexpected kv scope ${params[0]}`);
      if (sql.startsWith("INSERT")) {
        rows.set(params[1], params[2]);
        upserts.push(JSON.parse(params[2]).signature);
      } else if (params.length === 2) rows.delete(params[1]);
      else rows.clear();
    },
    get: (_sql, [, key]) => (rows.has(key) ? { value: rows.get(key) } : undefined),
    all: () => [...rows].map(([key, value]) => ({ key, value })),
  };
  const row = (key) => (rows.has(key) ? JSON.parse(rows.get(key)) : null);
  return {
    upserts,
    row,
    keys: () => [...rows.keys()].sort(),
    seed: (key, value) => rows.set(key, JSON.stringify(value)),
    // The adapter is not open: sync access throws and `getAdapter` waits.
    // `{ syncOpen: true }` keeps sync access open, so only async opens wait.
    delayOpen({ syncOpen: keepSync = false } = {}) {
      const gate = deferred();
      syncOpen = keepSync;
      openGate = gate.promise;
      return () => {
        syncOpen = true;
        openGate = null;
        gate.resolve();
      };
    },
    // The next `kv.get` of `key` reads now and answers only when released.
    holdRead(key) {
      const started = deferred();
      const gate = deferred();
      heldRead = { key, started, gate };
      return { started: started.promise, release: gate.resolve };
    },
    port: {
      getAdapter: async () => {
        if (openGate) await openGate;
        return db;
      },
      getAdapterSync: () => {
        if (!syncOpen) throw new Error("adapter not initialized");
        return db;
      },
      parseJson: (value, fallback = null) => (value == null ? fallback : JSON.parse(value)),
      stringifyJson: (value) => JSON.stringify(value),
      kv: {
        async get(key) {
          const snapshot = row(key);
          const held = heldRead;
          if (held?.key === key) {
            heldRead = null;
            held.started.resolve();
            await held.gate.promise;
          }
          return snapshot;
        },
        async remove(key) { rows.delete(key); },
      },
    },
  };
}

// A private store instance per case; the module holds RAM and pending state.
async function freshStore() {
  vi.resetModules();
  return import("../../open-sse/services/thoughtSignatureStore.js");
}

async function installedStore() {
  const store = await freshStore();
  const inert = inertPort();
  store.installThoughtSignaturePersistence(inert.port);
  return { store, inert };
}

afterEach(() => { vi.restoreAllMocks(); });

describe("delayed port writes across clear, reset and prune", () => {
  it("clear cancels deferred writes in every namespace and only the later capture lands", async () => {
    const { store, inert } = await installedStore();
    const release = inert.delayOpen();
    store.storeGeminiThoughtSignature("call-session", "OLD-SESSION", "sess", GEMINI);
    store.storeKeyedThoughtSignature("conn:call-keyed", "OLD-KEYED");
    store.storeAccountThoughtSignature("call-account", "OLD-ACCOUNT", "acct-A", GEMINI);

    const clearing = store.clearThoughtSignatures();
    store.storeGeminiThoughtSignature("call-session", "NEW-SESSION", "sess", GEMINI);
    release();
    await clearing;
    await flush();

    expect(inert.upserts.filter((signature) => signature.startsWith("OLD"))).toEqual([]);
    expect(inert.keys()).toEqual(["call-session", "sess:call-session"]);
    store.clearThoughtSignatureMemory();
    await expect(store.getGeminiThoughtSignature("call-session", "sess", GEMINI)).resolves.toBe("NEW-SESSION");
    await expect(store.getGeminiThoughtSignature("call-keyed", "conn", GEMINI)).resolves.toBeNull();
    await expect(store.getAccountThoughtSignature("call-account", "acct-A", GEMINI)).resolves.toBeNull();
  });

  it("a reset before installation drains only captures made after it", async () => {
    const store = await freshStore();
    const inert = inertPort();
    store.storeGeminiThoughtSignature("call-before", "OLD", "sess", GEMINI);
    await store.clearThoughtSignatures();
    store.storeGeminiThoughtSignature("call-after", "NEW", "sess", GEMINI);

    store.installThoughtSignaturePersistence(inert.port);
    await flush();

    expect(inert.keys()).toEqual(["call-after", "sess:call-after"]);
    expect(inert.upserts).toEqual(["NEW", "NEW"]);
    await expect(store.getGeminiThoughtSignature("call-before", "sess", GEMINI)).resolves.toBeNull();
  });

  it("prune ranks a late-landing older write by its capture time", async () => {
    const { store, inert } = await installedStore();
    const now = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(now - 1000);
    const release = inert.delayOpen();
    store.storeGeminiThoughtSignature("call-older", "OLDER", "sess", GEMINI);
    clock.mockReturnValue(now);
    // The newer capture is written first, then the older one lands.
    release();
    store.storeGeminiThoughtSignature("call-newer", "NEWER", "sess", GEMINI);
    await flush();
    expect(inert.upserts).toEqual(["NEWER", "NEWER", "OLDER", "OLDER"]);

    store.pruneForTests(1);

    expect(inert.keys()).toEqual(["call-newer", "sess:call-newer"]);
  });

  it("a capture arriving during a cold read still passes that reader's account and family checks", async () => {
    const { store, inert } = await installedStore();
    // The bare id is the last key this reader tries.
    const read = inert.holdRead("call-x");
    const reading = store.getProvenThoughtSignature("call-x", { accountId: "acct-A", model: GEMINI });
    await read.started;
    const release = inert.delayOpen();
    store.storeGeminiThoughtSignature("call-x", "SIG-B", "sess-b", GEMINI, "acct-B");
    read.release();
    await expect(reading).resolves.toBeNull();

    const familyRead = inert.holdRead("call-y");
    const geminiReading = store.getGeminiThoughtSignature("call-y", null, GEMINI);
    await familyRead.started;
    store.storeGeminiThoughtSignature("call-y", "SIG-CLAUDE", null, CLAUDE);
    familyRead.release();
    await expect(geminiReading).resolves.toBeNull();

    release();
    await flush();
    await expect(store.getGeminiThoughtSignature("call-x", null, GEMINI)).resolves.toBeNull();
    await expect(store.getProvenThoughtSignature("call-x", { accountId: "acct-A", model: GEMINI })).resolves.toBeNull();
    await expect(store.getProvenThoughtSignature("call-x", { accountId: "acct-B", sessionId: "sess-b", model: GEMINI })).resolves.toBe("SIG-B");
  });
});

describe("delayed port reads and clears against newer state", () => {
  const readers = [
    {
      name: "getGeminiThoughtSignature",
      rowKey: "call-r",
      capture: (store) => store.storeGeminiThoughtSignature("call-r", "OLD", null, GEMINI),
      read: (store) => store.getGeminiThoughtSignature("call-r", null, GEMINI),
      readSync: (store) => store.getGeminiThoughtSignatureSync("call-r", null, GEMINI),
    },
    {
      name: "getProvenThoughtSignature",
      rowKey: "call-r",
      capture: (store) => store.storeGeminiThoughtSignature("call-r", "OLD", null, GEMINI, "acct-A"),
      read: (store) => store.getProvenThoughtSignature("call-r", { accountId: "acct-A", model: GEMINI }),
      readSync: (store) => store.getProvenThoughtSignatureSync("call-r", { accountId: "acct-A", model: GEMINI }),
    },
    {
      name: "getAccountThoughtSignature",
      rowKey: "account.acct-A.gemini:call-r",
      capture: (store) => store.storeAccountThoughtSignature("call-r", "OLD", "acct-A", GEMINI),
      read: (store) => store.getAccountThoughtSignature("call-r", "acct-A", GEMINI),
      readSync: (store) => store.getAccountThoughtSignatureSync("call-r", "acct-A", GEMINI),
    },
  ];

  it.each(readers)("$name: a read answered after clear does not restore the cleared signature", async ({ rowKey, capture, read, readSync }) => {
    const { store, inert } = await installedStore();
    capture(store);
    store.clearThoughtSignatureMemory();
    // The held snapshot must be the row itself, not an earlier empty key.
    expect(inert.row(rowKey)).toMatchObject({ signature: "OLD" });
    const held = inert.holdRead(rowKey);
    const reading = read(store);
    await held.started;

    await store.clearThoughtSignatures();
    held.release();
    await reading;

    expect(inert.keys()).toEqual([]);
    expect(readSync(store)).toBeNull();
    await expect(read(store)).resolves.toBeNull();
  });

  it("a read answered after a newer capture does not put the older signature back", async () => {
    const { store, inert } = await installedStore();
    store.storeGeminiThoughtSignature("call-n", "OLD", null, GEMINI);
    store.clearThoughtSignatureMemory();
    const held = inert.holdRead("call-n");
    const reading = store.getGeminiThoughtSignature("call-n", null, GEMINI);
    await held.started;

    store.storeGeminiThoughtSignature("call-n", "NEW", null, GEMINI);
    held.release();
    await reading;

    expect(inert.row("call-n")).toMatchObject({ signature: "NEW" });
    expect(store.getGeminiThoughtSignatureSync("call-n", null, GEMINI)).toBe("NEW");
  });

  it("expired-row cleanup from a delayed read does not delete a newer capture", async () => {
    const { store, inert } = await installedStore();
    const now = Date.now();
    inert.seed("call-e", { signature: "EXPIRED", family: "gemini", createdAt: now - 2 * HOUR, expiresAt: now - HOUR });
    const held = inert.holdRead("call-e");
    const reading = store.getGeminiThoughtSignature("call-e", null, GEMINI);
    await held.started;

    store.storeGeminiThoughtSignature("call-e", "NEW", null, GEMINI);
    held.release();
    await reading;
    await flush();

    expect(inert.row("call-e")).toMatchObject({ signature: "NEW" });
  });

  it("a delayed expired-row delete does not delete a capture written before it runs", async () => {
    const { store, inert } = await installedStore();
    const now = Date.now();
    inert.seed("call-d", { signature: "EXPIRED", family: "gemini", createdAt: now - 2 * HOUR, expiresAt: now - HOUR });
    // The cold read sees the dead row; its cleanup waits for the adapter open.
    const release = inert.delayOpen({ syncOpen: true });
    await expect(store.getGeminiThoughtSignature("call-d", null, GEMINI)).resolves.toBeNull();

    store.storeGeminiThoughtSignature("call-d", "NEW", null, GEMINI);
    expect(inert.row("call-d")).toMatchObject({ signature: "NEW" });
    release();
    await flush();

    expect(inert.row("call-d")).toMatchObject({ signature: "NEW" });
    store.clearThoughtSignatureMemory();
    await expect(store.getGeminiThoughtSignature("call-d", null, GEMINI)).resolves.toBe("NEW");
  });

  it("a delayed expired-row delete queued before a clear keeps the capture made after the clear", async () => {
    const { store, inert } = await installedStore();
    const now = Date.now();
    inert.seed("call-dc", { signature: "EXPIRED", family: "gemini", createdAt: now - 2 * HOUR, expiresAt: now - HOUR });
    inert.seed("call-other", { signature: "OLD", family: "gemini", createdAt: now, expiresAt: now + HOUR });
    const release = inert.delayOpen({ syncOpen: true });
    await expect(store.getGeminiThoughtSignature("call-dc", null, GEMINI)).resolves.toBeNull();

    const clearing = store.clearThoughtSignatures();
    store.storeGeminiThoughtSignature("call-dc", "NEW", null, GEMINI);
    release();
    await clearing;
    await flush();

    expect(inert.keys()).toEqual(["call-dc"]);
    expect(inert.row("call-dc")).toMatchObject({ signature: "NEW" });
    store.clearThoughtSignatureMemory();
    await expect(store.getGeminiThoughtSignature("call-dc", null, GEMINI)).resolves.toBe("NEW");
  });

  it("a read that loses the race to a newer capture serves the newer signature", async () => {
    const { store, inert } = await installedStore();
    store.storeGeminiThoughtSignature("call-s", "OLD", null, GEMINI);
    store.clearThoughtSignatureMemory();
    const held = inert.holdRead("call-s");
    const reading = store.getGeminiThoughtSignature("call-s", null, GEMINI);
    await held.started;

    store.storeGeminiThoughtSignature("call-s", "NEW", null, GEMINI);
    held.release();

    await expect(reading).resolves.toBe("NEW");
    expect(inert.row("call-s")).toMatchObject({ signature: "NEW" });
  });

  it("a capture made while clear is still pending stays persisted", async () => {
    const { store, inert } = await installedStore();
    store.storeGeminiThoughtSignature("call-c", "OLD", null, GEMINI);

    const clearing = store.clearThoughtSignatures();
    store.storeGeminiThoughtSignature("call-c", "NEW", null, GEMINI);
    await clearing;

    expect(inert.row("call-c")).toMatchObject({ signature: "NEW" });
  });
});

describe("the same lifecycle through the app port on private SQLite", () => {
  const originalDataDir = process.env.DATA_DIR;
  let dataDir;
  let store;
  let db;

  beforeAll(async () => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "signature-clear-race-"));
    process.env.DATA_DIR = dataDir;
    vi.resetModules();
    store = await import("../../open-sse/services/thoughtSignatureStore.js");
    const { installAppThoughtSignaturePersistence } = await import("../../src/sse/services/thoughtSignaturePersistence.js");
    installAppThoughtSignaturePersistence();
    db = await (await import("../../src/lib/db/driver.js")).getAdapter();
    db.run("INSERT INTO kv(scope, key, value) VALUES(?, ?, ?)", ["unrelated-scope", "keep", "\"kept\""]);
  });

  afterAll(() => {
    if (originalDataDir === undefined) delete process.env.DATA_DIR;
    else process.env.DATA_DIR = originalDataDir;
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  const signatureKeys = () => db.all("SELECT key FROM kv WHERE scope = ? ORDER BY key", [SCOPE]).map((row) => row.key);
  const unrelated = () => db.get("SELECT value FROM kv WHERE scope = ? AND key = ?", ["unrelated-scope", "keep"])?.value;

  // Both operations wait on one delayed adapter open and resume in call order.
  async function raceOnOpen(first, second) {
    const gate = deferred();
    mocks.openGate = gate.promise;
    const pending = [first(), second()];
    mocks.openGate = null;
    gate.resolve();
    await Promise.all(pending);
  }

  async function seedColdRow(id) {
    store.storeGeminiThoughtSignature(id, "OLD", null, GEMINI);
    expect(signatureKeys()).toContain(id);
    store.clearThoughtSignatureMemory();
  }

  it("a cold read queued after clear finds nothing, and other kv scopes survive", async () => {
    await seedColdRow("call-after-clear");

    await raceOnOpen(
      () => store.clearThoughtSignatures(),
      () => store.getGeminiThoughtSignature("call-after-clear", null, GEMINI),
    );

    expect(signatureKeys()).toEqual([]);
    expect(store.getGeminiThoughtSignatureSync("call-after-clear", null, GEMINI)).toBeNull();
    expect(unrelated()).toBe("\"kept\"");
  });

  it("a cold read queued before clear does not restore the cleared signature", async () => {
    await seedColdRow("call-before-clear");

    await raceOnOpen(
      () => store.getGeminiThoughtSignature("call-before-clear", null, GEMINI),
      () => store.clearThoughtSignatures(),
    );

    expect(signatureKeys()).toEqual([]);
    expect(unrelated()).toBe("\"kept\"");
    expect(store.getGeminiThoughtSignatureSync("call-before-clear", null, GEMINI)).toBeNull();
  });

  it("a capture made while clear is still pending stays persisted", async () => {
    const clearing = store.clearThoughtSignatures();
    store.storeGeminiThoughtSignature("call-during-clear", "NEW", null, GEMINI);
    await clearing;

    expect(signatureKeys()).toContain("call-during-clear");
    expect(unrelated()).toBe("\"kept\"");
  });
});
