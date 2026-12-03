/**
 * Compare-and-swap claims on provider connections.
 *
 * Concern boundary: small fenced writes that let exactly one process win a
 * race (Codex refresh grant claims, ping markers, providerSpecificData
 * rotating tokens, private ChatGPT plan accounts and their verified
 * selection). They never run the health-reset merge and never reorder rows.
 *
 * Invariants:
 * - Each claim is one synchronous transaction that takes the shared writer
 *   lock BEFORE reading the compared state, so two processes cannot both see
 *   the old value and both win.
 * - A claim that does not match writes nothing and reports `false` /
 *   `{ applied: false }`; it never throws for a lost race.
 * - Private ChatGPT plan sessions live in `kv` (scope
 *   `privateChatGptPlanAccounts`), outside the enumerable connection inventory,
 *   and require a shared transactional database (never sql.js).
 */
import { v4 as uuidv4 } from "uuid";
import { getAdapter } from "../../driver.js";
import { stringifyJson } from "../../helpers/jsonCol.js";
import { providerCredentialBytesMatch } from "@/shared/utils/providerCredentialContext";
import { isObject } from "../../../../shared/utils/typeChecks.js";
import { acquireConnectionWriteLock, connToRow, readConnectionInTx, rowToConn, upsert } from "./storage.js";

// Keep private ChatGPT plan sessions out of the enumerable provider connection inventory.
const CHATGPT_PLAN_SCOPE = "privateChatGptPlanAccounts";

async function getChatGptPlanAdapter() {
  const db = await getAdapter();
  // sql.js writes a private, asynchronously flushed snapshot in each process.
  if (db.driver === "sql.js") throw new Error("ChatGPT plan accounts require a shared transactional database");
  return db;
}

function readChatGptPlanAccount(db, id) {
  const row = db.get("SELECT value FROM kv WHERE scope = ? AND key = ?", [CHATGPT_PLAN_SCOPE, id]);
  return row ? rowToConn(JSON.parse(row.value)) : null;
}

export async function readPrivateChatGptPlanAccount(id) {
  return readChatGptPlanAccount(await getChatGptPlanAdapter(), id);
}

// Use the same pre-read writer lock as claimProviderConnectionPing. A revision
// also fences sign-out, reauthorization and session handoff with identical bytes.
export async function compareAndSwapPrivateChatGptPlanAccount(id, expected, next) {
  const db = await getChatGptPlanAdapter();
  let applied = false;
  db.transaction(() => {
    acquireConnectionWriteLock(db, "ChatGPT plan accounts require an initialized schema");
    const current = readChatGptPlanAccount(db, id);
    if ((current?.revision ?? null) !== (expected?.revision ?? null) ||
        !providerCredentialBytesMatch(current, expected)) return;
    db.run(
      `INSERT INTO kv(scope, key, value) VALUES(?, ?, ?)
       ON CONFLICT(scope, key) DO UPDATE SET value = excluded.value`,
      [CHATGPT_PLAN_SCOPE, id, stringifyJson(connToRow(next))]
    );
    applied = true;
  });
  return applied;
}

// The verified selection can only be installed by the private enrollment flow.
// Read and compare it under the same writer lock used by connection updates.
export async function compareAndSwapChatGptPlanSelection(id, expected, selection, shouldCommit = () => true) {
  const db = await getChatGptPlanAdapter();
  let applied = false;
  db.transaction(() => {
    acquireConnectionWriteLock(db, "Connection binding requires an initialized schema");
    const current = readConnectionInTx(db, id);
    if (!current || current.provider !== "chatgpt-plan" || current.authType !== "oauth" ||
        JSON.stringify(current) !== expected.snapshot ||
        JSON.stringify(current.providerSpecificData?.chatgptPlanAccount ?? null) !== JSON.stringify(expected.selection ?? null) ||
        !shouldCommit()) return;
    upsert(db, { ...current, updatedAt: new Date().toISOString(), providerSpecificData: {
      ...current.providerSpecificData, chatgptPlanAccount: selection, chatgptPlanBindingRevision: uuidv4(),
    } });
    applied = true;
  });
  return applied;
}

/**
 * Claim a Codex grant before dispatch. The claim survives response loss and
 * process exit, and credential persistence clears it when the grant changes.
 */
export async function claimCodexRefreshAttempt(id, refreshToken, fingerprint) {
  const db = await getAdapter();
  let claimed = false;
  db.transaction(() => {
    acquireConnectionWriteLock(db, "Codex refresh claim requires an initialized schema");
    const existing = readConnectionInTx(db, id);
    if (existing?.provider !== "codex" || existing.refreshToken !== refreshToken ||
        existing.providerSpecificData?.codexRefreshAttempt === fingerprint) return;
    upsert(db, {
      ...existing,
      providerSpecificData: { ...existing.providerSpecificData, codexRefreshAttempt: fingerprint }
    });
    claimed = true;
  });
  return claimed;
}

// Atomic compare-and-set on ping markers so two processes cannot both send the
// same scheduled/reactive ping. Applies `next` only when every `expected` field
// still matches (missing counts as null). Returns true when claimed.
export async function claimProviderConnectionPing(id, expected, next) {
  const db = await getAdapter();
  let claimed = false;
  db.transaction(() => {
    acquireConnectionWriteLock(db, "Provider ping claim requires an initialized schema");
    const existing = readConnectionInTx(db, id);
    if (!existing) return;
    if (Object.entries(expected).some(([field, value]) => (existing[field] ?? null) !== (value ?? null))) return;
    upsert(db, { ...existing, ...next });
    claimed = true;
  });
  return claimed;
}

// Compare-and-swap on providerSpecificData fields (OmniRoute #20403). Under the
// writer lock, applies `next` (merged into providerSpecificData) only when every
// `expected` psd field still holds the given value (missing counts as null).
// Used for single-use rotating refresh tokens kept in providerSpecificData.
export async function compareAndSwapProviderSpecificData(id, expected, next) {
  const db = await getAdapter();
  let outcome = { applied: false, current: null };
  db.transaction(() => {
    acquireConnectionWriteLock(db, "Provider data swap requires an initialized schema");
    const existing = readConnectionInTx(db, id);
    if (!existing) return;
    const psd = isObject(existing.providerSpecificData) && existing.providerSpecificData !== null ? existing.providerSpecificData : {};
    outcome = { applied: false, current: existing };
    if (Object.entries(expected).some(([field, value]) => (psd[field] ?? null) !== (value ?? null))) return;
    const merged = { ...existing, providerSpecificData: { ...psd, ...next }, updatedAt: new Date().toISOString() };
    upsert(db, merged);
    outcome = { applied: true, current: merged };
  });
  return outcome;
}
