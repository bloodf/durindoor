/**
 * Durable Entra principal bindings (#1113).
 *
 * A verified Entra principal (tid, oid) is admitted through one local shadow
 * `apiKeys` row. The shadow is a complete, non-admin copy of the template key
 * that the signed groups select; its usage, history, counters, disabled state
 * and expiry belong to the shadow and are never reset. The shadow's `key` is
 * an opaque `entra:<uuid>` sentinel, not a credential: `validateApiKey` and
 * `rotateApiKey` refuse it, while `getApiKeyByKey` still resolves it for
 * downstream policy.
 *
 * The binding row is created once, in the same synchronous transaction as the
 * shadow and its provider scope. It has no foreign key, so a deleted shadow
 * leaves a tombstone and the principal is denied: nothing here recreates a
 * shadow, reactivates it, or re-provisions it on use. Only the explicit
 * operator call `reprovisionEntraPrincipal` changes an existing shadow, and
 * only in place.
 *
 * Expiry is bound twice. The binding keeps the template's full fingerprint,
 * canonical expiry included, plus that expiry as a baseline, so any change to
 * the template's expiry is drift. It also keeps a monotonic shadow-expiry
 * ceiling: an operator may shorten the shadow's expiry, each shortening seen
 * at admission lowers the ceiling in the same transaction, and a later
 * extension or removal past the ceiling is denied. Both expiry columns hold
 * JSON (`null` means no expiry); a missing or malformed value denies.
 *
 * Every error is an `EntraPolicyError` carrying a code and a status. Messages
 * never quote tokens, group ids, key ids, keys, or stored policy text, and
 * nothing is logged.
 */
import { randomUUID } from "node:crypto";
import { getAdapter } from "../driver.js";
import { canonicalizeApiKeyExpiresAt, isApiKeyExpired } from "../../../shared/utils/apiKeyExpiry.js";
import { isNumber, isRecord, isString } from "../../../shared/utils/typeChecks.js";
import {
  EntraPolicyError,
  sameEntraPolicyFingerprint,
  selectEntraTemplateId,
  snapshotEntraPolicy,
} from "../../entra/policyProjection.js";
import { GUID } from "../../entra/config.js";
import { ENTRA_SHADOW_KEY_PREFIX, isEntraShadowKey } from "./apiKeysRepo.js";

const CONTROL = /\p{Cc}/u;
const MAX_GROUPS = 256;

/** Sanitized principal error. `status` is 403 for denials, 503 for storage faults. */
export class EntraPrincipalError extends EntraPolicyError {
  constructor(code, status = 403) {
    super(code);
    this.name = "EntraPrincipalError";
    this.status = status;
  }
}

const deny = (code) => new EntraPrincipalError(code);
// GUID is anchored, so NUL and every other control character fail here,
// before any value reaches the shared bind sanitizer that would strip NUL.
const isGuid = (value) => isString(value) && !CONTROL.test(value) && GUID.test(value);
const isRowId = (value) => isString(value) && value.trim() !== "" && !CONTROL.test(value);
const isTrue = (value) => value === 1 || value === true;
const isFalse = (value) => value === 0 || value === false;
const bindingInvalid = () => deny("ENTRA_BINDING_INVALID");

/** Canonical expiry or null; anything that is not already canonical throws. */
function readCanonicalExpiry(value, onInvalid) {
  if (value === null) return null;
  if (!isString(value)) throw onInvalid();
  let canonical;
  try {
    canonical = canonicalizeApiKeyExpiresAt(value);
  } catch {
    throw onInvalid();
  }
  if (canonical !== value) throw onInvalid();
  return canonical;
}

/** A JSON expiry column of the binding: `null` (no expiry) or a canonical timestamp. */
function readExpiryColumn(raw) {
  if (!isString(raw)) throw bindingInvalid();
  let value;
  try {
    value = JSON.parse(raw);
  } catch {
    throw bindingInvalid();
  }
  return readCanonicalExpiry(value, bindingInvalid);
}

const encodeExpiry = (value) => JSON.stringify(value);
/** True when `a` ends later than `b`; null is no expiry, so later than any time. */
const endsLater = (a, b) => b !== null && (a === null || Date.parse(a) > Date.parse(b));
const earliest = (...values) => values.reduce((best, value) => (endsLater(best, value) ? value : best), null);

function readNow(now) {
  if (!isNumber(now) || !Number.isFinite(now)) throw deny("ENTRA_CLOCK_INVALID");
  return now;
}

function readConfig(config) {
  if (!isRecord(config) || !isGuid(config.tenantId) || !Array.isArray(config.groupMappings)) {
    throw deny("ENTRA_CONFIG_INVALID");
  }
  return config;
}

function readIdentity(principal, config) {
  if (!isRecord(principal) || !isGuid(principal.tid) || !isGuid(principal.oid)) throw deny("ENTRA_PRINCIPAL_INVALID");
  const tid = principal.tid.toLowerCase();
  if (tid !== config.tenantId.toLowerCase()) throw deny("ENTRA_PRINCIPAL_INVALID");
  return { tid, oid: principal.oid.toLowerCase() };
}

/** Signed groups as a sorted, lowercase set. Overage and malformed claims deny. */
function readGroups(principal) {
  if (Object.hasOwn(principal, "_claim_names") || Object.hasOwn(principal, "hasgroups")) throw deny("ENTRA_GROUPS_OVERAGE");
  const { groups } = principal;
  if (!Array.isArray(groups)) throw deny("ENTRA_GROUPS_INVALID");
  if (groups.length > MAX_GROUPS) throw deny("ENTRA_GROUPS_OVERAGE");
  const list = Array.from(groups);
  if (!list.every(isGuid)) throw deny("ENTRA_GROUPS_INVALID");
  return [...new Set(list.map((group) => group.toLowerCase()))].sort();
}

function readBinding(row, tid, oid) {
  // sameEntraPolicyFingerprint(x, x) is true only for a well-formed v1 value.
  if (!isRecord(row) || row.tid !== tid || row.oid !== oid || !isRowId(row.shadowApiKeyId) ||
    !isRowId(row.templateApiKeyId) || !sameEntraPolicyFingerprint(row.fingerprint, row.fingerprint) ||
    !sameEntraPolicyFingerprint(row.templateFingerprint, row.templateFingerprint) || !isString(row.lastGroups)) {
    throw bindingInvalid();
  }
  const templateExpiresAt = readExpiryColumn(row.templateExpiresAt);
  const shadowExpiresAtCeiling = readExpiryColumn(row.shadowExpiresAtCeiling);
  // The ceiling starts at the template expiry and only ever moves earlier.
  if (endsLater(shadowExpiresAtCeiling, templateExpiresAt)) throw bindingInvalid();
  let lastGroups;
  try {
    lastGroups = JSON.parse(row.lastGroups);
  } catch {
    throw deny("ENTRA_BINDING_INVALID");
  }
  if (!Array.isArray(lastGroups) || lastGroups.length > MAX_GROUPS || !Array.from(lastGroups).every(isGuid)) {
    throw deny("ENTRA_BINDING_INVALID");
  }
  return { ...row, lastGroups, templateExpiresAt, shadowExpiresAtCeiling };
}

function scopeOf(db, apiKeyId) {
  return db.all("SELECT connectionId FROM apiKeyProviderConnections WHERE apiKeyId = ?", [apiKeyId])
    .map((row) => row.connectionId);
}

/**
 * Authority fingerprint shared by template and shadow. Expiry is excluded
 * here only because an operator may shorten the shadow's; the template's
 * expiry is bound by its full fingerprint and the shadow's by the ceiling.
 */
function authorityOf(db, row) {
  const snapshot = snapshotEntraPolicy({
    policy: row.policy,
    allowedCombos: row.allowedCombos,
    dailyLimitTokens: row.dailyLimitTokens,
    expiresAt: null,
  }, scopeOf(db, row.id));
  return { snapshot, fingerprint: snapshot.fingerprint };
}

function isBoundShadow(db, apiKeyId) {
  return Boolean(db.get("SELECT 1 AS bound FROM entraPrincipals WHERE shadowApiKeyId = ?", [apiKeyId]));
}

/** Live template checks on the RAW row; malformed storage is never read as permissive. */
function loadTemplate(db, templateId, now) {
  if (!isRowId(templateId)) throw deny("ENTRA_MAPPING_INVALID");
  const row = db.get("SELECT * FROM apiKeys WHERE id = ?", [templateId]);
  if (!row) throw deny("ENTRA_TEMPLATE_MISSING");
  if (!isRecord(row) || row.id !== templateId || !isString(row.key)) throw deny("ENTRA_TEMPLATE_INVALID");
  if (isEntraShadowKey(row.key) || isBoundShadow(db, row.id)) throw deny("ENTRA_TEMPLATE_INVALID");
  if (isTrue(row.isAdmin)) throw deny("ENTRA_TEMPLATE_ADMIN");
  if (!isFalse(row.isAdmin)) throw deny("ENTRA_TEMPLATE_INVALID");
  if (isFalse(row.isActive)) throw deny("ENTRA_TEMPLATE_INACTIVE");
  if (!isTrue(row.isActive)) throw deny("ENTRA_TEMPLATE_INVALID");
  if (isApiKeyExpired(row.expiresAt, now)) throw deny("ENTRA_TEMPLATE_EXPIRED");
  // Validates every authority column, including the stored expiry text.
  const full = snapshotEntraPolicy(row, scopeOf(db, row.id));
  return { row, expiresAt: full.expiresAt, templateFingerprint: full.fingerprint, ...authorityOf(db, row) };
}

function loadShadow(db, binding) {
  const row = db.get("SELECT * FROM apiKeys WHERE id = ?", [binding.shadowApiKeyId]);
  if (!row) throw deny("ENTRA_SHADOW_MISSING");
  if (!isRecord(row) || row.id !== binding.shadowApiKeyId || !isEntraShadowKey(row.key)) throw deny("ENTRA_SHADOW_INVALID");
  if (isTrue(row.isAdmin)) throw deny("ENTRA_SHADOW_ADMIN");
  if (!isFalse(row.isAdmin)) throw deny("ENTRA_SHADOW_INVALID");
  return row;
}

/** The shadow's RAW stored expiry; malformed or non-canonical text denies. */
const readShadowExpiry = (shadow) => readCanonicalExpiry(shadow.expiresAt, () => deny("ENTRA_SHADOW_INVALID"));

function admit(db, binding, templateId, now) {
  if (binding.templateApiKeyId !== templateId) throw deny("ENTRA_POLICY_DRIFT");
  const shadow = loadShadow(db, binding);
  const shadowExpiry = readShadowExpiry(shadow);
  // Extension or removal past the ceiling is drift, even below the original.
  if (endsLater(shadowExpiry, binding.shadowExpiresAtCeiling)) throw deny("ENTRA_POLICY_DRIFT");
  if (shadowExpiry !== binding.shadowExpiresAtCeiling) {
    // A shortening is remembered before any later check can deny, and the
    // caller's transaction commits it even when admission is then denied.
    const lowered = db.run(
      "UPDATE entraPrincipals SET shadowExpiresAtCeiling = ?, updatedAt = ? WHERE tid = ? AND oid = ? AND shadowExpiresAtCeiling = ?",
      [encodeExpiry(shadowExpiry), new Date(now).toISOString(), binding.tid, binding.oid,
        encodeExpiry(binding.shadowExpiresAtCeiling)]
    );
    if ((lowered?.changes ?? 0) !== 1) throw bindingInvalid();
  }
  if (isFalse(shadow.isActive)) throw deny("ENTRA_SHADOW_DISABLED");
  if (!isTrue(shadow.isActive)) throw deny("ENTRA_SHADOW_INVALID");
  if (isApiKeyExpired(shadowExpiry, now)) throw deny("ENTRA_SHADOW_EXPIRED");
  const template = loadTemplate(db, templateId, now);
  const shadowAuthority = authorityOf(db, shadow);
  if (!sameEntraPolicyFingerprint(template.templateFingerprint, binding.templateFingerprint) ||
    template.expiresAt !== binding.templateExpiresAt ||
    !sameEntraPolicyFingerprint(template.fingerprint, binding.fingerprint) ||
    !sameEntraPolicyFingerprint(shadowAuthority.fingerprint, binding.fingerprint)) {
    throw deny("ENTRA_POLICY_DRIFT");
  }
  return { apiKeyId: shadow.id, key: shadow.key };
}

function provision(db, { tid, oid }, groups, templateId, now) {
  const { row, snapshot, expiresAt, fingerprint, templateFingerprint } = loadTemplate(db, templateId, now);
  const at = new Date(now).toISOString();
  const shadow = { apiKeyId: randomUUID(), key: `${ENTRA_SHADOW_KEY_PREFIX}${randomUUID()}` };
  db.run(
    "INSERT INTO apiKeys(id, key, name, machineId, isActive, allowedCombos, dailyLimitTokens, policy, expiresAt, isAdmin, createdAt) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    [shadow.apiKeyId, shadow.key, `Entra ${oid}`, null, 1, row.allowedCombos, row.dailyLimitTokens, row.policy,
      expiresAt, 0, at]
  );
  for (const connectionId of snapshot.providerConnectionIds) {
    db.run("INSERT INTO apiKeyProviderConnections(apiKeyId, connectionId) VALUES(?, ?)", [shadow.apiKeyId, connectionId]);
  }
  db.run(
    "INSERT INTO entraPrincipals(tid, oid, shadowApiKeyId, templateApiKeyId, fingerprint, templateFingerprint, templateExpiresAt, shadowExpiresAtCeiling, lastGroups, createdAt, updatedAt) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    [tid, oid, shadow.apiKeyId, templateId, fingerprint, templateFingerprint, encodeExpiry(expiresAt),
      encodeExpiry(expiresAt), JSON.stringify(groups), at, at]
  );
  return shadow;
}

function sanitize(error) {
  if (error instanceof EntraPolicyError) return error;
  return new EntraPrincipalError("ENTRA_PRINCIPAL_UNAVAILABLE", 503);
}

/**
 * Admit a verified principal through its shadow key, provisioning the shadow
 * on first use only.
 *
 * @param {{tid: string, oid: string, groups: string[]}} principal Verified token claims.
 * @param {{config: {tenantId: string, groupMappings: {groupId: string, apiKeyId: string}[]}, now?: number}} options
 * @returns {Promise<{apiKeyId: string, key: string}>}
 */
export async function resolveEntraPrincipal(principal, { config, now = Date.now() } = {}) {
  try {
    const at = readNow(now);
    const settings = readConfig(config);
    const identity = readIdentity(principal, settings);
    const groups = readGroups(principal);
    const templateId = selectEntraTemplateId(groups, settings.groupMappings);
    const db = await getAdapter();
    let outcome = null;
    db.transaction(() => {
      const stored = db.get("SELECT * FROM entraPrincipals WHERE tid = ? AND oid = ?", [identity.tid, identity.oid]);
      if (!stored) {
        outcome = { shadow: provision(db, identity, groups, templateId, at) };
        return;
      }
      const binding = readBinding(stored, identity.tid, identity.oid);
      // Once the signed groups select exactly one template (unmapped and
      // ambiguous groups were denied above, before this transaction), they
      // are kept even when admission is then denied, so an operator
      // re-provision follows the principal's current membership.
      if (JSON.stringify(binding.lastGroups) !== JSON.stringify(groups)) {
        db.run("UPDATE entraPrincipals SET lastGroups = ?, updatedAt = ? WHERE tid = ? AND oid = ?",
          [JSON.stringify(groups), new Date(at).toISOString(), identity.tid, identity.oid]);
      }
      try {
        outcome = { shadow: admit(db, binding, templateId, at) };
      } catch (error) {
        outcome = { error };
      }
    });
    if (outcome.error) throw outcome.error;
    return outcome.shadow;
  } catch (error) {
    throw sanitize(error);
  }
}

/**
 * Operator service: refresh an existing shadow from the live template that
 * its last signed groups select under the current mapping. In place only: the
 * shadow id, key, usage, history, counters and disabled state are untouched,
 * and a missing binding or shadow is denied rather than created. The new
 * expiry is the earliest of the stored ceiling, the shadow's current expiry
 * and the new template's, and it becomes the new ceiling: an expiry only ever
 * moves earlier, so an already expired shadow stays expired.
 *
 * @param {{tid: string, oid: string}} principal
 * @param {{config: object, now?: number}} options
 * @returns {Promise<{apiKeyId: string, key: string}>}
 */
export async function reprovisionEntraPrincipal(principal, { config, now = Date.now() } = {}) {
  try {
    const at = readNow(now);
    const settings = readConfig(config);
    const identity = readIdentity(principal, settings);
    const db = await getAdapter();
    let result = null;
    db.transaction(() => {
      const stored = db.get("SELECT * FROM entraPrincipals WHERE tid = ? AND oid = ?", [identity.tid, identity.oid]);
      if (!stored) throw deny("ENTRA_BINDING_MISSING");
      const binding = readBinding(stored, identity.tid, identity.oid);
      const shadow = loadShadow(db, binding);
      const templateId = selectEntraTemplateId(binding.lastGroups, settings.groupMappings);
      const { row, snapshot, expiresAt: templateExpiry, fingerprint, templateFingerprint } = loadTemplate(db, templateId, at);
      const expiresAt = earliest(binding.shadowExpiresAtCeiling, readShadowExpiry(shadow), templateExpiry);
      const updated = db.run(
        "UPDATE apiKeys SET allowedCombos = ?, dailyLimitTokens = ?, policy = ?, expiresAt = ?, isAdmin = 0 WHERE id = ? AND key = ?",
        [row.allowedCombos, row.dailyLimitTokens, row.policy, expiresAt, shadow.id, shadow.key]
      );
      if ((updated?.changes ?? 0) !== 1) throw deny("ENTRA_SHADOW_MISSING");
      db.run("DELETE FROM apiKeyProviderConnections WHERE apiKeyId = ?", [shadow.id]);
      for (const connectionId of snapshot.providerConnectionIds) {
        db.run("INSERT INTO apiKeyProviderConnections(apiKeyId, connectionId) VALUES(?, ?)", [shadow.id, connectionId]);
      }
      db.run(
        "UPDATE entraPrincipals SET templateApiKeyId = ?, fingerprint = ?, templateFingerprint = ?, templateExpiresAt = ?, shadowExpiresAtCeiling = ?, updatedAt = ? WHERE tid = ? AND oid = ?",
        [templateId, fingerprint, templateFingerprint, encodeExpiry(templateExpiry), encodeExpiry(expiresAt),
          new Date(at).toISOString(), identity.tid, identity.oid]
      );
      result = { apiKeyId: shadow.id, key: shadow.key };
    });
    return result;
  } catch (error) {
    throw sanitize(error);
  }
}

/**
 * Re-check the LOCAL authority of an already bound shadow key, for durable
 * internal rows (batch items) that run long after the original token was
 * verified. No token is read, verified, stored or replayed: the principal's
 * tenant must match the current config, and its last verified groups must
 * still select, under the current mapping, the template the binding was made
 * from. The same admission as {@link resolveEntraPrincipal} then rechecks the
 * shadow and template (active, non-admin, existing, full fingerprints,
 * provider scope, expiry ceiling) inside one synchronous transaction.
 *
 * Nothing is provisioned, re-provisioned, recreated or reset, and the stored
 * groups are not changed. The only write is the admission's monotonic expiry
 * ceiling, which is committed even when a later check denies.
 *
 * @param {string} apiKeyId Shadow apiKeys row id.
 * @param {{config: {tenantId: string, groupMappings: {groupId: string, apiKeyId: string}[]}, now?: number}} options
 * @returns {Promise<{apiKeyId: string, key: string}>}
 */
export async function revalidateEntraPrincipalKey(apiKeyId, { config, now = Date.now() } = {}) {
  try {
    const at = readNow(now);
    const settings = readConfig(config);
    if (!isRowId(apiKeyId)) throw deny("ENTRA_BINDING_INVALID");
    const db = await getAdapter();
    let outcome = null;
    db.transaction(() => {
      const stored = db.get("SELECT * FROM entraPrincipals WHERE shadowApiKeyId = ?", [apiKeyId]);
      if (!stored) throw deny("ENTRA_BINDING_MISSING");
      if (!isRecord(stored)) throw bindingInvalid();
      // A tenant switch strands every binding of the old tenant.
      const identity = readIdentity({ tid: stored.tid, oid: stored.oid }, settings);
      const binding = readBinding(stored, identity.tid, identity.oid);
      if (binding.shadowApiKeyId !== apiKeyId) throw bindingInvalid();
      try {
        const templateId = selectEntraTemplateId(binding.lastGroups, settings.groupMappings);
        outcome = { shadow: admit(db, binding, templateId, at) };
      } catch (error) {
        outcome = { error };
      }
    });
    if (outcome.error) throw outcome.error;
    if (outcome.shadow.apiKeyId !== apiKeyId) throw bindingInvalid();
    return outcome.shadow;
  } catch (error) {
    throw sanitize(error);
  }
}
