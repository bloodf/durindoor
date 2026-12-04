/**
 * Provider connection deletion and its safety guards.
 *
 * Concern boundary: removing connection rows together with the state that
 * references them (auto-ping opt-ins, antigravity rotation rows, priorities).
 *
 * Invariants (all checked inside the same synchronous transaction as the
 * DELETE, so a failed guard persists nothing):
 * - A connection with an active quota reservation cannot be deleted.
 * - A connection that is the last scoped account of an API key cannot be
 *   deleted: FK cascade would silently broaden that key to every account
 *   (`API_KEY_SCOPE_WOULD_BROADEN`).
 * - Auto-ping entries and antigravity rotation rows are removed with the row,
 *   and the provider's remaining priorities are renumbered 1..N.
 */
import { getAdapter } from "../../driver.js";
import { deleteAntigravityRotationRows } from "../../../antigravity/leaseSql.js";
import { assertNoActiveQuotaReservationsForTargetSync } from "../quotaReservationsRepo.js";
import { reorderInTx, updateAutoPingEntryInTx } from "./storage.js";

/**
 * A scoped key with this as its last relation would become unrestricted after
 * FK cascade. Operators must clear the key restriction intentionally first.
 *
 * HAVING repeats the aggregates instead of naming SELECT aliases: SQLite allows
 * an alias there, PostgreSQL does not (`column "relationCount" does not exist`),
 * and that error aborted every provider-connection delete on the PG engine.
 */
function assertDeletionDoesNotBroadenScopedKeys(db, connectionIds) {
  if (!connectionIds.length) return;
  const placeholders = connectionIds.map(() => "?").join(", ");
  const rows = db.all(
    `SELECT apiKeyId
     FROM apiKeyProviderConnections
     GROUP BY apiKeyId
     HAVING COUNT(*) = SUM(CASE WHEN connectionId IN (${placeholders}) THEN 1 ELSE 0 END)`,
    connectionIds
  );
  if (rows.length) {
    const error = new Error("Cannot delete provider connection: it is the last scoped account for an API key. Clear that key's provider-account restriction first.");
    error.code = "API_KEY_SCOPE_WOULD_BROADEN";
    throw error;
  }
}

export async function deleteProviderConnection(id) {
  const db = await getAdapter();
  let ok = false;
  db.transaction(() => {
    assertNoActiveQuotaReservationsForTargetSync(db, { connectionIds: [id] });
    const row = db.get(`SELECT provider FROM providerConnections WHERE id = ?`, [id]);
    if (!row) return;
    assertDeletionDoesNotBroadenScopedKeys(db, [id]);
    updateAutoPingEntryInTx(db, row.provider, id, false, null);
    db.run(`DELETE FROM providerConnections WHERE id = ?`, [id]);
    deleteAntigravityRotationRows(db, [id]);
    reorderInTx(db, row.provider);
    ok = true;
  });
  return ok;
}

export function deleteProviderConnectionsByProviderInTx(db, providerId) {
    const rows = db.all(`SELECT id FROM providerConnections WHERE provider = ?`, [providerId]);
    for (let offset = 0; offset < rows.length; offset += 1024) {
      assertNoActiveQuotaReservationsForTargetSync(db, {
        connectionIds: rows.slice(offset, offset + 1024).map((row) => row.id)
      });
    }
    assertDeletionDoesNotBroadenScopedKeys(db, rows.map((row) => row.id));
    for (const row of rows) updateAutoPingEntryInTx(db, providerId, row.id, false, null);
    const ids = rows.map((row) => row.id);
    db.run(`DELETE FROM providerConnections WHERE provider = ?`, [providerId]);
    deleteAntigravityRotationRows(db, ids);
    return rows.length;
}

export async function deleteProviderConnectionsByProvider(providerId) {
  const db = await getAdapter();
  let count = 0;
  db.transaction(() => { count = deleteProviderConnectionsByProviderInTx(db, providerId); });
  return count;
}
