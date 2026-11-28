import { getAdapter } from "../driver.js";
import { parseJson, stringifyJson } from "../helpers/jsonCol.js";
import { isString } from "../../../shared/utils/typeChecks.js";
import {
  MAX_PASSKEYS,
  PASSKEY_ALREADY_REGISTERED,
  credentialCounterDecision,
  isValidCredentialId,
  sanitizePasskeyName,
  toPublicPasskey,
} from "../../auth/passkey.js";
import {
  PASSKEY_LAST_REMOTE_ERROR,
  isLocalhostRpId,
  lastRemoteCredentialRemoval,
} from "../../auth/passkeyMode.js";

const TRANSPORTS = new Set(["ble", "cable", "hybrid", "internal", "nfc", "smart-card", "usb"]);
const DEVICE_TYPES = new Set(["singleDevice", "multiDevice"]);
const PUBLIC_KEY_MAX = 8192;
const CAPACITY_ERROR = `You can register at most ${MAX_PASSKEYS} passkeys. Remove one first.`;

const INSERT_SQL = `INSERT INTO passkeys(id, publicKey, counter, transports, rpId, name, deviceType, backedUp, createdAt, lastUsedAt)
SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
WHERE (SELECT COUNT(*) FROM passkeys) < ?`;

// The observed counter is part of the row predicate, so a concurrent verifier
// cannot commit a stale advance. Zero stays valid. A nonzero equal or lower
// counter matches no row.
const COUNTER_SQL = `UPDATE passkeys SET counter = ?, lastUsedAt = ?
WHERE id = ? AND counter = ? AND ((counter = 0 AND ? = 0) OR ? > counter)`;

function changes(result) {
  const count = Number(result?.changes);
  return Number.isSafeInteger(count) && count > 0 ? count : 0;
}

function countValue(value) {
  const count = Number(value);
  return Number.isSafeInteger(count) && count >= 0 ? count : 0;
}

function storedCounter(value) {
  const count = Number(value);
  return Number.isSafeInteger(count) && count >= 0 ? count : null;
}

function isUniqueViolation(error) {
  const code = isString(error?.code) ? error.code : "";
  if (code === "23505" || code === "SQLITE_CONSTRAINT_PRIMARYKEY" || code === "SQLITE_CONSTRAINT_UNIQUE") return true;
  const message = isString(error?.message) ? error.message : "";
  return message.includes("UNIQUE constraint failed") || message.includes("duplicate key");
}

function withWriteFence(db, fn) {
  if (db.driver === "pg") {
    return db.transaction(() => {
      db.exec("LOCK TABLE passkeys IN EXCLUSIVE MODE");
      return fn();
    });
  }
  db.exec("BEGIN IMMEDIATE");
  try {
    const value = fn();
    db.exec("COMMIT");
    return value;
  } catch (error) {
    try { db.exec("ROLLBACK"); } catch { /* the failed statement already rolled back */ }
    throw error;
  }
}

function rowToPasskey(row) {
  if (!row) return null;
  const counter = storedCounter(row.counter);
  if (counter == null) return null;
  const transports = parseJson(row.transports, []);
  return {
    id: row.id,
    publicKey: row.publicKey,
    counter,
    transports: Array.isArray(transports) ? transports : [],
    rpId: row.rpId,
    name: row.name,
    deviceType: row.deviceType,
    backedUp: row.backedUp === 1 || row.backedUp === true,
    createdAt: row.createdAt,
    lastUsedAt: row.lastUsedAt || null,
  };
}

function readPasskey(db, id) {
  return rowToPasskey(db.get(`SELECT * FROM passkeys WHERE id = ?`, [id]));
}

function publicPasskey(record) {
  return record ? toPublicPasskey(record) : null;
}

function validateTransports(value) {
  if (value == null) return [];
  if (!Array.isArray(value) || value.length > TRANSPORTS.size) return null;
  const seen = new Set();
  for (const transport of value) {
    if (!isString(transport) || !TRANSPORTS.has(transport) || seen.has(transport)) return null;
    seen.add(transport);
  }
  return [...seen];
}

function validateCreate(input) {
  const id = input?.id;
  const publicKey = input?.publicKey;
  const counter = input?.counter == null ? 0 : input.counter;
  const rpId = input?.rpId;
  const transports = validateTransports(input?.transports);
  const deviceType = input?.deviceType == null ? null : input.deviceType;
  if (!isValidCredentialId(id)) return { ok: false, status: 400, reason: "invalid-id" };
  if (!isString(publicKey) || publicKey.length < 1 || publicKey.length > PUBLIC_KEY_MAX || !/^[A-Za-z0-9_-]+$/.test(publicKey)) {
    return { ok: false, status: 400, reason: "invalid-public-key" };
  }
  if (!Number.isSafeInteger(counter) || counter < 0) return { ok: false, status: 400, reason: "invalid-counter" };
  if (!isString(rpId) || rpId.length < 1 || rpId.length > 253 || /\s|\//.test(rpId)) {
    return { ok: false, status: 400, reason: "invalid-rp" };
  }
  if (!transports) return { ok: false, status: 400, reason: "invalid-transports" };
  if (deviceType != null && !DEVICE_TYPES.has(deviceType)) return { ok: false, status: 400, reason: "invalid-device" };
  if (input?.backedUp != null && input.backedUp !== true && input.backedUp !== false) {
    return { ok: false, status: 400, reason: "invalid-backup" };
  }
  return {
    ok: true,
    row: {
      id,
      publicKey,
      counter,
      transports,
      rpId,
      name: sanitizePasskeyName(input?.name),
      deviceType,
      backedUp: input?.backedUp === true ? 1 : 0,
    },
  };
}

function countRemoteSync(db) {
  const rows = db.all(`SELECT rpId FROM passkeys`);
  let remote = 0;
  for (const row of rows) if (!isLocalhostRpId(row.rpId)) remote += 1;
  return remote;
}

function readStoredMode(db) {
  const row = db.get(`SELECT data FROM settings WHERE id = 1`);
  const data = row ? parseJson(row.data, {}) : {};
  const sessionEpoch = isString(data.passwordSessionEpoch) && data.passwordSessionEpoch.length > 0 && data.passwordSessionEpoch.length <= 128
    ? data.passwordSessionEpoch
    : "initial";
  return { mode: data.passkeyMode, sessionEpoch };
}

export function getPasskeysSync(db) {
  return db.all(`SELECT * FROM passkeys ORDER BY createdAt ASC, id ASC`).map((row) => publicPasskey(rowToPasskey(row))).filter(Boolean);
}

export function getPasskeyByIdSync(db, id) {
  if (!isValidCredentialId(id)) return null;
  return readPasskey(db, id);
}

export function countPasskeysSync(db) {
  return countValue(db.get(`SELECT COUNT(*) AS n FROM passkeys`)?.n);
}

export function countRemotePasskeysSync(db) {
  return countRemoteSync(db);
}

/** Enrollment callers supply the verified session epoch; check it under the
 * write fence so settings rotations cannot commit between this read and insert.
 * The PostgreSQL table lock also covers an absent settings row.
 */
export function createPasskeySync(db, input, { now, expectedSessionEpoch } = {}) {
  const validated = validateCreate(input);
  if (!validated.ok) return validated;
  const createdAt = isString(now) ? now : new Date().toISOString();
  return withWriteFence(db, () => {
    if (expectedSessionEpoch !== undefined) {
      if (db.driver === "pg") db.exec("LOCK TABLE settings IN SHARE ROW EXCLUSIVE MODE");
      if (readStoredMode(db).sessionEpoch !== expectedSessionEpoch) {
        return { ok: false, status: 401, reason: "epoch", error: "Session changed" };
      }
    }
    const row = validated.row;
    let result;
    try {
      result = db.run(INSERT_SQL, [
        row.id, row.publicKey, row.counter, stringifyJson(row.transports), row.rpId,
        row.name, row.deviceType, row.backedUp, createdAt, null, MAX_PASSKEYS,
      ]);
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      return { ok: false, status: 409, reason: "duplicate", error: PASSKEY_ALREADY_REGISTERED };
    }
    if (changes(result) === 0) {
      if (readPasskey(db, row.id)) return { ok: false, status: 409, reason: "duplicate", error: PASSKEY_ALREADY_REGISTERED };
      return { ok: false, status: 409, reason: "capacity", error: CAPACITY_ERROR };
    }
    const record = readPasskey(db, row.id);
    return { ok: true, status: 200, record, passkey: publicPasskey(record) };
  });
}

export function commitVerifiedPasskeyCounterSync(db, { id, expectedCounter, newCounter, now } = {}) {
  if (!isValidCredentialId(id)) return { ok: false, status: 400, reason: "invalid-id" };
  const decision = credentialCounterDecision(expectedCounter, newCounter);
  if (!decision.accept) return { ok: false, status: 409, reason: decision.reason };
  const lastUsedAt = isString(now) ? now : new Date().toISOString();
  const result = db.run(COUNTER_SQL, [
    decision.counter, lastUsedAt, id, expectedCounter, decision.counter, decision.counter,
  ]);
  if (changes(result) > 0) return { ok: true, status: 200, counter: decision.counter, reason: decision.reason };
  if (!readPasskey(db, id)) return { ok: false, status: 404, reason: "missing" };
  return { ok: false, status: 409, reason: "conflict" };
}

export function renamePasskeySync(db, id, name) {
  if (!isValidCredentialId(id)) return { ok: false, status: 400, reason: "invalid-id" };
  const clean = sanitizePasskeyName(name);
  const result = db.run(`UPDATE passkeys SET name = ? WHERE id = ?`, [clean, id]);
  if (changes(result) === 0) return { ok: false, status: 404, reason: "missing" };
  return { ok: true, status: 200, passkey: publicPasskey(readPasskey(db, id)) };
}

export function deletePasskeySync(db, id, { now } = {}) {
  if (!isValidCredentialId(id)) return { ok: false, status: 400, reason: "invalid-id" };
  return withWriteFence(db, () => {
    const current = readPasskey(db, id);
    if (!current) return { ok: false, status: 404, reason: "missing" };
    const stored = readStoredMode(db);
    const guard = lastRemoteCredentialRemoval({
      mode: stored.mode,
      rpId: current.rpId,
      remoteCredentialCount: countRemoteSync(db),
    });
    if (!guard.allowed) {
      return { ok: false, status: guard.status, reason: "last-remote", error: guard.error || PASSKEY_LAST_REMOTE_ERROR };
    }
    const revokedAt = isString(now) ? now : new Date().toISOString();
    db.run(`DELETE FROM passkeys WHERE id = ?`, [id]);
    db.run(
      `INSERT INTO passkeySessionRevocations(passkeyId, sessionEpoch, revokedAt) VALUES(?, ?, ?)
       ON CONFLICT(passkeyId) DO UPDATE SET sessionEpoch = excluded.sessionEpoch, revokedAt = excluded.revokedAt`,
      [id, stored.sessionEpoch, revokedAt]
    );
    return {
      ok: true,
      status: 200,
      revoked: { passkeyId: id, sessionEpoch: stored.sessionEpoch, revokedAt },
    };
  });
}

/**
 * Passkey and pending-MFA tokens stay valid only while this credential exists.
 * A same-epoch token issued before revocation stays revoked. `issuedAt` is the
 * future session checker’s token `iat`, not a second login record.
 */
export function passkeySessionAllowsSync(db, { passkeyId, sessionEpoch, issuedAt = null } = {}) {
  if (!isValidCredentialId(passkeyId)) return { allowed: false, reason: "invalid-id" };
  if (!isString(sessionEpoch) || sessionEpoch.length < 1 || sessionEpoch.length > 128) {
    return { allowed: false, reason: "epoch" };
  }
  const credential = readPasskey(db, passkeyId);
  if (!credential) return { allowed: false, reason: "missing" };
  const revoked = db.get(
    `SELECT sessionEpoch, revokedAt FROM passkeySessionRevocations WHERE passkeyId = ?`,
    [passkeyId]
  );
  if (!revoked) return { allowed: true, reason: "enrolled" };
  if (revoked.sessionEpoch !== sessionEpoch) return { allowed: true, reason: "other-epoch" };
  if (credential.createdAt > revoked.revokedAt && isString(issuedAt) && issuedAt > revoked.revokedAt) {
    return { allowed: true, reason: "reenrolled" };
  }
  return { allowed: false, reason: "revoked" };
}

async function adapter() {
  return getAdapter();
}

export async function getPasskeys() {
  return getPasskeysSync(await adapter());
}

export async function getPasskeyById(id) {
  return getPasskeyByIdSync(await adapter(), id);
}

export async function countPasskeys() {
  return countPasskeysSync(await adapter());
}

export async function countRemotePasskeys() {
  return countRemotePasskeysSync(await adapter());
}

export async function createPasskey(input, options) {
  return createPasskeySync(await adapter(), input, options);
}

export async function commitVerifiedPasskeyCounter(input) {
  return commitVerifiedPasskeyCounterSync(await adapter(), input);
}

export async function renamePasskey(id, name) {
  return renamePasskeySync(await adapter(), id, name);
}

export async function deletePasskey(id, options) {
  return deletePasskeySync(await adapter(), id, options);
}

export async function passkeySessionAllows(input) {
  return passkeySessionAllowsSync(await adapter(), input);
}
