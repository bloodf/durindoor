/**
 * Pure validation for whole-database backup payloads (`importDb`).
 *
 * Every validator here runs BEFORE `importDb` opens its destructive
 * transaction: a malformed payload throws without touching storage. None of
 * these functions read or write the database.
 *
 * Invariants:
 * - API-key secrets never appear in validation errors (duplicate keys are
 *   reported without the value).
 * - Every referenced id (group member, key total, key/connection relation,
 *   quota snapshot/fetch-state) must resolve inside the same payload.
 * - Quota payloads are bounded (row and per-source limits) and each snapshot
 *   must match its source fetch-state watermark.
 */
import { normalizeApiKeyPolicy } from "../helpers/apiKeyPolicy.js";
import { canonicalizeApiKeyExpiresAt } from "@/shared/utils/apiKeyExpiry";
import {
  normalizeQuotaFetchState,
  normalizeQuotaSnapshot,
  quotaIdentityKey } from
"@/shared/utils/quotaSnapshot";
import {
  QUOTA_MAX_IMPORT_ROWS,
  QUOTA_MAX_SOURCE_SNAPSHOTS,
  QUOTA_PORTABLE_VERSION } from
"@/shared/constants/quota";
import { validateGroupName, validateGroupDescription } from "../repos/connectionGroupsRepo.js";
import { isNumber, isObject, isString } from "../../../shared/utils/typeChecks.js";
import { assertUniqueNonEmpty } from "./shared.js";

export function validateConnectionGroupImport(payload) {
  const groups = payload.connectionGroups ?? [];
  const members = payload.connectionGroupMembers ?? [];
  const connections = payload.providerConnections ?? [];
  const combos = payload.combos ?? [];
  if (!Array.isArray(groups)) throw new Error("connectionGroups must be an array");
  if (!Array.isArray(members)) throw new Error("connectionGroupMembers must be an array");
  if (!Array.isArray(connections)) throw new Error("providerConnections must be an array");
  if (!Array.isArray(combos)) throw new Error("combos must be an array");

  const groupIds = assertUniqueNonEmpty(groups, "id", "Connection group");
  assertUniqueNonEmpty(groups, "name", "Connection group");
  const connectionIds = assertUniqueNonEmpty(connections, "id", "Provider connection");
  const memberKeys = new Set();
  for (const group of groups) {
    validateGroupName(group.name);
    validateGroupDescription(group.description);
  }
  for (const [index, member] of members.entries()) {
    if (!isString(member?.groupId) || !member.groupId.trim()) throw new Error(`Connection group member at index ${index} must have a groupId`);
    if (!isString(member?.connectionId) || !member.connectionId.trim()) throw new Error(`Connection group member at index ${index} must have a connectionId`);
    if (!groupIds.has(member.groupId)) throw new Error(`Connection group member at index ${index} references a missing group`);
    if (!connectionIds.has(member.connectionId)) throw new Error(`Connection group member at index ${index} references a missing provider connection`);
    const key = JSON.stringify([member.groupId, member.connectionId]);
    if (memberKeys.has(key)) throw new Error(`Duplicate connection group member at index ${index}`);
    memberKeys.add(key);
  }
  for (const [index, combo] of combos.entries()) {
    if (combo.allowedConnectionIds == null) continue;
    if (!Array.isArray(combo.allowedConnectionIds) || combo.allowedConnectionIds.some((id) => !isString(id) || !connectionIds.has(id))) {
      throw new Error(`Combo at index ${index} has invalid allowedConnectionIds`);
    }
  }
  return { groups, members, combos };
}

export function validateApiKeyImport(payload) {
  const apiKeys = payload.apiKeys ?? [];
  const totals = payload.apiKeyUsageTotals ?? [];
  if (!Array.isArray(apiKeys)) throw new Error("apiKeys must be an array");
  if (Object.hasOwn(payload, "apiKeyUsageTotals") && !Array.isArray(totals)) {
    throw new Error("apiKeyUsageTotals must be an array");
  }

  const ids = assertUniqueNonEmpty(apiKeys, "id", "API key");
  // API-key secrets must never be copied into an import error or route log.
  assertUniqueNonEmpty(apiKeys, "key", "API key", { revealDuplicate: false });
  const normalizedApiKeys = apiKeys.map((key) => {
    if (key.allowedCombos != null && (!Array.isArray(key.allowedCombos) || key.allowedCombos.some((combo) => !isString(combo)))) {
      throw new Error(`API key ${key.id} allowedCombos must be an array of strings`);
    }
    if (key.dailyLimitTokens != null) {
      const limit = Number(key.dailyLimitTokens);
      if (!Number.isSafeInteger(limit) || limit < 0) throw new Error(`API key ${key.id} dailyLimitTokens must be a non-negative integer`);
    }
    let expiresAt;
    try {
      expiresAt = canonicalizeApiKeyExpiresAt(key.expiresAt ?? null);
    } catch {
      throw new Error(`API key ${key.id} expiresAt must be an absolute ISO-8601 timestamp with a timezone or null`);
    }
    normalizeApiKeyPolicy(key.policy);
    return { ...key, expiresAt };
  });

  const totalIds = assertUniqueNonEmpty(totals, "apiKeyId", "API-key total");
  for (const total of totals) {
    if (!ids.has(total.apiKeyId)) throw new Error(`API-key total references missing key: ${total.apiKeyId}`);
    for (const field of ["totalTokens", "totalCost", "totalRequests", "unknownCostRequests"]) {
      // Older backups cannot prove unknown-cost history; omission means zero.
      const value = field === "unknownCostRequests" && !Object.hasOwn(total, field) ? 0 : total[field];
      if (!isNumber(value) || !Number.isFinite(value) || value < 0 || field !== "totalCost" && !Number.isSafeInteger(value)) {
        throw new Error(`API-key total ${total.apiKeyId} ${field} is invalid`);
      }
    }
    if (total.updatedAt != null) {
      const updatedAt = total.updatedAt;
      const hasTimezone = isString(updatedAt) && /(Z|[+-]\d{2}:\d{2})$/i.test(updatedAt);
      if (!hasTimezone || !Number.isFinite(Date.parse(updatedAt))) {
        throw new Error(`API-key total ${total.apiKeyId} updatedAt is invalid`);
      }
    }
  }
  return { apiKeys: normalizedApiKeys, totals, totalIds };
}

export function validateApiKeyProviderConnectionImport(payload, { apiKeyIds, providerConnectionIds }) {
  const rows = payload.apiKeyProviderConnections ?? [];
  if (!Array.isArray(rows)) throw new Error("apiKeyProviderConnections must be an array");
  const seen = new Set();
  const normalized = [];
  for (const [index, row] of rows.entries()) {
    if (!isObject(row) || Array.isArray(row)) {
      throw new Error(`apiKeyProviderConnections[${index}] must be an object`);
    }
    const { apiKeyId, connectionId } = row;
    if (!isString(apiKeyId) || !apiKeyId.trim()) {
      throw new Error(`apiKeyProviderConnections[${index}] apiKeyId must be a non-empty string`);
    }
    if (!isString(connectionId) || !connectionId.trim()) {
      throw new Error(`apiKeyProviderConnections[${index}] connectionId must be a non-empty string`);
    }
    const pair = `${apiKeyId}\u0000${connectionId}`;
    if (seen.has(pair)) {
      throw new Error(`Duplicate apiKeyProviderConnections pair: ${apiKeyId}/${connectionId}`);
    }
    seen.add(pair);
    if (!apiKeyIds.has(apiKeyId)) {
      throw new Error(`apiKeyProviderConnections[${index}] references missing API key: ${apiKeyId}`);
    }
    if (!providerConnectionIds.has(connectionId)) {
      throw new Error(`apiKeyProviderConnections[${index}] references missing provider connection: ${connectionId}`);
    }
    normalized.push({ apiKeyId, connectionId });
  }
  return normalized;
}

export function validateQuotaImport(payload, { now }) {
  if (!Object.hasOwn(payload, "quota")) {
    return { present: false, quota: { version: QUOTA_PORTABLE_VERSION, snapshots: [], fetchStates: [] } };
  }
  const quota = payload.quota;
  if (!quota || !isObject(quota) || Array.isArray(quota)) throw new Error("quota must be an object");
  const allowedKeys = new Set(["version", "snapshots", "fetchStates"]);
  for (const key of Object.keys(quota)) {
    if (!allowedKeys.has(key)) throw new Error("quota contains an unsupported field");
  }
  if (quota.version !== QUOTA_PORTABLE_VERSION) throw new Error("Unsupported quota payload version");
  if (!Array.isArray(quota.snapshots)) throw new Error("quota.snapshots must be an array");
  if (!Array.isArray(quota.fetchStates)) throw new Error("quota.fetchStates must be an array");
  if (quota.snapshots.length + quota.fetchStates.length > QUOTA_MAX_IMPORT_ROWS) {
    throw new Error(`quota payload exceeds the ${QUOTA_MAX_IMPORT_ROWS}-row safety limit`);
  }
  const rawSourceCounts = new Map();
  for (const snapshot of quota.snapshots) {
    const connectionId = snapshot?.identity?.connectionId;
    const sourceId = snapshot?.provenance?.sourceId;
    if (!isString(connectionId) || !isString(sourceId)) continue;
    const key = JSON.stringify([connectionId, sourceId]);
    const count = (rawSourceCounts.get(key) || 0) + 1;
    if (count > QUOTA_MAX_SOURCE_SNAPSHOTS) throw new Error("quota payload exceeds the per-source row safety limit");
    rawSourceCounts.set(key, count);
  }

  const connections = payload.providerConnections ?? [];
  if (!Array.isArray(connections)) throw new Error("providerConnections must be an array");
  const connectionProviders = new Map();
  for (const [index, connection] of connections.entries()) {
    if (!isString(connection?.id) || !connection.id.trim()) throw new Error(`Provider connection at index ${index} must have an id`);
    if (!isString(connection?.provider) || !connection.provider.trim()) throw new Error(`Provider connection at index ${index} must have a provider`);
    if (connectionProviders.has(connection.id)) throw new Error(`Duplicate provider connection at index ${index}`);
    connectionProviders.set(connection.id, connection.provider);
  }

  const snapshots = quota.snapshots.map((snapshot, index) => {
    try {
      return normalizeQuotaSnapshot(snapshot, { allowCanonicalSentinels: true, now });
    } catch (error) {
      throw new Error(`quota.snapshots[${index}] is invalid: ${error.message}`);
    }
  });
  const snapshotKeys = new Set();
  for (const [index, snapshot] of snapshots.entries()) {
    const provider = connectionProviders.get(snapshot.identity.connectionId);
    if (!provider) throw new Error(`Quota snapshot at index ${index} references a missing provider connection`);
    if (provider !== snapshot.identity.provider) throw new Error(`Quota snapshot at index ${index} has a provider mismatch`);
    const key = quotaIdentityKey(snapshot.identity);
    if (snapshotKeys.has(key)) throw new Error("Duplicate quota snapshot identity");
    snapshotKeys.add(key);
  }

  const fetchStates = quota.fetchStates.map((state, index) => {
    try {
      return normalizeQuotaFetchState(state, { now });
    } catch (error) {
      throw new Error(`quota.fetchStates[${index}] is invalid: ${error.message}`);
    }
  });
  const fetchKeys = new Set();
  const fetchBySource = new Map();
  for (const [index, state] of fetchStates.entries()) {
    const provider = connectionProviders.get(state.connectionId);
    if (!provider) throw new Error(`Quota fetch state at index ${index} references a missing provider connection`);
    if (provider !== state.provider) throw new Error(`Quota fetch state at index ${index} has a provider mismatch`);
    const key = JSON.stringify([state.connectionId, state.sourceId]);
    if (fetchKeys.has(key)) throw new Error("Duplicate quota fetch-state identity");
    fetchKeys.add(key);
    fetchBySource.set(key, state);
  }
  for (const [index, snapshot] of snapshots.entries()) {
    const key = JSON.stringify([snapshot.identity.connectionId, snapshot.provenance.sourceId]);
    const fetchState = fetchBySource.get(key);
    if (!fetchState?.lastObservedAt || fetchState.lastObservedAt !== snapshot.timing.observedAt) {
      throw new Error(`Quota snapshot at index ${index} does not match its source watermark`);
    }
  }

  return { present: true, quota: { version: QUOTA_PORTABLE_VERSION, snapshots, fetchStates } };
}

