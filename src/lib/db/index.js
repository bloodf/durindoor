/**
 * Public DB API facade. This module only re-exports repository and transfer
 * functions, plus `initDb`. Keep logic out of it:
 * - Whole-database backup export/import: ./transfer/fullBackup.js
 *   (payload validation: ./transfer/backupValidation.js)
 * - Selective provider/combo transfer: ./transfer/selective.js
 *   (bundle validation: ./transfer/selectiveValidation.js)
 * Transfer modules import repos/driver/helpers directly, never this barrel.
 */
import { getAdapter } from "./driver.js";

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

// Whole-database backup and restore
export { exportDb, importDb } from "./transfer/fullBackup.js";

// Selective provider/combo transfer
export {
  exportSelectiveDb, getSelectiveTransferCatalog, importSelectiveDb, previewSelectiveImport } from
"./transfer/selective.js";

// Eager init helper (optional)
export async function initDb() {
  await getAdapter();
}
