import { getAdapter, getAdapterSync } from "../driver.js";
import { isString } from "../../../shared/utils/typeChecks.js";

function isMissingTable(err) {
  return /no such table:\s*modelCapabilityOverrides/i.test(String(err?.message || err));
}

/**
 * Get a manual capability override for a provider/model/key.
 * @param {string | null} provider
 * @param {string | null} modelId
 * @param {string} overrideKey
 * @returns {Promise<any | null>}
 */
export async function getModelCapabilityOverride(provider, modelId, overrideKey) {
  if (!provider || !modelId || !overrideKey) return null;
  const db = await getAdapter();
  let row;
  try {
    row = db.get(
      `SELECT overrideValue FROM modelCapabilityOverrides WHERE provider = ? AND modelId = ? AND overrideKey = ?`,
      [provider, modelId, overrideKey]
    );
  } catch (err) {
    if (isMissingTable(err)) return null;
    throw err;
  }
  if (!row) return null;
  try {
    return JSON.parse(row.overrideValue);
  } catch {
    return row.overrideValue;
  }
}

/**
 * Set a manual capability override.
 * @param {string} provider
 * @param {string} modelId
 * @param {string} overrideKey
 * @param {any} overrideValue
 */
export async function setModelCapabilityOverride(provider, modelId, overrideKey, overrideValue) {
  if (!provider || !modelId || !overrideKey) return;
  const db = await getAdapter();
  const value = isString(overrideValue) ? overrideValue : JSON.stringify(overrideValue);
  db.run(
    `INSERT INTO modelCapabilityOverrides(provider, modelId, overrideKey, overrideValue, refreshedAt)
     VALUES(?, ?, ?, ?, datetime('now'))
     ON CONFLICT(provider, modelId, overrideKey) DO UPDATE SET
       overrideValue = excluded.overrideValue,
       refreshedAt = excluded.refreshedAt`,
    [provider, modelId, overrideKey, value]
  );
}

/**
 * Delete a manual capability override.
 * @param {string} provider
 * @param {string} modelId
 * @param {string} overrideKey
 */
export async function deleteModelCapabilityOverride(provider, modelId, overrideKey) {
  if (!provider || !modelId || !overrideKey) return;
  const db = await getAdapter();
  db.run(
    `DELETE FROM modelCapabilityOverrides WHERE provider = ? AND modelId = ? AND overrideKey = ?`,
    [provider, modelId, overrideKey]
  );
}
/** Imported metadata shares the override authority without becoming membership. */
export async function getImportedModelMetadata() {
  // Enrichment must not start a database, migration, timer or provider lookup.
  // Canonical readers open their existing stores before requesting this snapshot.
  let db;
  try { db = getAdapterSync(); } catch { return {}; }
  const result = {};
  for (const row of db.all("SELECT provider, modelId, overrideValue FROM modelCapabilityOverrides WHERE overrideKey = 'modelsDev'")) {
    (result[row.provider] ||= {})[row.modelId] = JSON.parse(row.overrideValue);
  }
  return result;
}

export function writeImportedModelMetadata(db, provider, modelId, metadata) {
  const row = db.get("SELECT overrideValue FROM modelCapabilityOverrides WHERE provider = ? AND modelId = ? AND overrideKey = 'modelsDev'", [provider, modelId]);
  const previous = row ? JSON.parse(row.overrideValue) : {};
  const present = Object.fromEntries(Object.entries(metadata).filter(([, value]) => value !== null));
  const value = { ...previous, ...present, caps: { ...previous.caps, ...metadata.caps } };
  db.run(`INSERT INTO modelCapabilityOverrides(provider, modelId, overrideKey, overrideValue, refreshedAt)
    VALUES(?, ?, 'modelsDev', ?, datetime('now')) ON CONFLICT(provider, modelId, overrideKey)
    DO UPDATE SET overrideValue = excluded.overrideValue, refreshedAt = excluded.refreshedAt`,
  [provider, modelId, JSON.stringify(value)]);
}
