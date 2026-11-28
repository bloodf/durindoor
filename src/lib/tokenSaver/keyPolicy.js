/**
 * Per-key token saver contract for frozen 9router #5203.
 *
 * Storage shape, the only copy:
 * `apiKeys.policy.tokenSaver` is either absent or exactly these six booleans:
 * `overrideEnabled`, `enabled`, `rtkEnabled`, `headroomEnabled`,
 * `cavemanEnabled`, `ponytailEnabled`. There is no tokenSaver column and no
 * second policy document.
 *
 * API shape: create, list, get and update accept and return a top-level
 * `tokenSaver` field. That field is an adapter over `policy.tokenSaver`.
 * Omission leaves the stored value. `null` removes it. A partial object, a
 * non-boolean, or an unknown nested field is rejected. If the body also sends
 * `policy.tokenSaver` or `policy: null`, the two spellings must agree; this
 * module does not pick one and drop the other.
 *
 * Resolution, given an already authenticated key record (no raw-key lookup):
 * `overrideEnabled: false`, a missing record, or a null saver inherits the
 * caller's four global module flags. `overrideEnabled: true` returns
 * `enabled && moduleFlag` for each of `rtkEnabled`, `headroomEnabled`,
 * `cavemanEnabled` and `ponytailEnabled`. Levels, URLs, prompts and pxpipe
 * are not resolved here.
 *
 * A malformed stored policy or nested saver throws. It is not rewritten to
 * null. Chat direct, nested, fusion and retry propagation is still required
 * in the runtime handoff. Dashboard editing is still required in the UI
 * handoff. This module does not activate compression.
 */
import { isBoolean, isObject } from "../../shared/utils/typeChecks.js";

export const TOKEN_SAVER_MODULE_FIELDS = Object.freeze([
  "rtkEnabled",
  "headroomEnabled",
  "cavemanEnabled",
  "ponytailEnabled",
]);

export const TOKEN_SAVER_FIELDS = Object.freeze([
  "overrideEnabled",
  "enabled",
  ...TOKEN_SAVER_MODULE_FIELDS,
]);

function isRecord(value) {
  return value !== null && isObject(value) && !Array.isArray(value);
}

/**
 * @param {unknown} value `null` clears. Any other value must be the six booleans.
 * @returns {null | {overrideEnabled: boolean, enabled: boolean, rtkEnabled: boolean, headroomEnabled: boolean, cavemanEnabled: boolean, ponytailEnabled: boolean}}
 */
export function normalizeTokenSaver(value) {
  if (value === null) return null;
  if (!isRecord(value)) throw new TypeError("tokenSaver must be null or a policy object");
  if (Object.keys(value).some((field) => !TOKEN_SAVER_FIELDS.includes(field))) {
    throw new TypeError("tokenSaver contains unsupported fields");
  }
  for (const field of TOKEN_SAVER_FIELDS) {
    if (!Object.hasOwn(value, field) || !isBoolean(value[field])) {
      throw new TypeError(`tokenSaver.${field} must be a boolean`);
    }
  }
  return Object.fromEntries(TOKEN_SAVER_FIELDS.map((field) => [field, value[field]]));
}

function sameTokenSaver(left, right) {
  if (left == null || right == null) return left == null && right == null;
  return TOKEN_SAVER_FIELDS.every((field) => left[field] === right[field]);
}

/**
 * Fold top-level `tokenSaver` into the policy input already resolved for this
 * request. Matching spellings stay one value. Different spellings throw.
 *
 * @param {object} body
 * @param {{present?: boolean, value?: object|null, patch?: object}} policyInput
 */
export function applyTokenSaverApiAlias(body, policyInput) {
  if (!isRecord(body) || !Object.hasOwn(body, "tokenSaver")) return policyInput;
  const top = normalizeTokenSaver(body.tokenSaver);
  if (Object.hasOwn(body, "policy")) {
    if (body.policy == null) {
      if (top != null) throw new TypeError("tokenSaver conflicts with policy null");
      return policyInput;
    }
    if (isRecord(body.policy) && Object.hasOwn(body.policy, "tokenSaver")) {
      const nested = normalizeTokenSaver(body.policy.tokenSaver);
      if (!sameTokenSaver(top, nested)) throw new TypeError("tokenSaver conflicts with policy.tokenSaver");
      return policyInput;
    }
  }
  if (policyInput?.present && Object.hasOwn(policyInput, "value") && policyInput.value !== undefined) {
    if (policyInput.value == null) {
      if (top != null) throw new TypeError("tokenSaver conflicts with policy null");
      return policyInput;
    }
    const value = { ...policyInput.value };
    if (top == null) delete value.tokenSaver;
    else value.tokenSaver = top;
    return { present: true, value };
  }
  return { present: true, patch: { ...(policyInput?.patch || {}), tokenSaver: top } };
}

/** Read the stored saver without inventing a second copy. Malformed objects pass through. */
export function tokenSaverFromRecord(record) {
  const policy = record?.policy;
  if (!isRecord(policy) || !Object.hasOwn(policy, "tokenSaver") || policy.tokenSaver == null) return null;
  return policy.tokenSaver;
}

function inheritModules(globals) {
  const source = isRecord(globals) ? globals : {};
  return Object.fromEntries(TOKEN_SAVER_MODULE_FIELDS.map((field) => [field, source[field] === true]));
}

/**
 * Resolve the four module flags for one authenticated key record.
 * Does not read a raw key, and does not copy unrelated compression settings.
 *
 * @param {object|null|undefined} globals
 * @param {object|null|undefined} record `{ policy: { tokenSaver } }` from the key repository
 * @returns {{rtkEnabled: boolean, headroomEnabled: boolean, cavemanEnabled: boolean, ponytailEnabled: boolean}}
 */
export function resolveKeyTokenSaverFlags(globals, record) {
  const inherited = inheritModules(globals);
  const policy = record?.policy;
  if (policy == null) return inherited;
  if (!isRecord(policy)) throw new TypeError("API-key policy must be an object or null");
  if (!Object.hasOwn(policy, "tokenSaver") || policy.tokenSaver == null) return inherited;
  const tokenSaver = normalizeTokenSaver(policy.tokenSaver);
  if (tokenSaver == null || tokenSaver.overrideEnabled !== true) return inherited;
  return Object.fromEntries(TOKEN_SAVER_MODULE_FIELDS.map((field) => [
    field,
    tokenSaver.enabled === true && tokenSaver[field] === true,
  ]));
}
