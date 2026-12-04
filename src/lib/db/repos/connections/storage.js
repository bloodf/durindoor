/**
 * Common internal storage primitives for provider connections.
 *
 * Concern boundary: every connection concern module (crud, health, fallback
 * state, claims) depends on this module and on nothing else in
 * `repos/connections/` except the pure `health.js` rules. This module imports
 * no sibling concern module, so the graph stays acyclic and there is exactly
 * one instance of each primitive (no duplicated module/global state).
 *
 * Invariants:
 * - Every `*InTx` helper is synchronous and must run inside a caller's
 *   `db.transaction(() => ...)` callback; none of them opens a transaction or
 *   awaits anything.
 * - Writes always go through {@link upsert} → `connToRow`, so encryption is
 *   applied on every persisted row.
 * - {@link acquireConnectionWriteLock} takes SQLite's writer lock BEFORE any
 *   compare-and-swap read. In WAL mode a deferred read snapshot cannot be
 *   upgraded after another process commits, so reading first would break the
 *   refresh-context / revision fences.
 */
import { parseJson, stringifyJson } from "../../helpers/jsonCol.js";
import { QUOTA_WRITE_LOCK_SQL } from "../quotaSql.js";
import { rowToConn, connToRow, SENSITIVE_CONNECTION_FIELDS } from "./rowCodec.js";

export { rowToConn, connToRow, SENSITIVE_CONNECTION_FIELDS };

/** Settings key for each provider that supports auto-ping. */
export const AUTO_PING_SETTINGS_KEYS = {
  claude: "claudeAutoPing",
  codex: "codexAutoPing"
};

/**
 * Take the shared provider-connection writer lock inside a transaction.
 * Throws `message` (unchanged per caller) when the schema is not initialized.
 */
export function acquireConnectionWriteLock(db, message) {
  const lock = db.run(QUOTA_WRITE_LOCK_SQL);
  if ((lock.changes || 0) !== 1) throw new Error(message);
}

/** Decoded connection row for `id`, or null. Synchronous; use inside a transaction. */
export function readConnectionInTx(db, id) {
  return rowToConn(db.get(`SELECT * FROM providerConnections WHERE id = ?`, [id]));
}

export function upsert(db, c) {
  const r = connToRow(c);
  db.run(
    `INSERT INTO providerConnections(id, provider, authType, name, email, priority, isActive, data, createdAt, updatedAt)
     VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       provider=excluded.provider, authType=excluded.authType, name=excluded.name,
       email=excluded.email, priority=excluded.priority, isActive=excluded.isActive,
       data=excluded.data, updatedAt=excluded.updatedAt`,
    [r.id, r.provider, r.authType, r.name, r.email, r.priority, r.isActive, r.data, r.createdAt, r.updatedAt]
  );
}

// Internal sync reorder — must be called INSIDE a transaction
export function reorderInTx(db, providerId) {
  const list = db.all(`SELECT * FROM providerConnections WHERE provider = ?`, [providerId]).map(rowToConn);
  list.sort((a, b) => {
    const pDiff = (a.priority || 0) - (b.priority || 0);
    if (pDiff !== 0) return pDiff;
    return new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0);
  });
  list.forEach((c, i) => {
    db.run(`UPDATE providerConnections SET priority = ? WHERE id = ?`, [i + 1, c.id]);
  });
}

// `enabled`: undefined keeps the reactive flag. `schedule`: undefined keeps the
// stored schedule, null removes it, an object replaces it. Disabling a
// connection (enabled false, schedule null) clears both.
export function updateAutoPingEntryInTx(db, provider, connectionId, enabled, schedule = undefined) {
  const settingsKey = AUTO_PING_SETTINGS_KEYS[provider];
  if (!settingsKey) return null;
  const row = db.get(`SELECT data FROM settings WHERE id = 1`);
  const current = row ? parseJson(row.data, {}) : {};
  const currentConfig = current[settingsKey] || {};
  const connections = { ...(currentConfig.connections || {}) };
  if (enabled === true) connections[connectionId] = true;else
  if (enabled === false) delete connections[connectionId];
  const schedules = { ...(currentConfig.schedules || {}) };
  if (schedule) schedules[connectionId] = schedule;else
  if (schedule === null) delete schedules[connectionId];
  const config = { ...currentConfig, connections, schedules };
  db.run(
    `INSERT INTO settings(id, data) VALUES(1, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data`,
    [stringifyJson({ ...current, [settingsKey]: config })]
  );
  return { settingsKey, config };
}
