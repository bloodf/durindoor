/**
 * Selective provider-connection/combo transfer: catalog, scoped export,
 * dry-run preview and import.
 *
 * Invariants (contract tested by database-selective-transfer):
 * - Import validates the whole bundle and projects every write (name
 *   remapping, collision checks, credential encryption, combo invariants)
 *   before ONE synchronous transaction; any throw leaves the database
 *   untouched and a throw inside the transaction rolls back all rows.
 * - Same-id re-imports merge: omitted secrets and unknown PSD data are kept.
 * - Combo name collisions are suffixed `.imported-<id8>` or refused.
 * - Secrets export only with explicit `includeSecrets`; encrypted blobs in a
 *   bundle are rejected; Antigravity rotation rows never travel.
 */
import { getAdapter } from "../driver.js";
import { stringifyJson, parseJson } from "../helpers/jsonCol.js";
import { SENSITIVE_CONNECTION_FIELDS } from "../repos/connectionsRepo.js";
import { isEncryptedBlob } from "../../crypto/columnCrypto.js";
import { encryptConnectionSecret, decryptConnectionSecret } from "../helpers/connectionSecrets.js";
import { isObject, isString } from "../../../shared/utils/typeChecks.js";
import { mergeProviderSpecificData } from "../helpers/mergeProviderMetadata.js";
import { validateComboInvariant } from "@/lib/combos/invariants.js";
import { normalizeComboMembers, normalizeComboCustomPrompt } from "../repos/combosRepo.js";
import { normalizeComboCapabilities } from "open-sse/providers/capabilities.js";
import { noteImportedAntigravityToken } from "../../antigravity/leaseSql.js";
import { rejectAntigravityRotationPayload } from "./shared.js";
import {
  TRANSFER_BLOCKED_KEYS,
  TRANSFER_COMBO_NAME_REGEX,
  TRANSFER_CONNECTION_FIELDS,
  TRANSFER_SAFE_PSD_FIELDS,
  TRANSFER_SECRET_LIKE_KEYS,
  isTransferObject,
  isTransferScalar,
  transferSafeUrl,
  validateTransferCombo,
  validateTransferProvider,
  validateTransferSelection } from
"./selectiveValidation.js";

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

