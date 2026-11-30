import { v4 as uuidv4 } from "uuid";
import { getAdapter } from "../driver.js";
import { parseJson, stringifyJson } from "../helpers/jsonCol.js";
import { QUOTA_WRITE_LOCK_SQL, QUOTA_WRITE_LOCK_SQL_PG } from "./quotaSql.js";
import { validateComboInvariant } from "@/lib/combos/invariants.js";

// Extract the persisted invariant shape from a combo payload. Accepts the
// fields under `invariant` or as top-level `allowedProviders` /
// `allowedModelFamilies`. Returns null when no constraint is declared.
import { isObject, isString } from "../../../shared/utils/typeChecks.js";
function normalizeInvariant(data) {
  const src =
  data.invariant && isObject(data.invariant) && !Array.isArray(data.invariant) ?
  data.invariant :
  data;
  const allowedProviders = Array.isArray(src.allowedProviders) ?
  src.allowedProviders.filter((v) => isString(v)) :
  [];
  const allowedModelFamilies = Array.isArray(src.allowedModelFamilies) ?
  src.allowedModelFamilies.filter((v) => isString(v)) :
  [];
  if (allowedProviders.length === 0 && allowedModelFamilies.length === 0) return null;
  return { allowedProviders, allowedModelFamilies };
}
export class ComboMemberError extends Error {}

/**
 * Exact-name conflict: another combo already stores this exact name.
 *
 * The repository raises it from inside the combo graph write transaction, so
 * the managed layer can map it onto its own client error shape instead of
 * letting a raw driver failure escape as a server fault.
 */
export class ComboNameConflictError extends Error {
  constructor(message = "Combo name already exists") {
    super(message);
    this.name = "ComboNameConflictError";
  }
}

// Serialize graph reads with all combo writers on shared database engines.
function lockComboGraph(db) {
  if (db.driver === "pg") {
    if (!db.get(QUOTA_WRITE_LOCK_SQL_PG)) throw new Error("Combo storage is not initialized");
  } else if (db.run(QUOTA_WRITE_LOCK_SQL).changes !== 1) {
    throw new Error("Combo storage is not initialized");
  }
}

/**
 * Exact-name write invariant of the combo graph.
 *
 * A combo name is unique per exact spelling. The check runs inside the
 * `lockComboGraph` transaction, never outside it: a check that runs before the
 * lock is a time-of-check/time-of-use race, and two writers (a create/create
 * pair, or two renames onto the same name) would both pass it and only one
 * of them would survive the write. Inside the lock the check and the write are
 * one unit, so the loser is reported as a conflict instead of reaching the
 * statement.
 *
 * The comparison is deliberately case-sensitive. Management keeps exact-name
 * semantics, `getComboForModel` resolves an exact name first and only then
 * falls back to a case-insensitive match, and a NOCASE uniqueness rule would
 * change what a deliberately mixed-case name means. `name = ?` uses the
 * column's default BINARY collation, so "Fast" and "fast" stay two rows.
 *
 * `excludeId` is the row that keeps the name. A rename only conflicts with a
 * *different* row holding the same exact name. A legacy install can hold two
 * rows with the same exact name, so the check only runs when the stored name
 * actually changes: a non-name edit of such a row must not be blocked, and it
 * must not rewrite or drop the other row.
 *
 * @throws {ComboNameConflictError} when another row already stores `name`.
 */
function assertExactNameAvailable(db, name, excludeId) {
  const conflict = db.get(`SELECT id FROM combos WHERE name = ? AND id <> ?`, [name, excludeId]);
  if (conflict) throw new ComboNameConflictError();
}

// Resolve names as routing does (exact first, then case-insensitive). Scan the
// whole graph because a rename can change resolution in another component.
function validateComboCycles(db, proposed) {
  const existing = db.all(`SELECT * FROM combos ORDER BY createdAt ASC, id ASC`).map(rowToCombo);
  const next = existing.filter((row) => row.id !== proposed.id).concat(proposed);
  function cyclicRoots(rows) {
    rows.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
    const resolve = (name) => isString(name) && (rows.find((row) => row.name === name) ||
      rows.find((row) => row.name.toLowerCase() === name.toLowerCase()));
    function hasCycle(combo, active, done) {
      if (active.has(combo.id)) return true;
      if (done.has(combo.id)) return false;
      active.add(combo.id);
      for (const model of combo.models) {
        const ref = !isString(model) && model?.kind === "combo-ref" ? model : null;
        const nested = (ref?.comboId && rows.find((row) => row.id === ref.comboId)) ||
          resolve(isString(model) ? model : ref?.comboName || ref?.model);
        if (nested && hasCycle(nested, active, done)) return true;
      }
      active.delete(combo.id);
      done.add(combo.id);
      return false;
    }
    return new Set(rows.filter((row) => hasCycle(row, new Set(), new Set())).map((row) => row.id));
  }
  const before = cyclicRoots(existing);
  const after = cyclicRoots(next);
  if (after.has(proposed.id) || [...after].some((id) => !before.has(id))) {
    throw new ComboMemberError("Combo cycle detected");
  }
}

// Members preserve established string `models` routing while carrying optional
// selection weights. Legacy rows read as weight 1; supplied weights are strict.
export function normalizeComboMembers(models, members) {
  const ids = Array.isArray(models) ? models : [];
  if (members === undefined || members === null) return ids.map((id) => ({ id, weight: 1 }));
  if (!Array.isArray(members) || members.length !== ids.length) throw new ComboMemberError("Combo members must match models");
  const saved = new Map();
  for (const member of members) {
    if (!member || !(isString(member.id) || (isObject(member.id) && member.id.kind === "combo-ref")) || !Number.isFinite(member.weight) || member.weight < 0) {
      throw new ComboMemberError("Each combo member weight must be a positive finite number or zero");
    }
    const key = JSON.stringify(member.id);
    const occurrences = saved.get(key) || [];
    occurrences.push(member.weight);
    saved.set(key, occurrences);
  }
  if (members.length && !members.some((member) => member.weight > 0)) throw new ComboMemberError("At least one combo member must have positive weight");
  const normalized = ids.map((id) => {
    const occurrences = saved.get(JSON.stringify(id));
    if (!occurrences?.length) throw new ComboMemberError("Combo members must match models");
    return { id, weight: occurrences.shift() };
  });
  if ([...saved.values()].some((occurrences) => occurrences.length)) throw new ComboMemberError("Combo members must match models");
  return normalized;
}

// A `models`-only patch (add/remove/reorder from the dashboard) must not silently
// reset weights to 1 for surviving members — only an explicit `members` payload
// (over)writes weights.
function mergeMembersOnModelsPatch(models, priorMembers) {
  const byId = new Map();
  for (const member of priorMembers || []) {
    const occurrences = byId.get(JSON.stringify(member.id)) || [];
    occurrences.push(member.weight);
    byId.set(JSON.stringify(member.id), occurrences);
  }
  return models.map((id) => ({ id, weight: byId.get(JSON.stringify(id))?.shift() ?? 1 }));
}

// Empty / omitted allow-lists mean unrestricted. IDs are de-duplicated so the
// stored policy has one canonical shape and later relation filters can only
// intersect it, never replace it.
function normalizeAllowedConnectionIds(value) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((id) => isString(id) && id.length > 0))];
}

// Steps removed by the opt-in auto-prune live in the kv store (one row per
// combo id) instead of a new column, so SQLite and PostgreSQL share the path and
// no migration is needed. Each record: { step, model, provider, prunedAt, reason, weight }.
const PRUNED_STEPS_SCOPE = "comboPrunedSteps";
const NO_LOG_SCOPE = "comboNoLog";

function withNoLog(db, row) {
  const combo = rowToCombo(row);
  if (!combo) return null;
  return { ...combo, noLog: !!db.get(`SELECT value FROM kv WHERE scope = ? AND key = ? AND value = ?`, [NO_LOG_SCOPE, combo.id, "true"]) };
}

function writeNoLog(db, id, noLog) {
  db.run(`DELETE FROM kv WHERE scope = ? AND key = ?`, [NO_LOG_SCOPE, id]);
  if (noLog === true) db.run(`INSERT INTO kv(scope, key, value) VALUES(?, ?, ?)`, [NO_LOG_SCOPE, id, "true"]);
}

function normalizePrunedSteps(value) {
  if (!Array.isArray(value)) return [];
  return value.filter((entry) => isObject(entry) && isString(entry.model) && entry.model).map((entry) => ({
    step: Number.isInteger(entry.step) && entry.step >= 0 ? entry.step : 0,
    model: entry.model,
    provider: isString(entry.provider) ? entry.provider : null,
    prunedAt: isString(entry.prunedAt) ? entry.prunedAt : null,
    reason: isString(entry.reason) ? entry.reason : "",
    weight: Number.isFinite(entry.weight) && entry.weight >= 0 ? entry.weight : 1
  }));
}

function readPrunedSteps(db, comboId) {
  const row = db.get(`SELECT value FROM kv WHERE scope = ? AND key = ?`, [PRUNED_STEPS_SCOPE, comboId]);
  return row ? normalizePrunedSteps(parseJson(row.value, [])) : [];
}

function writePrunedSteps(db, comboId, steps) {
  if (steps.length === 0) {
    db.run(`DELETE FROM kv WHERE scope = ? AND key = ?`, [PRUNED_STEPS_SCOPE, comboId]);
    return;
  }
  db.run(
    `INSERT INTO kv(scope, key, value) VALUES(?, ?, ?) ON CONFLICT(scope, key) DO UPDATE SET value = excluded.value`,
    [PRUNED_STEPS_SCOPE, comboId, stringifyJson(steps)]
  );
}

/** Nullable relational prompt. Omitted updates preserve; explicit invalid values clear. */
export function normalizeComboCustomPrompt(value) {
  return isString(value) ? value.trim() || null : null;
}

function rowToCombo(row) {
  if (!row) return null;
  const models = parseJson(row.models, []);
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    customPrompt: normalizeComboCustomPrompt(row.customPrompt),
    models,
    members: normalizeComboMembers(models, parseJson(row.members, null)),
    invariant: row.invariant ? parseJson(row.invariant, null) : null,
    capabilities: row.capabilities ? parseJson(row.capabilities, null) : null,
    allowedConnectionIds: normalizeAllowedConnectionIds(parseJson(row.allowedConnectionIds, [])),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
}

export async function getCombos() {
  const db = await getAdapter();
  const rows = db.all(`SELECT * FROM combos ORDER BY createdAt ASC`);
  const pruned = new Map(db.all(`SELECT key, value FROM kv WHERE scope = ?`, [PRUNED_STEPS_SCOPE])
    .map((entry) => [entry.key, normalizePrunedSteps(parseJson(entry.value, []))]));
  return rows.map((row) => ({ ...withNoLog(db, row), prunedSteps: pruned.get(row.id) || [] }));
}

export async function getComboById(id) {
  const db = await getAdapter();
  const row = db.get(`SELECT * FROM combos WHERE id = ?`, [id]);
  return row ? { ...withNoLog(db, row), prunedSteps: readPrunedSteps(db, id) } : null;
}

export async function getComboByName(name) {
  const db = await getAdapter();
  const row = db.get(`SELECT * FROM combos WHERE name = ?`, [name]);
  return withNoLog(db, row);
}

// Routing accepts user-entered combo names case-insensitively, but management
// keeps exact-name semantics for duplicate and policy checks. Exact matches win
// over case collisions; fallback order is stable across SQLite adapters.
export async function getComboForModel(name) {
  const db = await getAdapter();
  let row = db.get(`SELECT * FROM combos WHERE name = ?`, [name]);
  if (!row) {
    row = db.get(
      `SELECT * FROM combos WHERE name = ? COLLATE NOCASE ORDER BY createdAt ASC, id ASC LIMIT 1`,
      [name]
    );
  }
  return withNoLog(db, row);
}

/**
 * Create a combo.
 *
 * The exact name is claimed inside the combo graph write transaction, under
 * the shared graph lock, so a concurrent create of the same exact name cannot
 * pass the claim and then persist anyway.
 *
 * @throws {ComboNameConflictError} when another combo already stores the
 * exact name.
 * @throws {ComboMemberError} when the member payload does not match the models.
 */
export async function createCombo(data) {
  if (Object.hasOwn(data, "models") && !Array.isArray(data.models)) {
    throw new ComboMemberError("Combo models must be an array");
  }
  const db = await getAdapter();
  const now = new Date().toISOString();
  const invariant = normalizeInvariant(data);
  const combo = {
    id: uuidv4(),
    name: data.name,
    kind: data.kind || null,
    customPrompt: normalizeComboCustomPrompt(data.customPrompt),
    models: data.models || [],
    members: normalizeComboMembers(data.models || [], data.members),
    invariant,
    capabilities: data.capabilities || null,
    allowedConnectionIds: normalizeAllowedConnectionIds(data.allowedConnectionIds),
    prunedSteps: [],
    noLog: data.noLog === true,
    createdAt: now,
    updatedAt: now
  };
  // Reject a violating combo before the write so nothing is persisted.
  validateComboInvariant({ ...combo, ...(invariant || {}) });
  db.transaction(() => {
    lockComboGraph(db);
    // Claim the exact name inside the graph lock, before the row is written,
    // so a concurrent create cannot pass the check and then persist anyway.
    assertExactNameAvailable(db, combo.name, combo.id);
    validateComboCycles(db, combo);
    db.run(
      `INSERT INTO combos(id, name, kind, models, members, invariant, capabilities, allowedConnectionIds, customPrompt, createdAt, updatedAt) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [combo.id, combo.name, combo.kind, stringifyJson(combo.models), stringifyJson(combo.members), invariant ? stringifyJson(invariant) : null, combo.capabilities ? stringifyJson(combo.capabilities) : null, stringifyJson(combo.allowedConnectionIds), combo.customPrompt, combo.createdAt, combo.updatedAt]
    );
    writeNoLog(db, combo.id, combo.noLog);
  });
  return combo;
}

/**
 * Update a combo.
 *
 * A new exact name is claimed inside the combo graph write transaction, under
 * the shared graph lock, before the row is updated and before the name-based
 * grants follow it. An update that keeps the stored name never re-claims it,
 * so a non-name edit of a legacy duplicate row is neither blocked nor
 * rewritten.
 *
 * @throws {ComboNameConflictError} when another combo already stores the
 * exact name the update asks for.
 * @throws {ComboMemberError} when the member payload does not match the models.
 */
export async function updateCombo(id, data) {
  if (Object.hasOwn(data, "models") && !Array.isArray(data.models)) {
    throw new ComboMemberError("Combo models must be an array");
  }
  const db = await getAdapter();
  let result = null;
  db.transaction(() => {
    lockComboGraph(db);
    const row = db.get(`SELECT * FROM combos WHERE id = ?`, [id]);
    if (!row) return;
    // prunedSteps is written only by pruneComboSteps / restorePrunedSteps.
    const merged = { ...withNoLog(db, row), ...data, prunedSteps: readPrunedSteps(db, id), updatedAt: new Date().toISOString() };
    // The graph must hold the stored row, not the body. `merged.id` stays on
    // the stored row so `validateComboCycles` replaces that row instead of
    // adding a second one with the same name, and `merged.createdAt` stays
    // on the stored date so the graph keeps the stored order: the graph sorts
    // by `createdAt ASC, id ASC` and resolves a case-insensitive name to the
    // first matching row in that order, the rule `getComboForModel` applies
    // at runtime. A body-supplied date would move the edited row in that
    // order, so one reference could resolve to a different combo during the
    // check than it does during routing.
    merged.id = row.id;
    merged.createdAt = row.createdAt;
    const priorMembers = rowToCombo(row).members;
    merged.models = Array.isArray(data.models) ? data.models : merged.models;
    merged.members = data.members !== undefined ?
    normalizeComboMembers(merged.models, data.members) :
    Array.isArray(data.models) ?
    mergeMembersOnModelsPatch(merged.models, priorMembers) :
    priorMembers;
    merged.customPrompt = Object.hasOwn(data, "customPrompt") ? normalizeComboCustomPrompt(data.customPrompt) : normalizeComboCustomPrompt(row.customPrompt);
    merged.members = normalizeComboMembers(merged.models, merged.members);
    // Re-derive the invariant from the merged combo (a caller may set or
    // replace it) and validate the merged targets before persisting.
    const invariant = normalizeInvariant(merged) || merged.invariant || null;
    merged.invariant = invariant;
    merged.allowedConnectionIds = normalizeAllowedConnectionIds(merged.allowedConnectionIds);
    // A rename claims the exact name inside the graph lock, before the row is
    // updated and before the grants follow it. The check only runs when the
    // stored name actually changes, so a non-name edit of a legacy duplicate
    // is neither blocked nor rewritten.
    if (merged.name !== row.name && isString(merged.name)) {
      assertExactNameAvailable(db, merged.name, row.id);
    }
    validateComboInvariant({ ...merged, ...(invariant || {}) });
    validateComboCycles(db, merged);
    db.run(
      `UPDATE combos SET name = ?, kind = ?, models = ?, members = ?, invariant = ?, capabilities = ?, allowedConnectionIds = ?, customPrompt = ?, updatedAt = ? WHERE id = ?`,
      [merged.name, merged.kind, stringifyJson(merged.models || []), stringifyJson(merged.members), invariant ? stringifyJson(invariant) : null, merged.capabilities ? stringifyJson(merged.capabilities) : null, stringifyJson(merged.allowedConnectionIds), merged.customPrompt, merged.updatedAt, id]
    );
    if (row.name !== merged.name) renameComboGrants(db, row.name, merged.name);
    writeNoLog(db, id, merged.noLog);
    result = merged;
  });
  return result;
}

// An empty `allowedCombos` means "all combos", so a key that loses its last grant
// keeps this marker. Combo names cannot contain spaces or parentheses.
const REVOKED_COMBO_GRANT = "(deleted combo)";

// Keep name-based grants attached to the combo within the rename transaction.
function renameComboGrants(db, oldName, newName) {
  for (const key of db.all(`SELECT id, allowedCombos FROM apiKeys`)) {
    const allowed = parseJson(key.allowedCombos, []);
    if (!Array.isArray(allowed) || !allowed.includes(oldName)) continue;
    db.run(`UPDATE apiKeys SET allowedCombos = ? WHERE id = ?`, [
      stringifyJson(allowed.map((entry) => entry === oldName ? newName : entry)), key.id
    ]);
  }
}

// Grants hold combo names and the request gate matches them exactly. A left-over
// name would grant any later combo that reuses it (decolua/9router#4947).
function revokeComboGrants(db, name) {
  for (const key of db.all(`SELECT id, allowedCombos FROM apiKeys`)) {
    const allowed = parseJson(key.allowedCombos, []);
    if (!Array.isArray(allowed) || !allowed.includes(name)) continue;
    const remaining = allowed.filter((entry) => entry !== name);
    db.run(`UPDATE apiKeys SET allowedCombos = ? WHERE id = ?`, [
      stringifyJson(remaining.length ? remaining : [REVOKED_COMBO_GRANT]),
      key.id
    ]);
  }
}

export async function deleteCombo(id) {
  const db = await getAdapter();
  let deleted = false;
  db.transaction(() => {
    lockComboGraph(db);
    const combo = db.get(`SELECT name FROM combos WHERE id = ?`, [id]);
    if (!combo) return;
    deleted = (db.run(`DELETE FROM combos WHERE id = ?`, [id])?.changes ?? 0) > 0;
    if (!deleted) return;
    db.run(`DELETE FROM kv WHERE scope = ? AND key = ?`, [PRUNED_STEPS_SCOPE, id]);
    db.run(`DELETE FROM kv WHERE scope = ? AND key = ?`, [NO_LOG_SCOPE, id]);
    revokeComboGrants(db, combo.name);
  });
  return deleted;
}

function persistSteps(db, row, models, members, now) {
  const combo = rowToCombo(row);
  const next = { ...combo, models, members: normalizeComboMembers(models, members), updatedAt: now };
  validateComboInvariant({ ...next, ...(combo.invariant || {}) });
  validateComboCycles(db, next);
  db.run(`UPDATE combos SET models = ?, members = ?, updatedAt = ? WHERE id = ?`, [stringifyJson(next.models), stringifyJson(next.members), now, row.id]);
  return next;
}

/**
 * Move stale steps off a combo and record them as prunedSteps. `stale` is
 * [{ model, provider }]. A combo is never left with zero steps: when every
 * step would go, nothing changes and `skipped` is "would-empty".
 * @returns {Promise<{ pruned: object[], skipped: null|"would-empty"|"not-found"|"none" }>}
 */
export async function pruneComboSteps(id, stale, { reason = "Model no longer in the provider's live catalog", now = new Date().toISOString() } = {}) {
  const db = await getAdapter();
  const providerByModel = new Map((Array.isArray(stale) ? stale : []).filter((s) => s && isString(s.model)).map((s) => [s.model, s.provider ?? null]));
  let outcome = { pruned: [], skipped: "not-found" };
  db.transaction(() => {
    lockComboGraph(db);
    const row = db.get(`SELECT * FROM combos WHERE id = ?`, [id]);
    if (!row) return;
    const combo = rowToCombo(row);
    const doomed = combo.models.map((model, index) => providerByModel.has(model) ? index : -1).filter((index) => index >= 0);
    if (doomed.length === 0) { outcome = { pruned: [], skipped: "none" }; return; }
    if (doomed.length >= combo.models.length) { outcome = { pruned: [], skipped: "would-empty" }; return; }
    const keep = combo.members.filter((_, index) => !doomed.includes(index));
    // Pruning must not leave only zero-weight members.
    if (!keep.some((member) => member.weight > 0)) { outcome = { pruned: [], skipped: "would-empty" }; return; }
    const pruned = doomed.map((index) => ({
      step: index,
      model: combo.models[index],
      provider: providerByModel.get(combo.models[index]),
      prunedAt: now,
      reason,
      weight: combo.members[index].weight
    }));
    persistSteps(db, row, keep.map((member) => member.id), keep, now);
    writePrunedSteps(db, id, [...readPrunedSteps(db, id), ...pruned]);
    outcome = { pruned, skipped: null };
  });
  return outcome;
}

/**
 * Put pruned steps back at their original position (clamped). `models`
 * limits the restore to those model ids; omitted restores every record. A
 * step whose model was already on the combo before restore is dropped from the record
 * without being added twice. Returns null when the combo does not exist.
 * @returns {Promise<{ combo: object, restored: object[] }|null>}
 */
export async function restorePrunedSteps(id, { models: only = null, now = new Date().toISOString() } = {}) {
  const db = await getAdapter();
  let result = null;
  db.transaction(() => {
    lockComboGraph(db);
    const row = db.get(`SELECT * FROM combos WHERE id = ?`, [id]);
    if (!row) return;
    const combo = rowToCombo(row);
    const records = readPrunedSteps(db, id);
    const wanted = Array.isArray(only) ? new Set(only) : null;
    const selected = records.filter((record) => !wanted || wanted.has(record.model)).sort((a, b) => a.step - b.step);
    const rest = records.filter((record) => !selected.includes(record));
    const models = [...combo.models];
    const existingModels = new Set(models);
    const members = [...combo.members];
    const restored = [];
    for (const record of selected) {
      if (existingModels.has(record.model)) continue;
      const at = Math.min(record.step, models.length);
      models.splice(at, 0, record.model);
      members.splice(at, 0, { id: record.model, weight: record.weight });
      restored.push(record);
    }
    const next = restored.length ? persistSteps(db, row, models, members, now) : combo;
    writePrunedSteps(db, id, rest);
    result = { combo: { ...next, prunedSteps: rest }, restored };
  });
  return result;
}
