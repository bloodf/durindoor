// PostgreSQL adapter — same `adapter` interface as the SQLite adapters
// (`run`, `get`, `all`, `exec`, `transaction`, `close`, `flush`,
// `checkpoint`). Repos stay unchanged: they call those methods
// synchronously, the way better-sqlite3 does.
//
// Production path: a worker thread owns a `pg.Pool` (max 1) and the
// parent blocks on `Atomics.wait` for each query. That matches the
// existing SQLite contract (the event loop already blocks on
// better-sqlite3). Tests inject `clientFactory` and stay async.
//
// Dialect translations the adapter owns:
//   - SQLite DML (`INSERT OR IGNORE`, `datetime('now')`, `COLLATE NOCASE`)
//   - `?` placeholders → `$1, $2, ...`
//   - `RETURNING` on known BIGSERIAL tables so `lastInsertRowid` works

import { AsyncLocalStorage } from "node:async_hooks";
import { Worker } from "node:worker_threads";
import { fileURLToPath } from "node:url";
import fs from "node:fs";
import path from "node:path";
import pg from "pg";
import { rewriteSqliteDml } from "../dialects/postgres/dmlRewrite.js";
import { isFunction } from "../../../shared/utils/typeChecks.js";

const { Client } = pg;

// The async client path must agree with the synchronous worker and SQLite.
pg.types.setTypeParser(20, Number);
pg.types.setTypeParser(1700, Number);

const AUTINCREMENT_TABLES = new Map([
  ["usageHistory", "id"],
  ["tokenSaverEvents", "id"],
  ["pgCutoverLog", "id"],
]);

// Resolving the worker asset has to survive bundling. Webpack rewrites
// `import.meta.url` and replaces `new URL(...)` with a shim object that is NOT
// a real URL, so `fileURLToPath` rejects it with "The 'path' argument must be
// of type string or an instance of URL. Received an instance of URL". That
// threw inside the PG adapter, so openActiveAdapter treated the cluster as
// unusable and silently served the pre-cutover SQLite file while settings
// still said postgres.
//
// Source-level tests cannot catch this: unbundled, `new URL(...)` really is a
// URL and the first candidate works. Try each candidate and require the file
// to exist on disk — the only check that holds for both the unbundled and the
// packaged shapes.
let workerPath = null;
function resolveWorkerPath() {
  if (workerPath) return workerPath;
  const candidates = [];

  // Unbundled (dev, tests, plain node): a genuine file: URL.
  try {
    candidates.push(fileURLToPath(new URL("./pgSyncWorker.cjs", import.meta.url)));
  } catch {
    // Bundled: the shim is not a URL. Fall through to the packaged layout.
  }

  // Packaged: the CLI build ships the worker with its own source tree, and the
  // server runs with the app directory as its working directory.
  candidates.push(path.join(process.cwd(), "src/lib/db/adapters/pgSyncWorker.cjs"));

  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) {
      workerPath = candidate;
      return workerPath;
    }
  }
  throw new Error(`[DB][pg] could not locate pgSyncWorker.cjs (tried: ${candidates.join(", ")})`);
}
const SAB_BYTES = 8 * 1024 * 1024;
const HEADER_BYTES = 8;
const MAX_RESULT_BYTES = 32 * 1024 * 1024;
const WAIT_MS = 120_000;

function rewritePlaceholders(sql) {
  if (!sql || sql.indexOf("?") === -1) return sql;
  let out = "";
  let pi = 0;
  let inSingle = false;
  for (let i = 0; i < sql.length; i += 1) {
    const ch = sql[i];
    if (ch === "'") {
      if (inSingle && sql[i + 1] === "'") {
        out += "''";
        i += 1;
        continue;
      }
      inSingle = !inSingle;
      out += ch;
      continue;
    }
    if (ch === "?" && !inSingle) {
      pi += 1;
      out += `$${pi}`;
      continue;
    }
    out += ch;
  }
  return out;
}

function detectAutoincrementReturning(sql) {
  if (!/^\s*INSERT\b/i.test(sql)) return null;
  const into = sql.match(/INSERT\s+INTO\s+("?[\w]+"?)/i);
  if (!into) return null;
  const rawName = into[1].replace(/"/g, "");
  const col = AUTINCREMENT_TABLES.get(rawName);
  if (!col) return null;
  if (/\bRETURNING\b/i.test(sql)) return null;
  return col;
}

function prepareSql(sql) {
  const rewrittenDml = rewriteSqliteDml(sql);
  const rewritten = rewritePlaceholders(rewrittenDml);
  const returningCol = detectAutoincrementReturning(rewritten);
  const finalSql = returningCol
    ? rewritten.replace(/;?\s*$/, "") + ` RETURNING "${returningCol}"`
    : rewritten;
  return { finalSql, returningCol };
}

function paramsObj(params) {
  if (params == null) return undefined;
  if (Array.isArray(params) && params.length === 0) return undefined;
  return params;
}

function sanitizePgError(err) {
  const message = String(err && err.message || err)
    .replace(/postgres(?:ql)?:\/\/[^\s]+/gi, "postgres://***");
  const out = new Error(message);
  if (err && err.code) out.code = err.code;
  return out;
}

function appendSslmode(url, sslmode) {
  const mode = sslmode || process.env.DURINDOOR_PG_SSLMODE;
  if (!mode) return url;
  if (/[?&]sslmode=/i.test(url)) return url;
  return url + (url.indexOf("?") === -1 ? "?" : "&") + "sslmode=" + encodeURIComponent(mode);
}

function createSyncBridge(url) {
  const sab = new SharedArrayBuffer(SAB_BYTES);
  const i32 = new Int32Array(sab, 0, 2);
  const worker = new Worker(resolveWorkerPath(), { workerData: { url, sab } });
  let closed = false;

  function sendAndWait(msg) {
    Atomics.store(i32, 0, 0);
    worker.postMessage(msg);
    if (Atomics.wait(i32, 0, 0, WAIT_MS) === "timed-out") {
      throw new Error("[DB][pg] query timed out");
    }
  }

  function call(msg) {
    if (closed) throw new Error("[DB][pg] adapter is closed");
    sendAndWait(msg);
    let status = Atomics.load(i32, 0);
    let json;
    if (status === 3) {
      const resultBytes = Atomics.load(i32, 1);
      if (resultBytes <= SAB_BYTES - HEADER_BYTES || resultBytes > MAX_RESULT_BYTES) {
        throw new Error("[DB][pg] query result exceeds the 32 MiB transport limit");
      }
      const resultBuffer = new SharedArrayBuffer(resultBytes);
      sendAndWait({ op: "read-result", resultBuffer });
      status = Atomics.load(i32, 0);
      if (Atomics.load(i32, 1) === 0) json = Buffer.from(resultBuffer).toString("utf8");
    }
    if (json === undefined) {
      const len = Atomics.load(i32, 1);
      json = len ? Buffer.from(sab, HEADER_BYTES, len).toString("utf8") : "";
    }
    const parsed = json ? JSON.parse(json) : {};
    if (status !== 1) throw sanitizePgError(parsed);
    return parsed;
  }

  return {
    query(sql, params) {
      return call({ op: "query", sql, params: paramsObj(params) || [] });
    },
    exec(sql) {
      return call({ op: "exec", sql });
    },
    begin() {
      return call({ op: "begin" });
    },
    commit() {
      return call({ op: "commit" });
    },
    rollback() {
      return call({ op: "rollback" });
    },
    async close() {
      if (closed) return;
      closed = true;
      try { call({ op: "close" }); } catch { /* noop */ }
      try { await worker.terminate(); } catch { /* noop */ }
    },
  };
}

function mapRunResult(res, returningCol) {
  const lastInsertRowid = returningCol && res.rows && res.rows[0]
    ? Number(res.rows[0][returningCol])
    : null;
  return { changes: res.rowCount ?? 0, lastInsertRowid };
}

function capabilitiesOf(serverVersionNum, serverVersion) {
  return Object.freeze({
    // Real transactions exist; quota reservations take a FOR UPDATE lock.
    sharedFileTransactions: true,
    isPostgres: true,
    serverVersionNum,
    serverVersion,
  });
}

async function readServerVersion(queryFn) {
  let serverVersionNum = 0;
  let serverVersion = "unknown";
  try {
    const r = await queryFn("SHOW server_version_num");
    const row = r.rows && r.rows[0];
    serverVersionNum = parseInt(row && row.server_version_num, 10) || 0;
    const v = await queryFn("SHOW server_version");
    const vrow = v.rows && v.rows[0];
    serverVersion = (vrow && vrow.server_version) || "unknown";
  } catch (e) {
    serverVersion = `unknown (${e.message})`;
  }
  return { serverVersionNum, serverVersion };
}

/**
 * Open a PG adapter. `options.url` is a libpq connection string.
 *
 * @param {{ url: string, sslmode?: string, clientFactory?: () => any }} options
 *   `clientFactory` is the unit-test seam (async `pg.Client` mock).
 *   Production omits it and uses the sync worker bridge.
 * Opening an existing database/schema does not prove fresh installation, even
 * when _meta or billing counters are empty. This adapter does not create either
 * namespace, so it deliberately supplies no takeFreshDatabase claim. A future
 * provisioning path must own exclusive CREATE DATABASE/SCHEMA and initialize
 * completeness before exposing that namespace to writers.
 */
export async function createPostgresAdapter({ url, sslmode, clientFactory } = {}) {
  if (!url) throw new Error("[DB][pg] url is required");
  const connStr = appendSslmode(url, sslmode);

  if (clientFactory) {
    return createAsyncAdapter(connStr, clientFactory);
  }
  return createSyncAdapter(connStr);
}

async function createSyncAdapter(connStr) {
  const bridge = createSyncBridge(connStr);
  const { serverVersionNum, serverVersion } = await readServerVersion(async (sql) =>
    bridge.query(sql)
  );

  let txDepth = 0;

  function run(sql, params = []) {
    const { finalSql, returningCol } = prepareSql(sql);
    const res = bridge.query(finalSql, params);
    return mapRunResult(res, returningCol);
  }

  function get(sql, params = []) {
    const { finalSql } = prepareSql(sql);
    const res = bridge.query(finalSql, params);
    return res.rows[0];
  }

  function all(sql, params = []) {
    const { finalSql } = prepareSql(sql);
    const res = bridge.query(finalSql, params);
    return res.rows;
  }

  function exec(sql) {
    const rewritten = rewriteSqliteDml(sql);
    bridge.exec(rewritten);
  }

  // Balanced-depth invariant: every scope that increments txDepth decrements it
  // exactly once on every exit (success, throw, thenable rejection, commit
  // failure), and only the outer scope (nested === false) issues BEGIN and then
  // exactly one of COMMIT or ROLLBACK. Rollback follows a failed COMMIT once, as
  // best-effort cleanup; the original error is always the one rethrown.
  // A depth that drifts below zero would make the next nested call issue its
  // own BEGIN; one left above zero would silently skip the next outer BEGIN.
  function transaction(fn) {
    const nested = txDepth > 0;
    if (!nested) bridge.begin();
    txDepth += 1;
    let result;
    let failed = false;
    let error;
    try {
      result = fn();
      if (result && isFunction(result.then)) {
        failed = true;
        error = new Error("[DB][pg] transaction callback must be synchronous");
      }
    } catch (e) {
      failed = true;
      error = e;
    } finally {
      txDepth -= 1;
    }
    if (nested) {
      if (failed) throw error;
      return result;
    }
    if (!failed) {
      try {
        bridge.commit();
        return result;
      } catch (e) {
        error = e;
      }
    }
    try { bridge.rollback(); } catch { /* noop */ }
    throw error;
  }

  return Object.freeze({
    driver: "pg",
    capabilities: capabilitiesOf(serverVersionNum, serverVersion),
    run,
    get,
    all,
    exec,
    transaction,
    close: () => bridge.close(),
    flush() { /* durable */ },
    async checkpoint() { /* no WAL */ },
    raw: null,
  });
}

async function createAsyncAdapter(connStr, clientFactory) {
  const client = clientFactory
    ? clientFactory({ connectionString: connStr, keepAlive: true })
    : new Client({ connectionString: connStr, keepAlive: true });
  await client.connect();

  const { serverVersionNum, serverVersion } = await readServerVersion((sql) =>
    client.query(sql)
  );

  function run(sql, params = []) {
    const { finalSql, returningCol } = prepareSql(sql);
    return (async () => {
      const res = await client.query(finalSql, paramsObj(params));
      return mapRunResult(res, returningCol);
    })();
  }

  function get(sql, params = []) {
    const { finalSql } = prepareSql(sql);
    return (async () => {
      const res = await client.query(finalSql, paramsObj(params));
      return res.rows[0];
    })();
  }

  function all(sql, params = []) {
    const { finalSql } = prepareSql(sql);
    return (async () => {
      const res = await client.query(finalSql, paramsObj(params));
      return res.rows;
    })();
  }

  function exec(sql) {
    const rewritten = rewriteSqliteDml(sql);
    const statements = rewritten
      .split(/;\s*(?=\n|$)/m)
      .map((s) => s.trim())
      .filter(Boolean);
    return (async () => {
      for (const stmt of statements) {
        if (stmt) await client.query(stmt);
      }
    })();
  }

  // The one shared client carries one transaction at a time. Every scope (the
  // client, or an open transaction) queues the transactions started directly
  // inside it, so neither top-level transactions nor sibling savepoints can
  // interleave. AsyncLocalStorage tells a nested call from a concurrent one.
  const txScope = new AsyncLocalStorage();
  const clientScope = { open: true, parent: null, tail: Promise.resolve() };

  function transaction(fn) {
    let parent = txScope.getStore() ?? clientScope;
    // Work scheduled by a finished transaction must not reuse its savepoints.
    while (!parent.open) parent = parent.parent;
    const result = parent.tail.then(() => runTransaction(parent, fn));
    parent.tail = result.catch(() => {});
    return result;
  }

  // Wait for nested calls the callback did not await before ending its scope.
  async function closeScope(scope) {
    let tail;
    do {
      tail = scope.tail;
      await tail;
    } while (tail !== scope.tail);
    scope.open = false;
  }

  async function runTransaction(parent, fn) {
    const nested = parent !== clientScope;
    const scope = { open: true, parent, tail: Promise.resolve() };
    const sp = `sp_${Math.random().toString(36).slice(2)}`;
    if (!nested) await client.query("BEGIN");
    try {
      await client.query(`SAVEPOINT ${sp}`);
      let result;
      try {
        result = await txScope.run(scope, async () => fn());
      } finally {
        await closeScope(scope);
      }
      await client.query(`RELEASE SAVEPOINT ${sp}`);
      if (!nested) await client.query("COMMIT");
      return result;
    } catch (e) {
      try {
        await client.query(`ROLLBACK TO SAVEPOINT ${sp}`);
        await client.query(`RELEASE SAVEPOINT ${sp}`);
      } catch { /* noop */ }
      if (!nested) {
        try { await client.query("ROLLBACK"); } catch { /* noop */ }
      }
      throw e;
    }
  }

  async function close() {
    if (client && !client._ending) {
      client._ending = true;
      try { await client.end(); } catch { /* idempotent */ }
    }
  }

  return Object.freeze({
    driver: "pg",
    capabilities: capabilitiesOf(serverVersionNum, serverVersion),
    run,
    get,
    all,
    exec,
    transaction,
    close,
    flush() { /* no-op */ },
    async checkpoint() { /* no-op */ },
    raw: client,
  });
}

export { rewritePlaceholders, prepareSql, appendSslmode };
