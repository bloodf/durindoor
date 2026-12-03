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
    !isString(row.lastGroups)) {
    throw deny("ENTRA_BINDING_INVALID");
  }
  let lastGroups;
  try {
    lastGroups = JSON.parse(row.lastGroups);
  } catch {
    throw deny("ENTRA_BINDING_INVALID");
  }
  if (!Array.isArray(lastGroups) || lastGroups.length > MAX_GROUPS || !Array.from(lastGroups).every(isGuid)) {
    throw deny("ENTRA_BINDING_INVALID");
  }
  return { ...row, lastGroups };
}

function scopeOf(db, apiKeyId) {
  return db.all("SELECT connectionId FROM apiKeyProviderConnections WHERE apiKeyId = ?", [apiKeyId])
    .map((row) => row.connectionId);
}

/**
 * Authority fingerprint shared by template and shadow. Expiry is excluded: it
 * is checked live on both rows, and an operator may shorten the shadow's.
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
  const { expiresAt } = snapshotEntraPolicy(row, scopeOf(db, row.id));
  return { row, expiresAt, ...authorityOf(db, row) };
}

function loadShadow(db, binding) {
  const row = db.get("SELECT * FROM apiKeys WHERE id = ?", [binding.shadowApiKeyId]);
  if (!row) throw deny("ENTRA_SHADOW_MISSING");
  if (!isRecord(row) || row.id !== binding.shadowApiKeyId || !isEntraShadowKey(row.key)) throw deny("ENTRA_SHADOW_INVALID");
  if (isTrue(row.isAdmin)) throw deny("ENTRA_SHADOW_ADMIN");
  if (!isFalse(row.isAdmin)) throw deny("ENTRA_SHADOW_INVALID");
  return row;
}

function admit(db, binding, templateId, now) {
  if (binding.templateApiKeyId !== templateId) throw deny("ENTRA_POLICY_DRIFT");
  const shadow = loadShadow(db, binding);
  if (isFalse(shadow.isActive)) throw deny("ENTRA_SHADOW_DISABLED");
  if (!isTrue(shadow.isActive)) throw deny("ENTRA_SHADOW_INVALID");
  if (isApiKeyExpired(shadow.expiresAt, now)) throw deny("ENTRA_SHADOW_EXPIRED");
  const template = loadTemplate(db, templateId, now);
  const shadowAuthority = authorityOf(db, shadow);
  if (!sameEntraPolicyFingerprint(template.fingerprint, binding.fingerprint) ||
    !sameEntraPolicyFingerprint(shadowAuthority.fingerprint, binding.fingerprint)) {
    throw deny("ENTRA_POLICY_DRIFT");
  }
  return { apiKeyId: shadow.id, key: shadow.key };
}

function provision(db, { tid, oid }, groups, templateId, now) {
  const { row, snapshot, expiresAt, fingerprint } = loadTemplate(db, templateId, now);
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
    "INSERT INTO entraPrincipals(tid, oid, shadowApiKeyId, templateApiKeyId, fingerprint, lastGroups, createdAt, updatedAt) VALUES(?, ?, ?, ?, ?, ?, ?, ?)",
    [tid, oid, shadow.apiKeyId, templateId, fingerprint, JSON.stringify(groups), at, at]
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
      // The latest signed groups are kept even when admission is denied, so
      // an operator re-provision follows the principal's current membership.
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
 * its expiry only ever becomes earlier, and a missing binding or shadow is
 * denied rather than created.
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
      const { row, snapshot, expiresAt: templateExpiry, fingerprint } = loadTemplate(db, templateId, at);
      let shadowExpiry;
      try {
        shadowExpiry = canonicalizeApiKeyExpiresAt(shadow.expiresAt);
      } catch {
        throw deny("ENTRA_SHADOW_INVALID");
      }
      const expiresAt = [shadowExpiry, templateExpiry].filter((value) => value !== null)
        .sort((a, b) => Date.parse(a) - Date.parse(b))[0] ?? null;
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
        "UPDATE entraPrincipals SET templateApiKeyId = ?, fingerprint = ?, updatedAt = ? WHERE tid = ? AND oid = ?",
        [templateId, fingerprint, new Date(at).toISOString(), identity.tid, identity.oid]
      );
      result = { apiKeyId: shadow.id, key: shadow.key };
    });
    return result;
  } catch (error) {
    throw sanitize(error);
  }
}
