/**
 * Encrypted row codec for `providerConnections`.
 *
 * Concern boundary: this is the ONLY place that converts between the stored
 * row shape (fixed columns + JSON `data`) and the in-memory connection object.
 * Every repo module reads through {@link rowToConn} and writes through
 * {@link connToRow}, so the encryption boundary stays in one file.
 *
 * Invariants:
 * - Secrets are encrypted per connection id and field (version 2 AAD binding);
 *   legacy blobs and pre-migration plaintext remain readable.
 * - A blob that cannot be decrypted is surfaced as `null` with
 *   `testStatus: "error"`; it is never thrown and never rewritten here.
 * - Already-encrypted blobs pass through on write, so a read-modify-write
 *   cycle never double-encrypts and never changes stored credential bytes'
 *   plaintext.
 * - Management credentials are top-level encrypted fields only; nested copies
 *   in providerSpecificData are discarded, never promoted.
 * - Both functions are pure and synchronous (safe inside transactions).
 */
import { encryptConnectionSecret, decryptConnectionSecret } from "../../helpers/connectionSecrets.js";
import { parseJson, stringifyJson } from "../../helpers/jsonCol.js";
import { ORCAROUTER_ID, credentialHint } from "open-sse/providers/orcarouterCatalog.js";
import {
  isEncryptedBlob } from
"@/lib/crypto/columnCrypto.js";
import {
  decryptProviderSpecificData,
  encryptProviderSpecificData } from
"../../helpers/providerSpecificDataSecrets.js";
import { isString } from "../../../../shared/utils/typeChecks.js";
import { SENSITIVE_CONNECTION_FIELDS } from "../../sensitiveConnectionFields.js";

export { SENSITIVE_CONNECTION_FIELDS };

export function rowToConn(row) {
  if (!row) return null;
  const extra = parseJson(row.data, {});
  // Version 2 binds each secret to its connection and field. Legacy blobs
  // and pre-migration plaintext remain readable.
  for (const field of SENSITIVE_CONNECTION_FIELDS) {
    const value = extra[field];
    if (isEncryptedBlob(value)) {
      try { extra[field] = decryptConnectionSecret(value, row.id, field); } catch {
        console.warn(`Unable to decrypt connection credential ${field} for ${row.id}`);
        extra[field] = null;
        extra.testStatus = "error";
      }
    }
  }
  if (extra.providerSpecificData) {
    extra.providerSpecificData = decryptProviderSpecificData(extra.providerSpecificData, row.id);
  }
  return {
    ...extra,
    id: row.id,
    provider: row.provider,
    authType: row.authType,
    name: row.name,
    email: row.email,
    priority: row.priority,
    isActive: row.isActive === 1 || row.isActive === true,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
}

export function connToRow(c) {
  const { id, provider, authType, name, email, priority, isActive, createdAt, updatedAt, ...rest } = c;
  // Management credentials are top-level encrypted fields, never metadata.
  // Discard nested copies rather than silently promoting untrusted metadata.
  if (rest.providerSpecificData && Object.hasOwn(rest.providerSpecificData, "managementApiKey")) {
    rest.providerSpecificData = { ...rest.providerSpecificData };
    delete rest.providerSpecificData.managementApiKey;
  }
  // Derive (not inherit) the redacted handle on every write, so replacing a
  // connection's key can never leave a hint describing the previous secret.
  // Runs before encryption, which is the only point the plaintext is still here.
  if (provider === ORCAROUTER_ID) {
    const secret = rest.accessToken || rest.apiKey;
    // An already-encrypted blob is not the secret, so a hint derived from it
    // would be meaningless; leave whatever hint the row already carries.
    if (!isEncryptedBlob(secret)) {
      const hint = credentialHint(secret);
      if (hint) rest.keyHint = hint;
      else delete rest.keyHint;
    }
  }
  // Encrypt the four sensitive fields if present. Already-encrypted blobs
  // pass through so re-writes from rowToConn don't double-encrypt.
  for (const field of SENSITIVE_CONNECTION_FIELDS) {
    const value = rest[field];
    if (isString(value) && value.length > 0 && !isEncryptedBlob(value)) {
      rest[field] = encryptConnectionSecret(value, id, field);
    }
  }
  if (rest.providerSpecificData) {
    rest.providerSpecificData = encryptProviderSpecificData(rest.providerSpecificData, id);
  }
  return {
    id,
    provider,
    authType,
    name: name ?? null,
    email: email ?? null,
    priority: priority ?? null,
    isActive: isActive === false ? 0 : 1,
    data: stringifyJson(rest),
    createdAt,
    updatedAt
  };
}
