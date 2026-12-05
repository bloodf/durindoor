// #2261 — the synchronous PostgreSQL adapter must keep its transaction depth
// balanced on every exit. Exercised through the REAL createSyncAdapter path
// (createPostgresAdapter without clientFactory) with an inert in-process fake
// of the pgSyncWorker bridge: no real PostgreSQL, no worker thread.
import { describe, it, expect, vi, beforeEach } from "vitest";

const HEADER_BYTES = 8;
const ops = [];
const failNext = new Map(); // op -> remaining failure count

vi.mock("node:worker_threads", async (importOriginal) => {
  const actual = await importOriginal();
  class FakeWorker {
    constructor(_path, { workerData }) {
      this.sab = workerData.sab;
      this.i32 = new Int32Array(this.sab, 0, 2);
    }
    postMessage(msg) {
      ops.push(msg.op === "query" ? `query:${msg.sql}` : msg.op);
      let status = 1;
      let body = {};
      const remaining = failNext.get(msg.op) || 0;
      if (remaining > 0) {
        failNext.set(msg.op, remaining - 1);
        status = 2;
        body = { message: `${msg.op} failed`, code: "XX000" };
      } else if (msg.op === "query") {
        body = { rows: [{ server_version_num: "160000", server_version: "16.0", x: 1 }], rowCount: 1 };
      }
      const bytes = Buffer.from(JSON.stringify(body), "utf8");
      bytes.copy(Buffer.from(this.sab, HEADER_BYTES, bytes.length));
      Atomics.store(this.i32, 1, bytes.length);
      // Non-zero status before Atomics.wait makes the wait return immediately.
      Atomics.store(this.i32, 0, status);
    }
    terminate() { return Promise.resolve(); }
  }
  return { ...actual, Worker: FakeWorker };
});

const { createPostgresAdapter } = await import("../../src/lib/db/adapters/pgAdapter.js");

async function openAdapter() {
  const db = await createPostgresAdapter({ url: "postgres://u:p@localhost/db" });
  ops.length = 0;
  return db;
}

function txOps() {
  return ops.filter((op) => op === "begin" || op === "commit" || op === "rollback");
}

// Outer + nested transaction on a healthy adapter: exactly one BEGIN/COMMIT.
function expectBalancedOuterNested(db) {
  ops.length = 0;
  const out = db.transaction(() => {
    db.run("UPDATE t SET a = ?", [1]);
    return db.transaction(() => db.get("SELECT ? AS x", [2]));
  });
  expect(out).toEqual(expect.objectContaining({ x: 1 }));
  expect(txOps()).toEqual(["begin", "commit"]);
  expect(ops).toContain("query:UPDATE t SET a = $1");
}

beforeEach(() => {
  ops.length = 0;
  failNext.clear();
});

describe("#2261 sync pg transaction depth stays balanced", () => {
  it("control: sync success commits once and nested scopes reuse the outer transaction", async () => {
    const db = await openAdapter();
    expectBalancedOuterNested(db);
    expectBalancedOuterNested(db);
  });

  it("control: sync throw rolls back once, preserves the error, and stays balanced", async () => {
    const db = await openAdapter();
    const boom = new Error("boom");
    expect(() => db.transaction(() => db.transaction(() => { throw boom; }))).toThrow(boom);
    expect(txOps()).toEqual(["begin", "rollback"]);
    expectBalancedOuterNested(db);
  });

  it("thenable callback rejects, rolls back exactly once, and leaves depth balanced", async () => {
    const db = await openAdapter();
    expect(() => db.transaction(() => Promise.resolve(1))).toThrow(
      "[DB][pg] transaction callback must be synchronous"
    );
    expect(txOps()).toEqual(["begin", "rollback"]);
    expectBalancedOuterNested(db);
  });

  it("nested thenable callback rolls back the outer transaction exactly once", async () => {
    const db = await openAdapter();
    expect(() => db.transaction(() => db.transaction(() => ({ then() {} })))).toThrow(
      "[DB][pg] transaction callback must be synchronous"
    );
    expect(txOps()).toEqual(["begin", "rollback"]);
    expectBalancedOuterNested(db);
  });

  it("commit failure rethrows the commit error, rolls back once, and leaves depth balanced", async () => {
    const db = await openAdapter();
    failNext.set("commit", 1);
    let caught;
    try {
      db.transaction(() => db.run("UPDATE t SET a = 1"));
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(Error);
    expect(caught.message).toBe("commit failed");
    expect(caught.code).toBe("XX000");
    expect(txOps()).toEqual(["begin", "commit", "rollback"]);
    expectBalancedOuterNested(db);
  });
});
