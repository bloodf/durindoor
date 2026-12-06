/**
 * Model-lock helpers for connection-level flat `modelLock_*` fields.
 *
 * Pure functions over a connection record: key construction, active/expiry
 * checks, and the update objects used to set or clear locks. No I/O.
 */

/** Prefix for model lock flat fields on connection record */
export const MODEL_LOCK_PREFIX = "modelLock_";

/** Special key used when no model is known (account-level lock) */
export const MODEL_LOCK_ALL = `${MODEL_LOCK_PREFIX}__all`;

/** Build the flat field key for a model lock */
export function getModelLockKey(model) {
  return model ? `${MODEL_LOCK_PREFIX}${model}` : MODEL_LOCK_ALL;
}

/**
 * Check whether an exact-model or account-wide lock is still active.
 * Each applicable timestamp is validated independently so an expired exact
 * lock cannot mask an active account-wide lock.
 *
 * @param {object} connection - Provider connection containing flat lock fields.
 * @param {string|null} model - Requested model, or null for an account-wide lock.
 * @returns {boolean} Whether either applicable lock expires in the future.
 */
export function isModelLockActive(connection, model) {
  const now = Date.now();
  const exactExpiry = new Date(connection[getModelLockKey(model)] || "").getTime();
  const accountExpiry = new Date(connection[MODEL_LOCK_ALL] || "").getTime();
  const exactActive = Number.isFinite(exactExpiry) && exactExpiry > now;
  const accountActive = Number.isFinite(accountExpiry) && accountExpiry > now;
  return exactActive || accountActive;
}

/** Return the later applicable exact/account lock for one requested model. */
export function getActiveModelLockUntil(connection, model, now = Date.now()) {
  if (!connection) return null;
  const candidates = [connection[getModelLockKey(model)], connection[MODEL_LOCK_ALL]].
  map((value) => ({ value, timestamp: new Date(value || "").getTime() })).
  filter((entry) => Number.isFinite(entry.timestamp) && entry.timestamp > now);
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.timestamp - a.timestamp);
  return new Date(candidates[0].timestamp).toISOString();
}

/**
 * Get earliest active model lock expiry across all modelLock_* fields.
 * Used for UI cooldown display.
 */
export function getEarliestModelLockUntil(connection) {
  if (!connection) return null;
  let earliest = null;
  const now = Date.now();
  for (const [key, val] of Object.entries(connection)) {
    if (!key.startsWith(MODEL_LOCK_PREFIX) || !val) continue;
    const t = new Date(val).getTime();
    if (t <= now) continue;
    if (!earliest || t < earliest) earliest = t;
  }
  return earliest ? new Date(earliest).toISOString() : null;
}

/**
 * Build update object to set a model lock on a connection.
 */
export function buildModelLockUpdate(model, cooldownMs) {
  const key = getModelLockKey(model);
  return { [key]: new Date(Date.now() + cooldownMs).toISOString() };
}

/**
 * Build update object to clear all model locks on a connection.
 */
export function buildClearModelLocksUpdate(connection) {
  const cleared = {};
  for (const key of Object.keys(connection)) {
    if (key.startsWith(MODEL_LOCK_PREFIX)) cleared[key] = null;
  }
  return cleared;
}
