/**
 * Stable named-export facade for provider connection persistence.
 *
 * Callers import from this file only; the implementation is split by concern
 * under `./connections/`:
 *
 * - `rowCodec.js`      encrypted row <-> connection codec (the only
 *                      encryption/decryption boundary for connection rows).
 * - `storage.js`       common internal primitives (upsert, writer lock,
 *                      in-transaction reads, reorder, auto-ping settings).
 *                      Imports no sibling concern, which keeps the graph
 *                      acyclic.
 * - `health.js`        pure credential-health lifecycle rules (activation
 *                      reset, durable reauth, re-enable reconciliation).
 * - `crud.js`          reads, create/dedup, credential patch, reorder,
 *                      auto-ping opt-in and cleanup.
 * - `deletion.js`      deletion with quota-reservation and scoped-key guards.
 * - `fallbackState.js` model-lock / per-key health ledger.
 * - `claims.js`        compare-and-swap claims and private ChatGPT plan rows.
 *
 * Dependency direction: facade -> {crud, deletion, fallbackState, claims}
 * -> {health, storage} -> rowCodec. Every transaction callback stays
 * synchronous and every `*InTx` export stays synchronous.
 */
export { SENSITIVE_CONNECTION_FIELDS } from "./connections/rowCodec.js";
export {
  readPrivateChatGptPlanAccount,
  compareAndSwapPrivateChatGptPlanAccount,
  compareAndSwapChatGptPlanSelection,
  claimCodexRefreshAttempt,
  claimProviderConnectionPing,
  compareAndSwapProviderSpecificData
} from "./connections/claims.js";
export {
  getProviderConnections,
  getProviderConnectionById,
  createProviderConnection,
  applyProviderConnectionPatchInTx,
  updateProviderConnection,
  setProviderConnectionAutoPing,
  reorderProviderConnections,
  reorderProviderConnectionsByIds,
  cleanupProviderConnections
} from "./connections/crud.js";
export {
  recordProviderConnectionFallbackState,
  clearProviderConnectionFallbackState
} from "./connections/fallbackState.js";
export {
  deleteProviderConnection,
  deleteProviderConnectionsByProviderInTx,
  deleteProviderConnectionsByProvider
} from "./connections/deletion.js";
