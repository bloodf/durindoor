// Public API barrel — all DB functions
import { randomUUID } from "node:crypto";
import { getAdapter } from "./driver.js";
import { stringifyJson, parseJson } from "./helpers/jsonCol.js";
import { normalizeApiKeyPolicy } from "./helpers/apiKeyPolicy.js";
import { canonicalizeApiKeyExpiresAt } from "@/shared/utils/apiKeyExpiry";
import {
  canonicalizeQuotaNow,
  normalizeQuotaFetchState,
  normalizeQuotaSnapshot,
  quotaIdentityKey } from
"@/shared/utils/quotaSnapshot";
import {
  QUOTA_MAX_IMPORT_ROWS,
  QUOTA_MAX_SOURCE_SNAPSHOTS,
  QUOTA_PORTABLE_VERSION } from
"@/shared/constants/quota";
import { readQuotaPortableStateSync, writeQuotaPortableStateSync } from "./repos/quotaSnapshotsRepo.js";
import { assertNoActiveQuotaReservationsSync } from "./repos/quotaReservationsRepo.js";
import { SENSITIVE_CONNECTION_FIELDS } from "./repos/connectionsRepo.js";
import { isEncryptedBlob } from "../crypto/columnCrypto.js";
import { encryptConnectionSecret, decryptConnectionSecret } from "./helpers/connectionSecrets.js";
import { EXPORT_SCRUBBED_SETTING_KEYS } from "../settings/settingsSchema.js";
import { encryptProxyPoolSecrets, decryptProxyPoolSecrets } from "./repos/proxyPoolsRepo.js";
import { isBoolean, isNumber, isObject, isString } from "../../shared/utils/typeChecks.js";
import { mergeProviderSpecificData } from "./helpers/mergeProviderMetadata.js";
import {
  decryptProviderSpecificData,
  encryptProviderSpecificData,
  scrubProxyPoolForExport,
  scrubProviderSpecificDataForExport,
  scrubCredentialedUrl,
  scrubSettingsSecretsForExport } from
"./helpers/providerSpecificDataSecrets.js";
import { validateComboInvariant } from "@/lib/combos/invariants.js";
import { normalizeComboMembers, normalizeComboCustomPrompt } from "./repos/combosRepo.js";
import { normalizeComboCapabilities } from "open-sse/providers/capabilities.js";
import { validateGroupName, validateGroupDescription } from "./repos/connectionGroupsRepo.js";
import { backfillUsageEventReceiptsSync, getBillingEpochSync } from "./repos/usageRepo.js";
import { dropAntigravityRowsForMissingConnections, noteImportedAntigravityToken } from "../antigravity/leaseSql.js";
import { assertValidProviderNode, normalizeNodeBaseUrl } from "../providerNodes/validateNode.js";
import { encryptNodeHeaderValues, decryptNodeHeaderValues, scrubNodeHeaderValues } from "./helpers/providerNodeHeaderSecrets.js";

const ANTIGRAVITY_IMPORT_FORBIDDEN_KEYS = Object.freeze([
  "antigravityRecoveryCredentials",
  "antigravityRefreshLeases",
]);

function rejectAntigravityRotationPayload(payload) {
  for (const key of ANTIGRAVITY_IMPORT_FORBIDDEN_KEYS) {
    if (payload && Object.hasOwn(payload, key)) {
      throw new Error("Database import cannot carry Antigravity recovery or lease rows");
    }
  }
}

function assertUniqueNonEmpty(rows, field, label, { revealDuplicate = true } = {}) {
  const seen = new Set();
  for (const row of rows) {
    const value = row?.[field];
    if (!isString(value) || !value.trim()) {
      throw new Error(`${label} ${field} must be a non-empty string`);
    }
    if (seen.has(value)) {
      throw new Error(revealDuplicate ?
      `Duplicate ${label} ${field}: ${value}` :
      `Duplicate ${label} ${field}`);
    }
    seen.add(value);
  }
  return seen;
}

function validateConnectionGroupImport(payload) {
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

function validateApiKeyImport(payload) {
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

function validateApiKeyProviderConnectionImport(payload, { apiKeyIds, providerConnectionIds }) {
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

function validateQuotaImport(payload, { now }) {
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

// Settings
export {
  getSettings, getSettingsSync, updateSettings, updateSettingsWithPasswordEpoch, PasswordEpochMismatchError, isCloudEnabled, getCloudUrl, exportSettings, mergeCompressionEngines } from
"./repos/settingsRepo.js";

// Provider connections
export {
  getProviderConnections, getProviderConnectionById,
  createProviderConnection, updateProviderConnection, claimProviderConnectionPing, compareAndSwapProviderSpecificData,
  recordProviderConnectionFallbackState, clearProviderConnectionFallbackState,
  deleteProviderConnection, deleteProviderConnectionsByProvider, setProviderConnectionAutoPing,
  reorderProviderConnections, reorderProviderConnectionsByIds, cleanupProviderConnections } from
"./repos/connectionsRepo.js";

// Provider nodes
export {
  getProviderNodes, getProviderNodeById,
  createProviderNode, updateProviderNode, deleteProviderNode, deleteProviderNodeWithConnections } from
"./repos/nodesRepo.js";

// Proxy pools
export {
  getProxyPools, getProxyPoolById,
  createProxyPool, updateProxyPool, deleteProxyPool } from
"./repos/proxyPoolsRepo.js";

// API keys
export {
  getApiKeys, getApiKeyById, getApiKeyByKey, createApiKey, updateApiKey, deleteApiKey, rotateApiKey, validateApiKey, getApiKeyUsageLimitStatus } from
"./repos/apiKeysRepo.js";
export { getApiKeyProviderConnectionIds, setApiKeyProviderConnectionIds } from
"./repos/apiKeyProviderConnectionsRepo.js";
// API-key groups: organizational labels only, never consulted on the request
// path (see repos/apiKeyGroupsRepo.js).
export {
  getApiKeyGroups, getApiKeyGroupById, createApiKeyGroup, updateApiKeyGroup, deleteApiKeyGroup,
  getGroupIdsForApiKey, getGroupIdsByApiKey, setApiKeyGroups } from
"./repos/apiKeyGroupsRepo.js";
export {
  getApiKeyUsageTotals, getAllApiKeyUsageTotals, incrementApiKeyUsageSync } from
"./repos/apiKeyUsageTotalsRepo.js";

// Provider-reported quota snapshots (runtime-neutral persistence boundary)
export {
  upsertProviderQuotaSnapshot, replaceProviderQuotaSnapshotsForSource,
  recordQuotaFetchFailure, getProviderQuotaSnapshot,
  listProviderQuotaSnapshots, getQuotaFetchState,
  pruneProviderQuotaSnapshots } from
"./repos/quotaSnapshotsRepo.js";

// Local operational quota reservations. These rows are deliberately excluded
// from portable export/import because they describe one running process epoch.
export {
  acquireQuotaReservation, markQuotaReservationDispatched,
  heartbeatQuotaReservation, commitQuotaReservation, releaseQuotaReservation,
  reapExpiredQuotaReservations, getQuotaReservationPressure,
  hasActiveDispatchedQuotaReservations, hashQuotaRoute,
  assertNoActiveQuotaReservationsSync,
  QuotaReservationError, QuotaCapacityUnavailableError } from
"./repos/quotaReservationsRepo.js";

// WebAuthn credentials. Portable export/import does not read or write them.
// getPasskeyById is the server record used by a later session check.
// getPasskeys is the seven-field public shape from toPublicPasskey.
export {
  getPasskeys, getPasskeyById, countPasskeys, countRemotePasskeys,
  createPasskey, commitVerifiedPasskeyCounter, renamePasskey, deletePasskey,
  passkeySessionAllows } from
"./repos/passkeysRepo.js";

// Combos
export {
  getCombos, getComboById, getComboByName, getComboForModel,
  createCombo, updateCombo, deleteCombo, ComboMemberError, normalizeComboMembers } from
"./repos/combosRepo.js";
// Connection groups (issue #747 / port of decolua/9router #3748, groups-only).
export {
  getConnectionGroups, getConnectionGroupById, getConnectionGroupByName,
  createConnectionGroup, updateConnectionGroup, deleteConnectionGroup,
  addConnectionToGroup, removeConnectionFromGroup,
  validateGroupName, validateGroupDescription, validateConnectionIds,
  ConnectionGroupNotFoundError, ConnectionGroupValidationError } from
"./repos/connectionGroupsRepo.js";

// MCP gateway: upstream instances, gateway API keys, per-key grants
export {
  getInstances, getInstanceById, getInstanceBySlug, getEnabledInstancesByIds,
  createInstance, updateInstance, deleteInstance } from
"./repos/mcpInstancesRepo.js";
export {
  getGatewayKeys, getGatewayKeyById, createGatewayKey, deleteGatewayKey,
  validateGatewayKey, getGrantsForKey, getGrantsForKeyDetailed, setGrants } from
"./repos/mcpGatewayRepo.js";

// Aliases (model + custom + mitm)
export {
  getModelAliases, setModelAlias, deleteModelAlias,
  getCustomModels, addCustomModel, updateCustomModel, deleteCustomModel,
  getMitmAlias, setMitmAliasAll } from
"./repos/aliasRepo.js";

// Pricing
export {
  getPricing, getPricingForModel, updatePricing, resetPricing, resetAllPricing } from
"./repos/pricingRepo.js";

// Disabled models
export {
  getDisabledModels, getDisabledByProvider, disableModels, enableModels } from
"./repos/disabledModelsRepo.js";

// Enabled (visible-model allowlist) per provider alias
export {
  getEnabledModels, getEnabledByProvider, setEnabledModels } from
"./repos/enabledModelsRepo.js";

// Model auto-sync catalogs per provider id
export {
  getSyncedModelCatalogs, getSyncedModelCatalog, saveSyncedModelCatalog } from
"./repos/syncedModelsRepo.js";
export { getCachedSharedModelMetadata, saveCachedSharedModelMetadata } from "./repos/sharedModelMetadataRepo.js";

// Usage
export {
  statsEmitter, trackPendingRequest, finishPendingRequest, finishActiveSession, getActiveRequests,
  saveRequestUsage, getUsageHistory, getUsageStats, getChartData,
  appendRequestLog, getRecentLogs,
  recordTokenSaverEvent, getTokenSaverStats,
  resetUsageHistory, getApiKeyWindowUsageTotals } from
"./repos/usageRepo.js";

// Request details
export {
  saveRequestDetail, getRequestDetails, getRequestDetailById, getDistinctProviders,
  countRequestDetailsSince, iterateRequestDetailsSince } from
"./repos/requestDetailsRepo.js";

/** Settings keys dropped from scrubbed portable exports (issues #2208, #2440). */
const SCRUBBED_SETTING_SECRET_KEYS = EXPORT_SCRUBBED_SETTING_KEYS;

/** Auth settings importDb must keep from the live install (issue #2297). */
const IMPORT_PRESERVED_AUTH_KEYS = Object.freeze([
  "mfaEnabled",
  "mfaSecret",
  "mfaBackupCodes",
  "password",
  "passwordSessionEpoch",
]);

// Export/import full DB
export async function exportDb({ now = Date.now(), includeSecrets = false } = {}) {
  const db = await getAdapter();
  const quotaNow = canonicalizeQuotaNow(now).timestamp;
  return db.transaction(() => {
    backfillUsageEventReceiptsSync(db);
    const settingsRow = db.get(`SELECT data FROM settings WHERE id = 1`);
    const out = {
      settings: settingsRow ? parseJson(settingsRow.data, {}) : {},
      providerConnections: db.all(`SELECT * FROM providerConnections`).map((r) => {
        const conn = { ...parseJson(r.data, {}), id: r.id, provider: r.provider, authType: r.authType, name: r.name, email: r.email, priority: r.priority, isActive: r.isActive === 1, createdAt: r.createdAt, updatedAt: r.updatedAt };
        if (!includeSecrets) {
          // SEC-B-02: scrub plaintext credentials from portable backups unless
          // explicitly opted-in. Encrypted blobs pass through but are still
          // scrubbed here — backups must never contain either form by default.
          for (const field of SENSITIVE_CONNECTION_FIELDS) delete conn[field];
          // Nested PSD secrets (cookie/clientSecret/mimoPassToken/…) use an
          // allowlist matching sanitizeProviderConnectionForClient.
          if (conn.providerSpecificData) {
            conn.providerSpecificData = scrubProviderSpecificDataForExport(conn.providerSpecificData);
          }
        } else {
          // Opt-in mode: decrypt to plaintext so a backup can be re-imported
          // into a different DATA_DIR (which has a different master key).
          for (const field of SENSITIVE_CONNECTION_FIELDS) {
            const value = conn[field];
            if (isEncryptedBlob(value)) conn[field] = decryptConnectionSecret(value, r.id, field);
          }
          if (conn.providerSpecificData) {
            conn.providerSpecificData = decryptProviderSpecificData(conn.providerSpecificData, r.id);
          }
        }
        return conn;
      }),
      providerNodes: db.all(`SELECT * FROM providerNodes`).map((r) => {
        const node = { ...parseJson(r.data, {}), id: r.id, type: r.type, name: r.name, createdAt: r.createdAt, updatedAt: r.updatedAt };
        if (!includeSecrets) return scrubNodeHeaderValues(node);
        if (Object.hasOwn(node, "customHeaders")) node.customHeaders = decryptNodeHeaderValues(node.customHeaders, r.id);
        return node;
      }),
      proxyPools: db.all(`SELECT * FROM proxyPools`).map((r) => {
        const pool = decryptProxyPoolSecrets({ ...parseJson(r.data, {}), id: r.id, isActive: r.isActive === 1, testStatus: r.testStatus, createdAt: r.createdAt, updatedAt: r.updatedAt }, r.id);
        return includeSecrets ? pool : scrubProxyPoolForExport(pool);
      }),
      apiKeys: db.all(`SELECT * FROM apiKeys`).map((r) => {
        let ac = [];
        try {ac = JSON.parse(r.allowedCombos);if (!Array.isArray(ac)) ac = [];} catch {}
        let policy = null;
        if (r.policy != null) {
          try {
            policy = normalizeApiKeyPolicy(JSON.parse(r.policy));
          } catch {
            // Never turn corrupt policy storage into an unrestricted backup.
            // The error names only the non-secret row ID.
            throw new Error(`API key ${r.id} has invalid policy JSON`);
          }
        }
        let expiresAt;
        try {
          expiresAt = canonicalizeApiKeyExpiresAt(r.expiresAt ?? null);
        } catch {
          throw new Error(`API key ${r.id} has invalid expiresAt storage`);
        }
        const keyRow = { id: r.id, key: r.key, name: r.name, machineId: r.machineId, isActive: r.isActive === 1, allowedCombos: ac, dailyLimitTokens: r.dailyLimitTokens ?? null, policy, expiresAt, isAdmin: r.isAdmin === 1 || r.isAdmin === true, createdAt: r.createdAt };
        // Scrubbed exports must not carry the bearer secret (issue #2208).
        if (!includeSecrets) delete keyRow.key;
        return keyRow;
      }),
      apiKeyGroups: db.all(`SELECT id, name, description, createdAt, updatedAt FROM apiKeyGroups ORDER BY name COLLATE NOCASE ASC`),
      apiKeyGroupMembers: db.all(
        `SELECT groupId, apiKeyId, createdAt FROM apiKeyGroupMembers ORDER BY groupId ASC, apiKeyId ASC`
      ),
      apiKeyProviderConnections: db.all(
        `SELECT apiKeyId, connectionId FROM apiKeyProviderConnections ORDER BY apiKeyId ASC, connectionId ASC`
      ),
      apiKeyUsageTotals: db.all(`SELECT * FROM apiKeyUsageTotals`).map((r) => ({
        apiKeyId: r.apiKeyId,
        totalTokens: Number(r.totalTokens) || 0,
        totalCost: Number(r.totalCost) || 0,
        totalRequests: Number(r.totalRequests) || 0,
        unknownCostRequests: Number(r.unknownCostRequests) || 0,
        updatedAt: r.updatedAt || null
      })),
      mcpInstances: db.all(`SELECT * FROM mcpInstances ORDER BY createdAt ASC`).map((r) => {
        const row = {
          id: r.id,
          slug: r.slug,
          title: r.title,
          kind: r.kind,
          transport: r.transport,
          url: r.url,
          command: r.command,
          args: parseJson(r.args, null),
          env: parseJson(r.env, null),
          headers: parseJson(r.headers, null),
          oauth: r.oauth === 1 || r.oauth === true,
          oauthTokens: parseJson(r.oauthTokens, null),
          providerConnectionId: r.providerConnectionId ?? null,
          enabled: r.enabled === 1 || r.enabled === true,
          createdAt: r.createdAt,
        };
        if (!includeSecrets) {
          row.env = null;
          row.headers = null;
          row.oauthTokens = null;
          if (scrubCredentialedUrl(row.url) === null) row.url = null;
        }
        return row;
      }),
      mcpGatewayKeys: db.all(`SELECT * FROM mcpGatewayKeys ORDER BY createdAt ASC`).map((r) => {
        const row = {
          id: r.id,
          name: r.name ?? null,
          key: r.key,
          machineId: r.machineId,
          isActive: r.isActive === 1 || r.isActive === true,
          createdAt: r.createdAt,
        };
        if (!includeSecrets) delete row.key;
        return row;
      }),
      mcpKeyGrants: db.all(
        `SELECT keyId, instanceId, toolAllowlist FROM mcpKeyGrants ORDER BY keyId ASC, instanceId ASC`
      ).map((r) => ({
        keyId: r.keyId,
        instanceId: r.instanceId,
        toolAllowlist: r.toolAllowlist == null || r.toolAllowlist === "" ? null : parseJson(r.toolAllowlist, null),
      })),
      modelCapabilityOverrides: db.all(
        `SELECT provider, modelId, overrideKey, overrideValue, refreshedAt FROM modelCapabilityOverrides`
      ),
      sessionCaptureTurns: db.all(
        `SELECT "id", "apiKeyId", "sessionId", "content", "byteSize", "createdAt", "expiresAt" FROM "sessionCaptureTurns"`
      ),
      usageEventReceipts: db.all(`SELECT key FROM kv WHERE scope = 'usageEventReceipts' ORDER BY key`).map((row) => row.key),
      billingEpoch: getBillingEpochSync(db),
      // Receipt presence/backfill proves individual events, not complete history.
      usageEventReceiptsVersion: db.get("SELECT value FROM kv WHERE scope = 'billing' AND key = 'receiptsVersion'")?.value === "1" ? 1 : null,
      billingCutoverVersion: db.get("SELECT value FROM kv WHERE scope = 'billing' AND key = 'cutoverVersion'")?.value === "1" ? 1 : null,
      quota: readQuotaPortableStateSync(db, { now: quotaNow }),
      combos: db.all(`SELECT * FROM combos`).map((r) => ({ noLog: !!db.get(`SELECT value FROM kv WHERE scope = ? AND key = ? AND value = ?`, ["comboNoLog", r.id, "true"]), id: r.id, name: r.name, kind: r.kind, customPrompt: normalizeComboCustomPrompt(r.customPrompt), models: parseJson(r.models, []), members: parseJson(r.members, null), invariant: r.invariant ? parseJson(r.invariant, null) : null, capabilities: r.capabilities ? parseJson(r.capabilities, null) : null, allowedConnectionIds: parseJson(r.allowedConnectionIds, []), createdAt: r.createdAt, updatedAt: r.updatedAt })),
      connectionGroups: db.all(`SELECT * FROM connectionGroups`).map((r) => ({ id: r.id, name: r.name, description: r.description, createdAt: r.createdAt, updatedAt: r.updatedAt })),
      connectionGroupMembers: db.all(`SELECT * FROM connectionGroupMembers`).map((r) => ({ groupId: r.groupId, connectionId: r.connectionId, createdAt: r.createdAt })),
      modelAliases: {},
      customModels: [],
      mitmAlias: {},
      pricing: {}
    };

    for (const r of db.all(`SELECT key, value FROM kv WHERE scope = 'modelAliases'`)) out.modelAliases[r.key] = parseJson(r.value);
    for (const r of db.all(`SELECT key, value FROM kv WHERE scope = 'customModels'`)) out.customModels.push(parseJson(r.value));
    for (const r of db.all(`SELECT key, value FROM kv WHERE scope = 'mitmAlias'`)) out.mitmAlias[r.key] = parseJson(r.value);
    for (const r of db.all(`SELECT key, value FROM kv WHERE scope = 'pricing'`)) out.pricing[r.key] = parseJson(r.value);

    if (!includeSecrets && out.settings) {
      // #2281: scrub nested outboundProxyUrl / operatorWebhooks secrets.
      out.settings = scrubSettingsSecretsForExport(out.settings);
      // #2208: drop top-level settings credential keys from scrubbed exports.
      for (const key of SCRUBBED_SETTING_SECRET_KEYS) delete out.settings[key];
    }

    // passkeys and passkeySessionRevocations are omitted on purpose.
    return out;
  });
}

export async function importDb(payload, { now = Date.now() } = {}) {
  if (!payload || !isObject(payload) || Array.isArray(payload)) {
    throw new Error("Invalid database payload");
  }
  rejectAntigravityRotationPayload(payload);
  // payload.passkeys and payload.passkeySessionRevocations are ignored.
  // Import does not delete the live credential or revocation rows.
  const incomingNodes = payload.providerNodes ?? [];
  if (!Array.isArray(incomingNodes)) throw new Error("providerNodes must be an array");
  assertUniqueNonEmpty(incomingNodes, "id", "Provider node", { revealDuplicate: false });
  // No masks or encrypted envelopes are portable input. The existing node
  // validator checks complete identities, URLs and lists before mutation.
  const nodeWrites = incomingNodes.map((node) => ({ ...node,
    ...assertValidProviderNode(node, { type: node.type, strict: true, requireIdentity: true }) }));
  // Validate before opening the transaction or deleting any existing rows.
  // This makes duplicate keys, dangling totals, and malformed policies a hard
  // import error instead of silently collapsing or weakening enforcement.
  const { apiKeys, totals } = validateApiKeyImport(payload);
  // Every full restore replaces accounting, so rotate the billing generation
  // atomically with totals and receipts. This also preserves charged legacy
  // totals without allowing old callbacks or pending jobs to charge them again.
  // Producers must capture billingEpoch before dispatch, never at completion.
  const receipts = payload.usageEventReceipts ?? [];
  if (!Array.isArray(receipts) || receipts.some((key) => !isString(key) || !/^[a-f0-9]{64}$/.test(key))) {
    throw new Error("Database import requires valid usageEventReceipts alongside lifetime usage totals");
  }
  if (payload.usageEventReceiptsVersion != null && payload.usageEventReceiptsVersion !== 1) {
    throw new Error("Unsupported usageEventReceiptsVersion");
  }
  if (payload.usageEventReceiptsVersion === 1 && !Array.isArray(payload.usageEventReceipts)) {
    throw new Error("Complete billing backups require usageEventReceipts");
  }
  if (payload.billingCutoverVersion != null && payload.billingCutoverVersion !== 1) {
    throw new Error("Unsupported billingCutoverVersion");
  }
  if (payload.billingCutoverVersion === 1 &&
      (!isString(payload.billingEpoch) || !payload.billingEpoch.trim() || !Array.isArray(payload.usageEventReceipts))) {
    throw new Error("Cutover backups require billingEpoch and usageEventReceipts");
  }
  const importedEpoch = payload.billingEpoch ?? null;
  if (importedEpoch !== null && (!isString(importedEpoch) || !importedEpoch.trim())) {
    throw new Error("Invalid imported billingEpoch");
  }
  const { groups, members, combos } = validateConnectionGroupImport(payload);
  const quotaNow = canonicalizeQuotaNow(now).timestamp;
  const { quota } = validateQuotaImport(payload, { now: quotaNow });
  const apiKeyProviderConnections = validateApiKeyProviderConnectionImport(payload, {
    apiKeyIds: new Set(apiKeys.map((key) => key.id)),
    providerConnectionIds: new Set((payload.providerConnections ?? []).map((connection) => connection.id)),
  });
  const comboWrites = combos.map((combo) => {
    if (!combo || !isObject(combo) || Array.isArray(combo) || !Array.isArray(combo.models)) {
      throw new Error("Combo import row is invalid");
    }
    if (Object.hasOwn(combo, "noLog") && !isBoolean(combo.noLog)) throw new Error("Combo noLog must be a boolean");
    return { ...combo, customPrompt: normalizeComboCustomPrompt(combo.customPrompt), members: normalizeComboMembers(combo.models, combo.members) };
  });
  const db = await getAdapter();
  // sql.js has process-local transactions, not a shared writer fence. Ordinary
  // fallback reads/writes remain supported, but destructive cutover must fail
  // before locks, receipt backfill, epoch changes, or any other mutation.
  if (db.capabilities?.sharedFileTransactions !== true) {
    throw new Error("Database import requires a transactional engine with shared writer fencing; sql.js cutover is unsupported");
  }

  const apiKeyGroups = Array.isArray(payload.apiKeyGroups) ? payload.apiKeyGroups : [];
  const apiKeyGroupMembers = Array.isArray(payload.apiKeyGroupMembers) ? payload.apiKeyGroupMembers : [];
  const mcpInstances = Array.isArray(payload.mcpInstances) ? payload.mcpInstances : [];
  const mcpGatewayKeys = Array.isArray(payload.mcpGatewayKeys) ? payload.mcpGatewayKeys : [];
  const mcpKeyGrants = Array.isArray(payload.mcpKeyGrants) ? payload.mcpKeyGrants : [];
  const modelCapabilityOverrides = Array.isArray(payload.modelCapabilityOverrides) ? payload.modelCapabilityOverrides : [];
  const sessionCaptureTurns = Array.isArray(payload.sessionCaptureTurns) ? payload.sessionCaptureTurns : [];

  db.transaction(() => {
    // Acquire SQLite's writer lock and recheck inside the destructive
    // transaction so another process cannot reserve between guard and wipe.
    assertNoActiveQuotaReservationsSync(db, { now: quotaNow });
    // Snapshot and resolve omissions only after acquiring the existing writer
    // fence. Never carry a secret across a type/origin or node-ID boundary.
    const priorNodes = new Map(db.all(`SELECT * FROM providerNodes`).map((row) => [row.id, { ...parseJson(row.data, {}), id: row.id, type: row.type }]));
    const persistedNodes = nodeWrites.map((node) => {
      const next = { ...node };
      const prior = priorNodes.get(node.id);
      if (next.customHeaders !== undefined) {
        next.customHeaders = encryptNodeHeaderValues(next.customHeaders, next.id);
      } else if (prior && Object.hasOwn(prior, "customHeaders")) {
        const origin = (n) => new URL(normalizeNodeBaseUrl(n.type, n.baseUrl)).origin;
        if (prior.type !== next.type || origin(prior) !== origin(next)) throw new Error("Explicit custom headers or clear required for changed node identity");
        // Authenticate even preserved ciphertext; corruption must not become
        // a successful restore or an empty configured list.
        decryptNodeHeaderValues(prior.customHeaders, prior.id);
        next.customHeaders = prior.customHeaders;
      }
      return next;
    });
    // Keep live MFA/password material across restore (issue #2297). Read before
    // the settings wipe so a backup cannot disable MFA or swap the password.
    const priorSettingsRow = db.get(`SELECT data FROM settings WHERE id = 1`);
    const priorSettings = priorSettingsRow ? parseJson(priorSettingsRow.data, {}) : {};
    const billingEpoch = randomUUID();
    db.run(`INSERT INTO kv(scope, key, value) VALUES('billing', 'epoch', ?)
      ON CONFLICT(scope, key) DO UPDATE SET value = excluded.value`, [stringifyJson(billingEpoch)]);
    db.run("DELETE FROM kv WHERE scope = 'mediaJobs'");
    // A new generation proves only post-fence replay coverage, not historical
    // completeness. Restore the receipt snapshot matching the imported totals;
    // never union later local receipts with earlier accounting.
    db.run("DELETE FROM kv WHERE scope = 'billing' AND key IN ('receiptsVersion', 'cutoverVersion')");
    db.run("INSERT INTO kv(scope, key, value) VALUES('billing', 'cutoverVersion', '1')");
    db.run("DELETE FROM kv WHERE scope = 'usageEventReceipts'");
    for (const key of receipts) {
      db.run(`INSERT INTO kv(scope, key, value) VALUES('usageEventReceipts', ?, '1')
        ON CONFLICT(scope, key) DO NOTHING`, [key]);
    }
    // Retain MCP credentials when importing a scrubbed export into the same
    // installation, matching provider-connection secret preservation.
    // Scrubbed exports drop relaySecret; keep the live (encrypted) value per pool id.
    const priorPoolRelaySecrets = new Map(db.all(`SELECT id, data FROM proxyPools`).map((row) => [row.id, parseJson(row.data, {}).relaySecret]));
    const priorMcpSecrets = new Map(db.all(`SELECT id, url, env, headers, oauthTokens FROM mcpInstances`).map((row) => [row.id, row]));
    // Wipe all tables (keep _meta)
    // Usage history is intentionally retained for operator analytics, but its
    // key associations belong to the pre-import key set. Clear both so
    // restored keys cannot inherit attribution from retained history.
    db.run(`UPDATE usageHistory SET apiKey = NULL, apiKeyId = NULL WHERE apiKey IS NOT NULL OR apiKeyId IS NOT NULL`);
    // Preserve per-model/account/endpoint maxima while detaching old key identities.
    db.run(`INSERT INTO usageLastSeen(dateKey, provider, model, connectionId, apiKey, endpoint, lastUsed)
      SELECT dateKey, provider, model, connectionId, '', endpoint, MAX(lastUsed)
      FROM usageLastSeen WHERE apiKey <> '' GROUP BY dateKey, provider, model, connectionId, endpoint
      ON CONFLICT (dateKey, provider, model, connectionId, apiKey, endpoint) DO UPDATE SET
        lastUsed = CASE WHEN excluded.lastUsed > usageLastSeen.lastUsed THEN excluded.lastUsed ELSE usageLastSeen.lastUsed END`);
    db.run("DELETE FROM usageLastSeen WHERE apiKey <> ''");
    // Keep the totals and non-key dimensions from the pre-import rollups.
    db.run("DELETE FROM usageDailyRollups WHERE dimension = 'byApiKey'");
    db.run(`DELETE FROM settings`);
    db.run(`DELETE FROM quotaReservationItems`);
    db.run(`DELETE FROM quotaReservations`);
    db.run(`DELETE FROM quotaFetchStates`);
    db.run(`DELETE FROM providerQuotaSnapshots`);
    db.run(`DELETE FROM connectionGroupMembers`);
    db.run(`DELETE FROM connectionGroups`);
    db.run(`DELETE FROM providerConnections`);
    db.run(`DELETE FROM providerNodes`);
    db.run(`DELETE FROM proxyPools`);
    db.run(`DELETE FROM apiKeyUsageTotals`);
    db.run(`DELETE FROM apiKeyProviderConnections`);
    db.run(`DELETE FROM apiKeyGroupMembers`);
    db.run(`DELETE FROM apiKeyGroups`);
    db.run(`DELETE FROM mcpKeyGrants`);
    db.run(`DELETE FROM mcpGatewayKeys`);
    db.run(`DELETE FROM mcpInstances`);
    db.run(`DELETE FROM modelCapabilityOverrides`);
    // Captures belong to the pre-import keys, even when an imported ID matches.
    db.run('DELETE FROM "sessionCaptureTurns"');
    db.run(`DELETE FROM apiKeys`);
    db.run(`DELETE FROM combos`);
    db.run(`DELETE FROM kv WHERE scope = ?`, ["comboNoLog"]);
    db.run(`DELETE FROM kv WHERE scope IN ('modelAliases', 'customModels', 'mitmAlias', 'pricing')`);

    // Settings — re-apply live MFA/password fields so import cannot strip 2FA.
    if (payload.settings) {
      const nextSettings = { ...payload.settings };
      for (const key of IMPORT_PRESERVED_AUTH_KEYS) {
        if (Object.hasOwn(priorSettings, key)) nextSettings[key] = priorSettings[key];
        else delete nextSettings[key];
      }
      // A scrubbed export omits these; keep the live values (issue #2440).
      for (const key of SCRUBBED_SETTING_SECRET_KEYS) {
        if (!Object.hasOwn(nextSettings, key) && Object.hasOwn(priorSettings, key)) nextSettings[key] = priorSettings[key];
      }
      db.run(`INSERT INTO settings(id, data) VALUES(1, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data`, [stringifyJson(nextSettings)]);
    } else if (Object.keys(priorSettings).length > 0) {
      const kept = {};
      for (const key of [...IMPORT_PRESERVED_AUTH_KEYS, ...SCRUBBED_SETTING_SECRET_KEYS]) {
        if (Object.hasOwn(priorSettings, key)) kept[key] = priorSettings[key];
      }
      if (Object.keys(kept).length > 0) {
        db.run(`INSERT INTO settings(id, data) VALUES(1, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data`, [stringifyJson(kept)]);
      }
    }

    for (const c of payload.providerConnections || []) {
      const { id, provider, authType, name, email, priority, isActive, createdAt, updatedAt, ...rest } = c;
      const importedRefresh = isString(c.refreshToken) && c.refreshToken && !isEncryptedBlob(c.refreshToken) ? c.refreshToken : null;
      for (const field of SENSITIVE_CONNECTION_FIELDS) {
        const value = rest[field];
        if (isEncryptedBlob(value)) throw new Error(`Import field "${field}" must not contain an encrypted credential blob`);
        if (isString(value) && value.length > 0 && !isEncryptedBlob(value)) {
          rest[field] = encryptConnectionSecret(value, id, field);
        }
      }
      if (rest.providerSpecificData) {
        rest.providerSpecificData = encryptProviderSpecificData(rest.providerSpecificData, id);
      }
      db.run(
        `INSERT OR REPLACE INTO providerConnections(id, provider, authType, name, email, priority, isActive, data, createdAt, updatedAt) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, provider, authType || "oauth", name || null, email || null, priority || null, isActive === false ? 0 : 1, stringifyJson(rest), createdAt || new Date().toISOString(), updatedAt || new Date().toISOString()]
      );
      noteImportedAntigravityToken(db, { connectionId: id, provider, refreshToken: importedRefresh });
    }
    dropAntigravityRowsForMissingConnections(db);
    for (const n of persistedNodes) {
      const { id, type, name, createdAt, updatedAt, ...rest } = n;
      db.run(
        `INSERT OR REPLACE INTO providerNodes(id, type, name, data, createdAt, updatedAt) VALUES(?, ?, ?, ?, ?, ?)`,
        [id, type || null, name || null, stringifyJson(rest), createdAt || new Date().toISOString(), updatedAt || new Date().toISOString()]
      );
    }
    for (const p of payload.proxyPools || []) {
      const { id, isActive, testStatus, createdAt, updatedAt, ...rest } = p;
      if (isEncryptedBlob(rest.relaySecret)) throw new Error(`Import field "relaySecret" must not contain an encrypted credential blob`);
      let poolData = encryptProxyPoolSecrets(rest, id);
      if (!Object.hasOwn(rest, "relaySecret") && priorPoolRelaySecrets.get(id)) {
        poolData = { ...poolData, relaySecret: priorPoolRelaySecrets.get(id) };
      }
      db.run(
        `INSERT OR REPLACE INTO proxyPools(id, isActive, testStatus, data, createdAt, updatedAt) VALUES(?, ?, ?, ?, ?, ?)`,
        [id, isActive === false ? 0 : 1, testStatus || "unknown", stringifyJson(poolData), createdAt || new Date().toISOString(), updatedAt || new Date().toISOString()]
      );
    }
    writeQuotaPortableStateSync(db, quota);
    for (const k of apiKeys) {
      db.run(
        `INSERT INTO apiKeys(id, key, name, machineId, isActive, allowedCombos, dailyLimitTokens, policy, expiresAt, isAdmin, createdAt) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [k.id, k.key, k.name || null, k.machineId || null, k.isActive === false ? 0 : 1, JSON.stringify(k.allowedCombos || []), k.dailyLimitTokens ?? null, k.policy == null ? null : stringifyJson(normalizeApiKeyPolicy(k.policy)), k.expiresAt || null, k.isAdmin === true ? 1 : 0, k.createdAt || new Date().toISOString()]
      );
    }
    for (const group of apiKeyGroups) {
      if (!group || !isString(group.id) || !isString(group.name)) continue;
      db.run(
        `INSERT INTO apiKeyGroups(id, name, description, createdAt, updatedAt) VALUES(?, ?, ?, ?, ?)`,
        [group.id, group.name, group.description ?? null, group.createdAt || new Date().toISOString(), group.updatedAt || new Date().toISOString()]
      );
    }
    for (const member of apiKeyGroupMembers) {
      if (!member || !isString(member.groupId) || !isString(member.apiKeyId)) continue;
      db.run(
        `INSERT OR IGNORE INTO apiKeyGroupMembers(groupId, apiKeyId, createdAt) VALUES(?, ?, ?)`,
        [member.groupId, member.apiKeyId, member.createdAt || new Date().toISOString()]
      );
    }
    for (const relation of apiKeyProviderConnections) {
      db.run(
        `INSERT INTO apiKeyProviderConnections(apiKeyId, connectionId) VALUES(?, ?)`,
        [relation.apiKeyId, relation.connectionId]
      );
    }
    if (Object.hasOwn(payload, "apiKeyUsageTotals")) {
      for (const total of totals) {
        if (!total?.apiKeyId) continue;
        db.run(
          `INSERT INTO apiKeyUsageTotals(apiKeyId, totalTokens, totalCost, totalRequests, unknownCostRequests, updatedAt) VALUES(?, ?, ?, ?, ?, ?)`,
          [total.apiKeyId, Number(total.totalTokens) || 0, Number(total.totalCost) || 0, Number(total.totalRequests) || 0, total.unknownCostRequests ?? 0, total.updatedAt || null]
        );
      }
    } else {
      // Full backups created before durable totals cannot prove historical
      // usage. The import intentionally clears local history attribution and
      // starts each imported key at zero rather than attaching unrelated rows
      // that happen to reuse the same literal secret.
      for (const key of apiKeys) {
        db.run(
          `INSERT INTO apiKeyUsageTotals(apiKeyId, totalTokens, totalCost, totalRequests, updatedAt) VALUES(?, 0, 0, 0, NULL)`,
          [key.id]
        );
      }
    }
    for (const group of groups) {
      db.run(
        `INSERT INTO connectionGroups(id, name, description, createdAt, updatedAt) VALUES(?, ?, ?, ?, ?)`,
        [group.id, group.name, group.description ?? null, group.createdAt || new Date().toISOString(), group.updatedAt || new Date().toISOString()]
      );
    }
    for (const member of members) {
      db.run(
        `INSERT INTO connectionGroupMembers(groupId, connectionId, createdAt) VALUES(?, ?, ?)`,
        [member.groupId, member.connectionId, member.createdAt || new Date().toISOString()]
      );
    }
    for (const c of comboWrites) {
      if (c.noLog === true) db.run(`INSERT INTO kv(scope, key, value) VALUES(?, ?, ?)`, ["comboNoLog", c.id, "true"]);
      db.run(
        `INSERT OR REPLACE INTO combos(id, name, kind, models, members, invariant, capabilities, allowedConnectionIds, customPrompt, createdAt, updatedAt) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [c.id, c.name, c.kind || null, stringifyJson(c.models), c.members == null ? null : stringifyJson(c.members), c.invariant == null ? null : stringifyJson(c.invariant), c.capabilities == null ? null : stringifyJson(c.capabilities), stringifyJson(c.allowedConnectionIds || []), c.customPrompt, c.createdAt || new Date().toISOString(), c.updatedAt || new Date().toISOString()]
      );
    }
    for (const inst of mcpInstances) {
      if (!inst || !isString(inst.id) || !isString(inst.slug)) continue;
      const prior = priorMcpSecrets.get(inst.id);
      const env = inst.env == null && prior ? parseJson(prior.env, null) : inst.env;
      const headers = inst.headers == null && prior ? parseJson(prior.headers, null) : inst.headers;
      const oauthTokens = inst.oauthTokens == null && prior ? parseJson(prior.oauthTokens, null) : inst.oauthTokens;
      const url = inst.url == null && prior ? prior.url : inst.url;
      db.run(
        `INSERT INTO mcpInstances(id, slug, title, kind, transport, url, command, args, env, headers, oauth, oauthTokens, providerConnectionId, enabled, createdAt)
         VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          inst.id,
          inst.slug,
          inst.title ?? null,
          inst.kind || "custom",
          inst.transport || "stdio",
          url ?? null,
          inst.command ?? null,
          inst.args == null ? null : stringifyJson(inst.args),
          env == null ? null : stringifyJson(env),
          headers == null ? null : stringifyJson(headers),
          inst.oauth ? 1 : 0,
          oauthTokens == null ? null : stringifyJson(oauthTokens),
          inst.providerConnectionId ?? null,
          inst.enabled === false ? 0 : 1,
          inst.createdAt || new Date().toISOString(),
        ]
      );
    }
    for (const gk of mcpGatewayKeys) {
      if (!gk || !isString(gk.id) || !isString(gk.key)) continue;
      db.run(
        `INSERT INTO mcpGatewayKeys(id, name, key, machineId, isActive, createdAt) VALUES(?, ?, ?, ?, ?, ?)`,
        [gk.id, gk.name ?? null, gk.key, gk.machineId ?? null, gk.isActive === false ? 0 : 1, gk.createdAt || new Date().toISOString()]
      );
    }
    for (const grant of mcpKeyGrants) {
      if (!grant || !isString(grant.keyId) || !isString(grant.instanceId)) continue;
      db.run(
        `INSERT OR IGNORE INTO mcpKeyGrants(keyId, instanceId, toolAllowlist) VALUES(?, ?, ?)`,
        [grant.keyId, grant.instanceId, grant.toolAllowlist == null ? null : stringifyJson(grant.toolAllowlist)]
      );
    }
    for (const row of modelCapabilityOverrides) {
      if (!row || !isString(row.provider) || !isString(row.modelId) || !isString(row.overrideKey)) continue;
      db.run(
        `INSERT INTO modelCapabilityOverrides(provider, modelId, overrideKey, overrideValue, refreshedAt)
         VALUES(?, ?, ?, ?, ?)
         ON CONFLICT(provider, modelId, overrideKey) DO UPDATE SET
           overrideValue = excluded.overrideValue,
           refreshedAt = excluded.refreshedAt`,
        [row.provider, row.modelId, row.overrideKey, row.overrideValue ?? "", row.refreshedAt || new Date().toISOString()]
      );
    }
    for (const turn of sessionCaptureTurns) {
      if (!turn || !isString(turn.id) || !isString(turn.apiKeyId) || !isString(turn.sessionId)) continue;
      const byteSize = Number(turn.byteSize);
      if (!Number.isSafeInteger(byteSize) || byteSize < 1 || byteSize > 16384) continue;
      db.run(
        `INSERT OR REPLACE INTO "sessionCaptureTurns" ("id", "apiKeyId", "sessionId", "content", "byteSize", "createdAt", "expiresAt")
         VALUES(?, ?, ?, ?, ?, ?, ?)`,
        [turn.id, turn.apiKeyId, turn.sessionId, turn.content ?? "", byteSize, turn.createdAt || new Date().toISOString(), turn.expiresAt || new Date().toISOString()]
      );
    }
    for (const [a, m] of Object.entries(payload.modelAliases || {})) {
      db.run(`INSERT OR REPLACE INTO kv(scope, key, value) VALUES('modelAliases', ?, ?)`, [a, stringifyJson(m)]);
    }
    for (const m of payload.customModels || []) {
      const k = `${m.providerAlias}|${m.id}|${m.type || "llm"}`;
      db.run(`INSERT OR REPLACE INTO kv(scope, key, value) VALUES('customModels', ?, ?)`, [k, stringifyJson(m)]);
    }
    for (const [tool, mappings] of Object.entries(payload.mitmAlias || {})) {
      db.run(`INSERT OR REPLACE INTO kv(scope, key, value) VALUES('mitmAlias', ?, ?)`, [tool, stringifyJson(mappings || {})]);
    }
    for (const [provider, models] of Object.entries(payload.pricing || {})) {
      db.run(`INSERT OR REPLACE INTO kv(scope, key, value) VALUES('pricing', ?, ?)`, [provider, stringifyJson(models || {})]);
    }
  });

  // Return a secret-preserving snapshot so in-process callers can re-import the
  // post-restore state. HTTP handlers never forward this object to clients.
  return await exportDb({ now: quotaNow, includeSecrets: true });
}
const TRANSFER_CONNECTION_FIELDS = new Set([
  "id", "provider", "authType", "name", "email", "priority", "isActive", "createdAt", "updatedAt",
  "displayName", "globalPriority", "defaultModel", "testStatus", "lastError", "lastErrorAt", "errorCode",
  "expiresAt", "lastUsedAt", "consecutiveUseCount", "providerSpecificData", ...SENSITIVE_CONNECTION_FIELDS
]);
const TRANSFER_SAFE_PSD_FIELDS = new Set([
  "baseUrl", "azureEndpoint", "deployment", "apiVersion", "accountId", "region", "projectId", "resourceUrl",
  "proxyPoolId", "cx", "connectionProxyEnabled", "connectionNoProxy", "githubLogin", "githubName", "githubEmail",
  "githubUserId", "username", "firstName", "lastName", "authMethod", "authKind", "profileArn",
  "codexFingerprintMode", "openaiStoreEnabled", "nativeJsonSchema", "copilotTokenExpiresAt",
  // Bedrock credential mode: without these a restored static-key row reads as a bearer token.
  "profile", "accessKeyId"
]);
const TRANSFER_BLOCKED_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const TRANSFER_SECRET_LIKE_KEYS = new Set([
  "accessToken", "refreshToken", "apiKey", "idToken", "firecrawlHeaders",
  "refresh_token", "proxyPassword", "proxyUrl", "password", "secret", "clientSecret",
  "copilotToken", "cookie", "authorization", "mimoPassToken", "dcaToken", "extraApiKeys", "BXAuth"
]);

function isTransferObject(value) {
  return value && isObject(value) && !Array.isArray(value) &&
    (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}

function isTransferScalar(value) {
  return value === null || isString(value) || isNumber(value) || isBoolean(value);
}

function transferSafeUrl(value) {
  if (!isString(value) || !value) return value;
  let parsed;
  try { parsed = new URL(value); } catch { return value; }
  return parsed.username || parsed.password ? null : value;
}

function transferPublic(connection, { includeSecrets = false } = {}) {
  const out = {};
  for (const [key, value] of Object.entries(connection)) {
    if (!TRANSFER_CONNECTION_FIELDS.has(key) || TRANSFER_BLOCKED_KEYS.has(key)) continue;
    if (key === "providerSpecificData") {
      if (!isTransferObject(value)) continue;
      const psd = {};
      for (const [psdKey, psdValue] of Object.entries(value)) {
        // PSD has no at-rest crypto. Explicit exports therefore include only
        // top-level SENSITIVE_CONNECTION_FIELDS, which import encrypts.
        if (!TRANSFER_SAFE_PSD_FIELDS.has(psdKey) || TRANSFER_BLOCKED_KEYS.has(psdKey) || TRANSFER_SECRET_LIKE_KEYS.has(psdKey) || !isTransferScalar(psdValue)) continue;
        const safe = transferSafeUrl(psdValue);
        if (safe !== null) psd[psdKey] = safe;
      }
      out[key] = psd;
    } else if (includeSecrets || !SENSITIVE_CONNECTION_FIELDS.includes(key)) {
      const safe = transferSafeUrl(value);
      if (safe !== null) out[key] = safe;
    }
  }
  return out;
}

function validateTransferProvider(row) {
  if (!isTransferObject(row)) throw new Error("Provider transfer row is invalid");
  for (const key of Object.keys(row)) {
    if (TRANSFER_BLOCKED_KEYS.has(key) || !TRANSFER_CONNECTION_FIELDS.has(key)) throw new Error(`Provider transfer row has unsupported field: ${key}`);
  }
  if (!isString(row.provider) || !isString(row.authType)) throw new Error("Provider transfer row is incomplete");
  if (Object.hasOwn(row, "providerSpecificData")) {
    if (!isTransferObject(row.providerSpecificData)) throw new Error("Provider transfer providerSpecificData must be an object");
    for (const [key, value] of Object.entries(row.providerSpecificData)) {
      if (TRANSFER_BLOCKED_KEYS.has(key) || TRANSFER_SECRET_LIKE_KEYS.has(key) || !TRANSFER_SAFE_PSD_FIELDS.has(key) || !isTransferScalar(value) || transferSafeUrl(value) === null) throw new Error(`Provider transfer providerSpecificData has unsupported field: ${key}`);
    }
  }
}

function validateTransferSelection(selection) {
  if (!selection || !isObject(selection) || Array.isArray(selection)) throw new Error("Transfer selection is required");
  const ids = (key) => {
    const value = selection[key] ?? [];
    if (!Array.isArray(value) || value.some((id) => !isString(id) || !id.trim()) || new Set(value).size !== value.length) {
      throw new Error(`Transfer ${key} must be unique non-empty IDs`);
    }
    return value;
  };
  return { providers: ids("providers"), combos: ids("combos") };
}

/** Build a scoped portable bundle. Secrets require explicit route-level acknowledgement. */
export async function exportSelectiveDb(selection, { includeSecrets = false } = {}) {
  const { providers, combos } = validateTransferSelection(selection);
  const db = await getAdapter();
  return db.transaction(() => ({
    format: "durindoor-selective-transfer",
    version: 1,
    providerConnections: providers.length ? db.all(`SELECT * FROM providerConnections WHERE id IN (${providers.map(() => "?").join(",")})`, providers).map((row) => {
      const c = { ...parseJson(row.data, {}), id: row.id, provider: row.provider, authType: row.authType, name: row.name, email: row.email, priority: row.priority, isActive: row.isActive === 1, createdAt: row.createdAt, updatedAt: row.updatedAt };
      if (includeSecrets) for (const field of SENSITIVE_CONNECTION_FIELDS) if (isEncryptedBlob(c[field])) c[field] = decryptConnectionSecret(c[field], row.id, field);
      return transferPublic(c, { includeSecrets });
    }) : [],
    combos: combos.length ? db.all(`SELECT * FROM combos WHERE id IN (${combos.map(() => "?").join(",")})`, combos).map((row) => ({ ...transferCombo(row), noLog: !!db.get(`SELECT value FROM kv WHERE scope = ? AND key = ? AND value = ?`, ["comboNoLog", row.id, "true"]) })).map((combo) => {
      const missing = (combo.allowedConnectionIds || []).filter((id) => !providers.includes(id));
      if (missing.length > 0) throw new Error(`Combo transfer "${combo.name}" requires selected provider connections: ${missing.join(", ")}`);
      return combo;
    }) : []
  }));
}

export async function getSelectiveTransferCatalog() {
  const db = await getAdapter();
  return db.transaction(() => ({
    providers: db.all(`SELECT id, provider, name FROM providerConnections ORDER BY provider, name, id`).map((row) => ({ id: row.id, name: row.name || row.provider })),
    combos: db.all(`SELECT id, name FROM combos ORDER BY name, id`)
  }));
}

const TRANSFER_COMBO_NAME_REGEX = /^[a-zA-Z0-9_.-]+$/;
const TRANSFER_COMBO_FIELDS = new Set([
  "id", "name", "kind", "models", "members", "invariant", "capabilities", "allowedConnectionIds", "customPrompt", "noLog", "createdAt", "updatedAt"
]);

function transferCombo(row) {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    customPrompt: normalizeComboCustomPrompt(row.customPrompt),
    models: parseJson(row.models, []),
    members: parseJson(row.members, null),
    invariant: parseJson(row.invariant, null),
    capabilities: parseJson(row.capabilities, null),
    allowedConnectionIds: parseJson(row.allowedConnectionIds, []),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
}

function validateTransferCombo(row) {
  if (!isTransferObject(row)) throw new Error("Combo transfer row is invalid");
  for (const key of Object.keys(row)) {
    if (TRANSFER_BLOCKED_KEYS.has(key) || !TRANSFER_COMBO_FIELDS.has(key)) throw new Error(`Combo transfer row has unsupported field: ${key}`);
  }
  if (!isString(row.name) || !TRANSFER_COMBO_NAME_REGEX.test(row.name) || !Array.isArray(row.models)) throw new Error("Combo transfer row is incomplete or has an invalid name");
  if (Object.hasOwn(row, "noLog") && !isBoolean(row.noLog)) throw new Error("Combo transfer noLog must be a boolean");
  if (row.members != null && !Array.isArray(row.members)) throw new Error("Combo transfer members must be an array or null");
  if (row.invariant != null && !isTransferObject(row.invariant)) throw new Error("Combo transfer invariant must be an object or null");
  if (row.capabilities != null && !isTransferObject(row.capabilities)) throw new Error("Combo transfer capabilities must be an object or null");
  if (row.allowedConnectionIds != null && (!Array.isArray(row.allowedConnectionIds) || row.allowedConnectionIds.some((id) => !isString(id) || !id))) {
    throw new Error("Combo transfer allowedConnectionIds must contain non-empty connection IDs");
  }
}

/** Validate complete bundle before one transaction; no-secret input preserves local credentials. */
export async function importSelectiveDb(bundle, selection) {
  const effectiveSelection = selection ?? {
    providers: Array.isArray(bundle?.providerConnections) ? bundle.providerConnections.map((row) => row?.id).filter(Boolean) : [],
    combos: Array.isArray(bundle?.combos) ? bundle.combos.map((row) => row?.id).filter(Boolean) : [],
  };
  if (!bundle || !isObject(bundle) || Array.isArray(bundle) || bundle.format !== "durindoor-selective-transfer" || bundle.version !== 1 || !Array.isArray(bundle.providerConnections) || !Array.isArray(bundle.combos)) throw new Error("Invalid selective transfer bundle");
  rejectAntigravityRotationPayload(bundle);
  const selected = validateTransferSelection(effectiveSelection);
  const providerRows = bundle.providerConnections.filter((row) => selected.providers.includes(row?.id));
  const comboRows = bundle.combos.filter((row) => selected.combos.includes(row?.id));
  if (providerRows.length !== selected.providers.length || comboRows.length !== selected.combos.length) throw new Error("Transfer bundle does not contain every selected row");
  for (const row of [...providerRows, ...comboRows]) if (!row || !isObject(row) || !isString(row.id) || !row.id) throw new Error("Transfer row has invalid ID");
  if (new Set(providerRows.map((row) => row.id)).size !== providerRows.length || new Set(comboRows.map((row) => row.id)).size !== comboRows.length) throw new Error("Transfer bundle has duplicate IDs");
  for (const row of providerRows) validateTransferProvider(row);
  for (const row of comboRows) validateTransferCombo(row);
  if (new Set(comboRows.map((row) => row.name.toLowerCase())).size !== comboRows.length) throw new Error("Transfer bundle has duplicate combo names");
  const db = await getAdapter();

  // ---- Projection phase: all reads, remapping, and validation happen
  // before any write. A throw here leaves the database untouched. ----
  const usedNames = new Set(db.all(`SELECT name FROM combos`).map((row) => row.name.toLowerCase()));
  const comboNames = new Map();
  const comboIds = new Map();
  for (const row of comboRows) {
    const existing = db.get(`SELECT id, name FROM combos WHERE id = ?`, [row.id]);
    let name = row.name;
    if (usedNames.has(name.toLowerCase()) && !(existing && existing.name.toLowerCase() === name.toLowerCase())) {
      const suffixed = `${name}.imported-${row.id.slice(0, 8)}`;
      if (!TRANSFER_COMBO_NAME_REGEX.test(suffixed) || usedNames.has(suffixed.toLowerCase())) {
        throw new Error(`Transfer combo name "${row.name}" collides with an existing combo and cannot be remapped`);
      }
      name = suffixed;
    }
    usedNames.add(name.toLowerCase());
    comboIds.set(row.id, row.id);
    comboNames.set(row.name, name);
  }
  // A provider/combo row whose ID already exists locally is a same-instance
  // re-import: merge into the existing row (credential-preserving) instead
  // of cloning. Only a genuine ID COLLISION between two otherwise-unrelated
  // connections would need a fresh identity, and the fork's IDs are UUIDs,
  // so that case does not arise from real transfers.
  const remap = (value) => {
    if (Array.isArray(value)) return value.map(remap);
    if (!isTransferObject(value)) return value;
    const out = {};
    for (const [key, item] of Object.entries(value)) if (!TRANSFER_BLOCKED_KEYS.has(key)) out[key] = remap(item);
    if (out.kind === "combo-ref" && isString(out.model) && comboNames.has(out.model)) {
      out.model = comboNames.get(out.model);
    }
    if (isString(out.comboId) && comboIds.has(out.comboId)) out.comboId = comboIds.get(out.comboId);
    if (isString(out.comboName) && comboNames.has(out.comboName)) out.comboName = comboNames.get(out.comboName);
    return out;
  };

  const providerWrites = providerRows.map((incoming) => {
    const id = incoming.id;
    const existingRow = db.get(`SELECT * FROM providerConnections WHERE id = ?`, [id]);
    const existingData = existingRow ? parseJson(existingRow.data, {}) : {};
    const { id: _id, provider, authType, name, email, priority, isActive, createdAt, updatedAt, ...incomingData } = remap(incoming);
    const plaintextRefresh = isString(incoming.refreshToken) && incoming.refreshToken && !isEncryptedBlob(incoming.refreshToken) ? incoming.refreshToken : null;
    const data = {
      ...incomingData,
      // Secret-free exports include only safe PSD metadata. Merge it via
      // the shared helper so nested OAuth/API credentials and arbitrary
      // unknown PSD sub-objects survive an import that did not carry them.
      providerSpecificData: mergeProviderSpecificData(existingData.providerSpecificData, incomingData.providerSpecificData),
    };
    for (const field of SENSITIVE_CONNECTION_FIELDS) {
      if (!Object.hasOwn(data, field)) {
        if (Object.hasOwn(existingData, field)) data[field] = existingData[field];
        continue;
      }
      const value = data[field];
      // A bundle-supplied credential is always plaintext explicit-secret
      // export data; an encrypted blob here can only be a cross-DATA_DIR
      // ciphertext whose AAD (source row id) no longer matches, so it must
      // be rejected rather than persisted as unreadable garbage.
      if (isEncryptedBlob(value)) throw new Error(`Transfer field "${field}" must not contain an encrypted credential blob`);
      if (isString(value) && value) data[field] = encryptConnectionSecret(value, id, field);
      else delete data[field];
    }
    return {
      id, provider, authType, name: name || null, email: email || null, priority: priority || null,
      isActive: isActive === false ? 0 : 1, data: stringifyJson(data),
      plaintextRefresh,
      createdAt: existingRow?.createdAt || createdAt || new Date().toISOString(),
      updatedAt: updatedAt || new Date().toISOString(),
    };
  });

  const availableConnectionIds = new Set([
    ...providerRows.map((row) => row.id),
    ...db.all(`SELECT id FROM providerConnections`).map((row) => row.id)
  ]);
  // Names stored after this import: rows it does not replace, plus every selected
  // row under its final name. A bare target matching one (ignoring case, as
  // routing does) is a combo reference; `usedNames` also holds replaced names.
  const postImportNames = new Set([
    ...db.all(`SELECT id, name FROM combos`).filter((row) => !comboIds.has(row.id)).map((row) => row.name),
    ...comboNames.values()
  ].filter(isString).map((name) => name.toLowerCase()));
  const isComboName = (name) => postImportNames.has(name.toLowerCase());
  const comboWrites = comboRows.map((source) => {
    const combo = remap(source);
    const id = comboIds.get(source.id);
    const name = comboNames.get(source.name);
    const models = combo.models.map((model) => isString(model) && comboNames.has(model) ? comboNames.get(model) : model);
    const existingRow = db.get(`SELECT models, members, capabilities, createdAt FROM combos WHERE id = ?`, [id]);
    const existingModels = existingRow ? parseJson(existingRow.models, []) : null;
    const preserveExistingMembers = !Object.hasOwn(source, "members") && existingRow && JSON.stringify(existingModels) === JSON.stringify(models);
    const remappedMembers = preserveExistingMembers ? parseJson(existingRow.members, null) : combo.members == null ? undefined : combo.members.map((member) => ({
      ...member,
      id: isString(member?.id) && comboNames.has(member.id) ? comboNames.get(member.id) : member?.id
    }));
    const members = normalizeComboMembers(models, remappedMembers);
    const allowedConnectionIds = combo.allowedConnectionIds || [];
    if (allowedConnectionIds.some((connectionId) => !availableConnectionIds.has(connectionId))) {
      throw new Error(`Combo transfer "${source.name}" references unavailable provider connections`);
    }
    validateComboInvariant({ ...combo, name, models, members, invariant: combo.invariant }, { isComboName });
    const normalizedCapabilities = normalizeComboCapabilities(combo.capabilities);
    if (!normalizedCapabilities.ok) throw new Error(normalizedCapabilities.error);
    const capabilities = Object.hasOwn(combo, "capabilities") ?
    normalizedCapabilities.capabilities :
    parseJson(existingRow?.capabilities, null);
    return {
      customPrompt: normalizeComboCustomPrompt(combo.customPrompt),
      id, name, kind: combo.kind || null, models: stringifyJson(models), members: stringifyJson(members),
      invariant: combo.invariant ? stringifyJson(combo.invariant) : null,
      capabilities: capabilities === null ? null : stringifyJson(capabilities),
      allowedConnectionIds: stringifyJson(allowedConnectionIds),
      noLog: Object.hasOwn(combo, "noLog") ? combo.noLog : !!db.get(`SELECT value FROM kv WHERE scope = ? AND key = ? AND value = ?`, ["comboNoLog", id, "true"]),
      createdAt: existingRow?.createdAt || combo.createdAt || new Date().toISOString(),
      updatedAt: combo.updatedAt || new Date().toISOString(),
    };
  });

  const imported = { providers: [], combos: [] };
  db.transaction(() => {
    for (const w of providerWrites) {
      db.run(
        `INSERT INTO providerConnections(id, provider, authType, name, email, priority, isActive, data, createdAt, updatedAt) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET provider=excluded.provider, authType=excluded.authType, name=excluded.name, email=excluded.email, priority=excluded.priority, isActive=excluded.isActive, data=excluded.data, updatedAt=excluded.updatedAt`,
        [w.id, w.provider, w.authType, w.name, w.email, w.priority, w.isActive, w.data, w.createdAt, w.updatedAt]
      );
      noteImportedAntigravityToken(db, { connectionId: w.id, provider: w.provider, refreshToken: w.plaintextRefresh });
      imported.providers.push(w.id);
    }
    for (const w of comboWrites) {
      db.run(
        `INSERT INTO combos(id, name, kind, models, members, invariant, capabilities, allowedConnectionIds, customPrompt, createdAt, updatedAt) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET name=excluded.name, kind=excluded.kind, models=excluded.models, members=excluded.members, invariant=excluded.invariant, capabilities=excluded.capabilities, allowedConnectionIds=excluded.allowedConnectionIds, customPrompt=excluded.customPrompt, updatedAt=excluded.updatedAt`,
        [w.id, w.name, w.kind, w.models, w.members, w.invariant, w.capabilities, w.allowedConnectionIds, w.customPrompt, w.createdAt, w.updatedAt]
      );
      db.run(`DELETE FROM kv WHERE scope = ? AND key = ?`, ["comboNoLog", w.id]);
      if (w.noLog) db.run(`INSERT INTO kv(scope, key, value) VALUES(?, ?, ?)`, ["comboNoLog", w.id, "true"]);
      imported.combos.push(w.id);
    }
  });
  return { imported };
}

/** Dry-run an import bundle: validate and project per-row conflicts without writing. */
export async function previewSelectiveImport(bundle, selection) {
  if (!bundle || !isObject(bundle) || Array.isArray(bundle) || bundle.format !== "durindoor-selective-transfer" || bundle.version !== 1 || !Array.isArray(bundle.providerConnections) || !Array.isArray(bundle.combos)) throw new Error("Invalid selective transfer bundle");
  const selected = validateTransferSelection(selection ?? {
    providers: bundle.providerConnections.map((row) => row?.id).filter(Boolean),
    combos: bundle.combos.map((row) => row?.id).filter(Boolean),
  });
  const providerRows = bundle.providerConnections.filter((row) => selected.providers.includes(row?.id));
  const comboRows = bundle.combos.filter((row) => selected.combos.includes(row?.id));
  if (providerRows.length !== selected.providers.length || comboRows.length !== selected.combos.length) throw new Error("Transfer bundle does not contain every selected row");
  for (const row of [...providerRows, ...comboRows]) if (!row || !isObject(row) || !isString(row.id) || !row.id) throw new Error("Transfer row has invalid ID");
  for (const row of providerRows) validateTransferProvider(row);
  for (const row of comboRows) validateTransferCombo(row);
  const db = await getAdapter();
  const providerConnections = providerRows.map((row) => {
    const existing = db.get(`SELECT id, provider, name FROM providerConnections WHERE id = ?`, [row.id]);
    return existing ? { id: row.id, action: "merge", currentName: existing.name, currentProvider: existing.provider, willKeepOmittedSecrets: true } : { id: row.id, action: "insert" };
  });
  const usedNames = new Set(db.all(`SELECT name FROM combos`).map((row) => row.name.toLowerCase()));
  const combos = comboRows.map((row) => {
    const existing = db.get(`SELECT id, name FROM combos WHERE id = ?`, [row.id]);
    if (existing) return { id: row.id, action: "merge", currentName: existing.name };
    const finalName = usedNames.has(row.name.toLowerCase()) ? `${row.name}.imported-${row.id.slice(0, 8)}` : row.name;
    if (!TRANSFER_COMBO_NAME_REGEX.test(finalName)) throw new Error("Transfer combo name cannot be remapped");
    return finalName === row.name ? { id: row.id, action: "insert", finalName } : { id: row.id, action: "rename", sourceName: row.name, finalName };
  });
  return { providerConnections, combos, secretsIncluded: false };
}

// Eager init helper (optional)
export async function initDb() {
  await getAdapter();
}
