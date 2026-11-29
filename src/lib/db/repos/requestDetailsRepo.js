import { registerShutdownFlusher } from "../../shutdown.js";
import { getAdapter } from "../driver.js";
import { parseJson, stringifyJson } from "../helpers/jsonCol.js";
import { isString, runtimeTypeName } from "../../../shared/utils/typeChecks.js";

const DEFAULT_MAX_RECORDS = 200;
const DEFAULT_BATCH_SIZE = 20;
const DEFAULT_FLUSH_INTERVAL_MS = 5000;
const CONFIG_CACHE_TTL_MS = 5000;

let cachedConfig = null;
let cachedConfigTs = 0;

/**
 * Resolve request-detail persistence independently from ENABLE_REQUEST_LOGS,
 * which controls diagnostic files under logs/. An explicit feature env value
 * overrides the canonical dashboard setting; unset or empty values defer to it.
 *
 * @param {object | undefined} settings merged settings row
 * @param {object} env environment variables, injectable for tests
 * @returns {boolean}
 */
export function resolveObservabilityEnabled(settings, env = process.env) {
  const raw = env.OBSERVABILITY_ENABLED;
  if (raw !== undefined && raw.trim() !== "") return raw.trim().toLowerCase() === "true";
  return settings?.enableObservability === true;
}

async function getObservabilityConfig() {
  if (cachedConfig && Date.now() - cachedConfigTs < CONFIG_CACHE_TTL_MS) return cachedConfig;
  try {
    const { getSettings } = await import("./settingsRepo.js");
    const settings = await getSettings();
    const enabled = resolveObservabilityEnabled(settings);
    cachedConfig = {
      enabled,
      maxRecords: settings.observabilityMaxRecords || parseInt(process.env.OBSERVABILITY_MAX_RECORDS || String(DEFAULT_MAX_RECORDS), 10),
      batchSize: settings.observabilityBatchSize || parseInt(process.env.OBSERVABILITY_BATCH_SIZE || String(DEFAULT_BATCH_SIZE), 10),
      flushIntervalMs: settings.observabilityFlushIntervalMs || parseInt(process.env.OBSERVABILITY_FLUSH_INTERVAL_MS || String(DEFAULT_FLUSH_INTERVAL_MS), 10),
    };
  } catch {
    cachedConfig = {
      enabled: false,
      maxRecords: DEFAULT_MAX_RECORDS,
      batchSize: DEFAULT_BATCH_SIZE,
      flushIntervalMs: DEFAULT_FLUSH_INTERVAL_MS,
    };
  }
  cachedConfigTs = Date.now();
  return cachedConfig;
}

let writeBuffer = [];
let flushTimer = null;
let flushInFlight = null;
let disposed = false;
let failedFlushes = 0;
const MAX_FLUSH_RETRIES = 3;
const MAX_BUFFERED_ROWS = 1000;


function generateDetailId(model) {
  const timestamp = new Date().toISOString();
  const random = Math.random().toString(36).substring(2, 8);
  const modelPart = model ? model.replace(/[^a-zA-Z0-9-]/g, "-") : "unknown";
  return `${timestamp}-${random}-${modelPart}`;
}

function payloadMetadata(value) {
  if (value == null) return { redacted: true, version: 1, present: false, type: "none" };
  const type = value instanceof Uint8Array ? "bytes" : runtimeTypeName(value);
  let bytes;
  try {
    bytes = value instanceof Uint8Array
      ? value.byteLength
      : Buffer.byteLength(isString(value) ? value : JSON.stringify(value), "utf8");
  } catch {
    // Non-serializable payloads still receive a stable content-free sentinel.
  }
  const metadata = {
    redacted: true,
    version: 1,
    present: true,
    type
  };
  if (Number.isSafeInteger(bytes)) metadata.bytes = bytes;
  return metadata;
}

function flushToDatabase() {
  if (flushInFlight) return flushInFlight;
  if (writeBuffer.length === 0) return Promise.resolve();
  flushInFlight = drainWriteBuffer().finally(() => {flushInFlight = null;});
  return flushInFlight;
}

async function drainWriteBuffer() {
  let items = [];
  try {
    // Drain entire buffer (loop in case more pushed during await)
    while (writeBuffer.length > 0) {
      items = writeBuffer.splice(0, writeBuffer.length);
      const db = await getAdapter();
      const config = await getObservabilityConfig();

      db.transaction(() => {
        for (const item of items) {
          if (!item.id) item.id = generateDetailId(item.model);
          if (!item.timestamp) item.timestamp = new Date().toISOString();

          const record = {
            id: item.id,
            provider: item.provider || null,
            model: item.model || null,
            connectionId: item.connectionId || null,
            timestamp: item.timestamp,
            status: item.status || null,
            latency: item.latency || {},
            tokens: item.tokens || {},
            pxpipe: item.pxpipe || undefined,
            request: payloadMetadata(item.request),
            providerRequest: payloadMetadata(item.providerRequest),
            providerResponse: payloadMetadata(item.providerResponse),
            response: payloadMetadata(item.response)
          };

          db.run(
            `INSERT INTO requestDetails(id, timestamp, provider, model, connectionId, status, data) VALUES(?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET timestamp = excluded.timestamp, provider = excluded.provider, model = excluded.model, connectionId = excluded.connectionId, status = excluded.status, data = excluded.data`,
            [record.id, record.timestamp, record.provider, record.model, record.connectionId, record.status, stringifyJson(record)]
          );
        }

        const cnt = db.get(`SELECT COUNT(*) as c FROM requestDetails`);
        if (cnt && cnt.c > config.maxRecords) {
          db.run(
            `DELETE FROM requestDetails WHERE id IN (SELECT id FROM requestDetails ORDER BY timestamp ASC LIMIT ?)`,
            [cnt.c - config.maxRecords]
          );
        }
      });
      items = [];
      failedFlushes = 0;
    }
  } catch (e) {
    console.error("[requestDetailsRepo] Batch write failed:", e);
    requeueFailedBatch(items);
  }
}

// Keep a failed batch for a bounded number of later flushes instead of dropping it
// silently; the buffer is capped so a dead database cannot grow memory without limit.
function requeueFailedBatch(items) {
  failedFlushes += 1;
  if (failedFlushes > MAX_FLUSH_RETRIES) {
    console.error(`[requestDetailsRepo] Dropping ${items.length} rows after ${MAX_FLUSH_RETRIES} failed flush retries`);
    failedFlushes = 0;
    return;
  }
  const room = Math.max(0, MAX_BUFFERED_ROWS - writeBuffer.length);
  const kept = items.slice(-room);
  if (kept.length < items.length) console.error(`[requestDetailsRepo] Dropping ${items.length - kept.length} rows over the ${MAX_BUFFERED_ROWS}-row retry cap`);
  writeBuffer.unshift(...kept);
  if (!disposed && !flushTimer && writeBuffer.length > 0) {
    flushTimer = setTimeout(() => {
      flushTimer = null;
      flushToDatabase().catch(() => {});
    }, DEFAULT_FLUSH_INTERVAL_MS);
    flushTimer.unref?.();
  }
}

export async function saveRequestDetail(detail) {
  if (disposed) return;
  const config = await getObservabilityConfig();
  if (!config.enabled || disposed) return;

  writeBuffer.push(detail);

  // A superseded instance (reload handoff) no longer owns exit/signal listeners,
  // so buffered rows would be lost on exit: persist right away.
  if (globalThis[SHUTDOWN_SLOT] !== registration) {
    if (flushTimer) {clearTimeout(flushTimer);flushTimer = null;}
    flushToDatabase().catch((e) => console.error("[requestDetailsRepo] flush err:", e));
    return;
  }

  // Trigger immediate flush if batch threshold reached.
  // flushToDatabase() drains entire buffer in a loop, so all pushes during await are persisted.
  if (writeBuffer.length >= config.batchSize) {
    if (flushTimer) {clearTimeout(flushTimer);flushTimer = null;}
    flushToDatabase().catch((e) => console.error("[requestDetailsRepo] flush err:", e));
  } else if (!flushTimer) {
    flushTimer = setTimeout(() => {
      flushTimer = null;
      flushToDatabase().catch(() => {});
    }, config.flushIntervalMs);
  }
}

/** Delete stored request details recorded before `cutoffIso`; returns the count removed. */
export async function pruneRequestDetailsOlderThan(cutoffIso) {
  const db = await getAdapter();
  const before = db.get(`SELECT COUNT(*) AS cnt FROM requestDetails WHERE timestamp < ?`, [cutoffIso]);
  db.run(`DELETE FROM requestDetails WHERE timestamp < ?`, [cutoffIso]);
  return Number(before?.cnt) || 0;
}

export async function getRequestDetails(filter = {}) {
  const db = await getAdapter();
  const conds = [];
  const params = [];

  if (filter.provider) {conds.push("provider = ?");params.push(filter.provider);}
  if (filter.model) {conds.push("model = ?");params.push(filter.model);}
  if (filter.connectionId) {conds.push("connectionId = ?");params.push(filter.connectionId);}
  if (filter.status) {conds.push("status = ?");params.push(filter.status);}
  if (filter.startDate) {conds.push("timestamp >= ?");params.push(new Date(filter.startDate).toISOString());}
  if (filter.endDate) {conds.push("timestamp <= ?");params.push(new Date(filter.endDate).toISOString());}

  const where = conds.length ? `WHERE ${conds.join(" AND ")}` : "";
  const cntRow = db.get(`SELECT COUNT(*) as c FROM requestDetails ${where}`, params);
  const totalItems = cntRow ? cntRow.c : 0;

  const page = filter.page || 1;
  const pageSize = filter.pageSize || 50;
  const totalPages = Math.ceil(totalItems / pageSize);
  const offset = (page - 1) * pageSize;

  const rows = db.all(
    `SELECT data FROM requestDetails ${where} ORDER BY timestamp DESC LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );
  const details = rows.map((r) => parseJson(r.data, {}));

  return {
    details,
    pagination: { page, pageSize, totalItems, totalPages, hasNext: page < totalPages, hasPrev: page > 1 }
  };
}

export async function getRequestDetailById(id) {
  const db = await getAdapter();
  const row = db.get(`SELECT data FROM requestDetails WHERE id = ?`, [id]);
  return row ? parseJson(row.data, null) : null;
}

const EXPORT_BATCH_SIZE = 500;

/**
 * Cheap COUNT(*) of requestDetails rows at or after `sinceIso`, for the
 * `totalAvailable`/`capped` fields of a bounded export. Never touches row data.
 * @param {string} sinceIso
 * @returns {Promise<number>}
 */
export async function countRequestDetailsSince(sinceIso) {
  const db = await getAdapter();
  const row = db.get(`SELECT COUNT(*) AS c FROM requestDetails WHERE timestamp >= ?`, [sinceIso]);
  return Number(row?.c) || 0;
}

/**
 * Yield up to `limit` requestDetails rows at or after `sinceIso`, newest
 * first, one row at a time. Reads in fixed-size LIMIT/OFFSET pages instead of
 * one LIMIT-bounded query so a streaming export's peak memory stays bounded
 * by one page rather than the full matching (possibly tens-of-thousands-row)
 * set — same shape as `getRequestDetails`'s pagination, minus the count.
 * @param {string} sinceIso
 * @param {number} limit
 * @returns {AsyncGenerator<object>}
 */
export async function* iterateRequestDetailsSince(sinceIso, limit) {
  const db = await getAdapter();
  let offset = 0;
  let emitted = 0;
  while (emitted < limit) {
    const pageSize = Math.min(EXPORT_BATCH_SIZE, limit - emitted);
    const rows = db.all(
      `SELECT data FROM requestDetails WHERE timestamp >= ? ORDER BY timestamp DESC LIMIT ? OFFSET ?`,
      [sinceIso, pageSize, offset]
    );
    if (rows.length === 0) return;
    for (const row of rows) {
      yield parseJson(row.data, {});
      emitted++;
    }
    offset += rows.length;
    if (rows.length < pageSize) return;
  }
}

/**
 * Distinct provider ids present in the requestDetails log.
 * Reads only the `provider` column — deliberately avoids parsing every row's
 * full JSON blob, which can be hundreds of MB and previously caused OOM in
 * /api/usage/providers.
 * @returns {Promise<string[]>}
 */
export async function getDistinctProviders() {
  const db = await getAdapter();
  const rows = db.all(`SELECT DISTINCT provider FROM requestDetails WHERE provider IS NOT NULL ORDER BY provider ASC`);
  return rows.map((r) => r.provider);
}

const SHUTDOWN_SLOT = Symbol.for("durindoor.requestDetailsRepo.shutdown");
const SHUTDOWN_EVENTS = ["beforeExit", "SIGINT", "SIGTERM", "exit"];

async function flushPending() {
  if (flushTimer) {clearTimeout(flushTimer);flushTimer = null;}
  while (writeBuffer.length > 0 || flushInFlight) await flushToDatabase();
}

const _shutdownHandler = () => flushPending();
const unregisterFlusher = registerShutdownFlusher(flushPending);
const registration = { handler: _shutdownHandler, flush: flushPending, unregisterFlusher };

function removeShutdownListeners(handler) {
  for (const evt of SHUTDOWN_EVENTS) process.off(evt, handler);
}

/**
 * Release this module instance's process listeners and persist buffered rows.
 * Clears the pending flush timer, awaits any buffered/in-flight writes, removes
 * only this instance's beforeExit/SIGINT/SIGTERM/exit handlers, and clears the
 * global registration slot when this instance owns it. Call before closing the
 * DB adapter or deleting DATA_DIR (e.g. test teardown before vi.resetModules()).
 * @returns {Promise<void>}
 */
export async function disposeRequestDetailsRepo() {
  disposed = true;
  removeShutdownListeners(_shutdownHandler);
  if (globalThis[SHUTDOWN_SLOT] === registration) delete globalThis[SHUTDOWN_SLOT];
  try { await flushPending(); } finally { unregisterFlusher(); }
}

// Module reloads (HMR, vi.resetModules) create a new handler identity, so the
// active registration lives on globalThis: hand off from the previous instance
// (flush its buffer, drop only its listeners) instead of accumulating handlers.
function ensureShutdownHandler() {
  const previous = globalThis[SHUTDOWN_SLOT];
  if (previous && previous !== registration) {
    removeShutdownListeners(previous.handler);
    Promise.resolve().then(previous.flush)
      .catch(() => console.error("[requestDetailsRepo] previous instance flush failed"))
      .finally(() => previous.unregisterFlusher?.());
  }
  removeShutdownListeners(_shutdownHandler);
  for (const evt of SHUTDOWN_EVENTS) process.on(evt, _shutdownHandler);
  globalThis[SHUTDOWN_SLOT] = registration;
}

ensureShutdownHandler();
