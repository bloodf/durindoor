/*
MIT License

Copyright (c) 2026 diegosouzapw

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/
/**
 * Pure projection of a local template API key into the authority an Entra
 * principal receives (#1113). The local key row is the only policy source:
 * groups choose a template and never grant anything themselves. No database,
 * network, clock, or cache access. Whether the template is active, unexpired,
 * or non-admin is the repository's decision, not this module's.
 * Local adaptation; design reference: MIT OmniRoute PR14665,
 * d221a73cb335e4c68899b842837ab41cc737ec85.
 * SPDX-License-Identifier: MIT
 */
import { createHash } from "node:crypto";
import { API_KEY_LIMIT_FIELDS, normalizeApiKeyPolicy } from "../db/helpers/apiKeyPolicy.js";
import { canonicalizeApiKeyExpiresAt } from "../../shared/utils/apiKeyExpiry.js";
import { isNumber, isRecord, isString } from "../../shared/utils/typeChecks.js";
import { GUID } from "./config.js";

const FINGERPRINT = /^v1:[0-9a-f]{64}$/;
const UNSAFE_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const LIMIT_FIELDS = ["maxTokens", "maxCostUsd", ...API_KEY_LIMIT_FIELDS];
const MAX_DEPTH = 32;
const CONTROL = /\p{Cc}/u;

/** Sanitized denial: never carries group ids, key ids, or stored policy text. */
export class EntraPolicyError extends Error {
  constructor(code) {
    super("Entra inference authorization denied");
    this.name = "EntraPolicyError";
    this.code = code;
    this.status = 403;
  }
}

const isGuid = (value) => isString(value) && GUID.test(value);
const isNonBlank = (value) => isString(value) && value.trim() !== "";
// The database bind boundary strips NUL, so a value carrying one could pass
// validation here and then address a different row. Refuse; never rewrite.
const isLookupText = (value) => isString(value) && !CONTROL.test(value);
const isId = (value) => isNonBlank(value) && isLookupText(value);
const sortedSet = (values) => [...new Set(values)].sort();

/**
 * Choose the one template key id mapped from the token's signed groups.
 * GUIDs compare case-insensitively and unmapped groups are ignored. Several
 * groups may map to the same template. Zero or several distinct templates,
 * or any malformed group or mapping (including an `apiKeyId` with NUL or other
 * control characters), throw `EntraPolicyError`; there is no
 * default template and no locally assigned group.
 *
 * @param {string[]} groups Signed `groups` claim.
 * @param {{groupId: string, apiKeyId: string}[]} groupMappings
 * @returns {string} The mapped `apiKeyId`.
 */
export function selectEntraTemplateId(groups, groupMappings) {
  if (!Array.isArray(groups)) throw new EntraPolicyError("ENTRA_GROUPS_INVALID");
  if (!Array.isArray(groupMappings)) throw new EntraPolicyError("ENTRA_MAPPING_INVALID");

  const signed = new Set();
  for (const group of groups) {
    if (!isGuid(group)) throw new EntraPolicyError("ENTRA_GROUPS_INVALID");
    signed.add(group.toLowerCase());
  }

  const matches = new Set();
  for (const mapping of groupMappings) {
    if (!isRecord(mapping) || !isGuid(mapping.groupId) || !isId(mapping.apiKeyId)) {
      throw new EntraPolicyError("ENTRA_MAPPING_INVALID");
    }
    if (signed.has(mapping.groupId.toLowerCase())) matches.add(mapping.apiKeyId);
  }

  if (matches.size === 0) throw new EntraPolicyError("ENTRA_GROUP_UNMAPPED");
  if (matches.size > 1) throw new EntraPolicyError("ENTRA_GROUP_AMBIGUOUS");
  return [...matches][0];
}

function invalidTemplate() {
  return new EntraPolicyError("ENTRA_TEMPLATE_POLICY_INVALID");
}

/** Reject parsed JSON that would lose precision or could poison a prototype. */
function assertRepresentable(value, depth = 0) {
  if (depth > MAX_DEPTH) throw invalidTemplate();
  if (isNumber(value)) {
    if (!Number.isFinite(value) || Number.isInteger(value) && !Number.isSafeInteger(value)) throw invalidTemplate();
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) assertRepresentable(item, depth + 1);
    return;
  }
  if (!isRecord(value)) return;
  for (const key of Object.keys(value)) {
    if (UNSAFE_KEYS.has(key)) throw invalidTemplate();
    assertRepresentable(value[key], depth + 1);
  }
}

/** Parse one stored TEXT column. Anything but a string of valid JSON throws. */
function parseColumn(raw) {
  if (!isString(raw)) throw invalidTemplate();
  const value = JSON.parse(raw);
  assertRepresentable(value);
  return value;
}

function projectPolicy(raw) {
  if (raw === null) return null;
  const stored = parseColumn(raw);
  if (!isRecord(stored)) throw invalidTemplate();
  // The shared normalizer reads `false`, `[]` or blank text as zero, which
  // silently removes a windowed limit. Refuse those before it runs.
  for (const field of LIMIT_FIELDS) {
    if (!Object.hasOwn(stored, field)) continue;
    const limit = stored[field];
    if (limit !== null && limit !== "" && !isNumber(limit) && !isNonBlank(limit)) throw invalidTemplate();
  }
  const policy = normalizeApiKeyPolicy(stored);
  // The normalizer rebuilds modelAccess; keep nested fields it does not know.
  if (isRecord(stored.modelAccess)) policy.modelAccess = { ...stored.modelAccess, ...policy.modelAccess };
  return policy;
}

function projectCombos(raw) {
  if (raw === null) return [];
  const combos = parseColumn(raw);
  if (!Array.isArray(combos) || !combos.every(isLookupText)) throw invalidTemplate();
  return combos;
}

/** JSON with object keys in code-unit order; array order is preserved. */
function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (!isRecord(value)) return JSON.stringify(value);
  const members = Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`);
  return `{${members.join(",")}}`;
}

/** Sort only the arrays that are enforced as sets. Unknown arrays keep order. */
function fingerprintPolicy(policy) {
  if (policy === null) return null;
  const semantic = { ...policy };
  if (semantic.allowedModels) semantic.allowedModels = sortedSet(semantic.allowedModels);
  if (semantic.modelAccess) {
    semantic.modelAccess = { ...semantic.modelAccess, patterns: sortedSet(semantic.modelAccess.patterns) };
  }
  return semantic;
}

/**
 * Snapshot the authority stored on a template key.
 *
 * `row` is the RAW `apiKeys` row, with `policy` and `allowedCombos` still as
 * stored JSON text. All four authority columns must be present. SQL NULL keeps
 * its existing meaning: no policy (`policy: null`), all combos
 * (`allowedCombos: []`), no daily limit, no expiry. Malformed storage throws
 * `EntraPolicyError`; it is never read as empty. An already past `expiresAt`
 * is returned as is.
 *
 * Combo names and provider connection ids are database lookup values, so NUL
 * or any other control character in them throws; nothing is stripped.
 *
 * `providerConnectionIds` are the key's relation rows; `[]` means the key is
 * unscoped. The fingerprint changes when scope changes, including when a
 * cascade deletes the last relation and the key becomes unscoped, so callers
 * must compare fingerprints before reusing a stored snapshot.
 *
 * The result holds no credential, key id, name, usage, or token claim, and the
 * inputs are not modified.
 *
 * @param {{policy: string|null, allowedCombos: string|null, dailyLimitTokens: number|null, expiresAt: string|null}} row
 * @param {string[]} providerConnectionIds
 * @returns {{policy: object|null, allowedCombos: string[], dailyLimitTokens: number|null,
 *   expiresAt: string|null, providerConnectionIds: string[], fingerprint: string}}
 */
export function snapshotEntraPolicy(row, providerConnectionIds) {
  try {
    if (!isRecord(row) || !["policy", "allowedCombos", "dailyLimitTokens", "expiresAt"].every((column) => Object.hasOwn(row, column))) {
      throw invalidTemplate();
    }
    // Array.from turns sparse holes into undefined so they cannot be skipped.
    if (!Array.isArray(providerConnectionIds) || !Array.from(providerConnectionIds).every(isId)) throw invalidTemplate();
    const { dailyLimitTokens } = row;
    if (dailyLimitTokens !== null && (!Number.isSafeInteger(dailyLimitTokens) || dailyLimitTokens < 0)) throw invalidTemplate();

    const authority = {
      policy: projectPolicy(row.policy),
      allowedCombos: projectCombos(row.allowedCombos),
      dailyLimitTokens,
      expiresAt: canonicalizeApiKeyExpiresAt(row.expiresAt),
      providerConnectionIds: sortedSet(providerConnectionIds),
    };
    const semantic = canonicalJson({
      ...authority,
      policy: fingerprintPolicy(authority.policy),
      allowedCombos: sortedSet(authority.allowedCombos),
    });
    return { ...authority, fingerprint: `v1:${createHash("sha256").update(semantic).digest("hex")}` };
  } catch {
    // Parser and validator messages can quote stored text; do not pass them on.
    throw invalidTemplate();
  }
}

/**
 * True only for two identical, well-formed `v1` fingerprints. Missing, unknown
 * version, or malformed values never match, including each other.
 *
 * @param {string} a
 * @param {string} b
 * @returns {boolean}
 */
export function sameEntraPolicyFingerprint(a, b) {
  return isString(a) && FINGERPRINT.test(a) && a === b;
}
