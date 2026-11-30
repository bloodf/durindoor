import {
  createCombo,
  updateCombo,
  deleteCombo,
  getComboById,
  getComboByName,
  ComboMemberError,
  validateConnectionIds,
  ConnectionGroupValidationError
} from "@/lib/localDb";
import { resetComboRotation, resetComboScoring } from "open-sse/services/combo.js";
import { normalizeComboCapabilities } from "open-sse/providers/capabilities.js";
import { normalizeComboModelId } from "./modelIds.js";

import { normalizeComboCustomPrompt, ComboNameConflictError } from "../db/repos/combosRepo.js";

import { isBoolean, isString } from "@/shared/utils/typeChecks.js";

const MAX_ALLOWLIST_IDS = 500;

// Validate combo name: only a-z, A-Z, 0-9, -, _ and .
const VALID_NAME_REGEX = /^[a-zA-Z0-9_.\-]+$/;

/**
 * Combo validation / not-found failure carrying the HTTP status the REST
 * routes and the MCP control tools both map onto their own error shape.
 */
export class ComboManagementError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = "ComboManagementError";
    this.status = status;
  }
}

function validateNoLog(body) {
  if (Object.hasOwn(body, "noLog") && !isBoolean(body.noLog)) {
    throw new ComboManagementError("noLog must be a boolean");
  }
}

async function parseAllowedConnectionIds(body) {
  if (!Object.prototype.hasOwnProperty.call(body, "allowedConnectionIds")) return undefined;
  if (!Array.isArray(body.allowedConnectionIds) || body.allowedConnectionIds.length > MAX_ALLOWLIST_IDS) {
    throw new ComboManagementError(`allowedConnectionIds must be an array with at most ${MAX_ALLOWLIST_IDS} ids`);
  }
  return await validateConnectionIds(body.allowedConnectionIds);
}

/**
 * Member/allowlist validation errors are caller mistakes, not server faults.
 *
 * A name conflict is the same kind of mistake. The repository raises it from
 * inside the combo graph write transaction, where the exact name is claimed
 * under the graph lock, so the loser of a create/create or rename/rename race
 * is reported as a client conflict instead of a raw driver failure that the
 * REST route would answer with a generic 500.
 */
function asManagementError(error) {
  if (error instanceof ComboManagementError) return error;
  if (error instanceof ComboMemberError || error instanceof ConnectionGroupValidationError) {
    return new ComboManagementError(error.message, 400);
  }
  if (error instanceof ComboNameConflictError) {
    return new ComboManagementError(error.message, 400);
  }
  return null;
}

/**
 * Caller-side contract for a combo name.
 *
 * A name must be a non-empty string drawn from the allowed character set.
 * `RegExp.test` stringifies its argument, so a number or a boolean would pass
 * the pattern as "123" / "true" and be stored as a non-string; the type is
 * therefore checked before the pattern runs and a name is never coerced.
 *
 * Omitted (undefined), null and empty names are reported as missing, every
 * other non-string is a type error. Both are caller mistakes (400) and are
 * rejected before anything is persisted.
 */
function assertValidName(name) {
  if (name === undefined || name === null || name === "") {
    throw new ComboManagementError("Name is required");
  }
  if (!isString(name)) {
    throw new ComboManagementError("Name must be a string");
  }
  if (!VALID_NAME_REGEX.test(name)) {
    throw new ComboManagementError("Name can only contain letters, numbers, -, _ and .");
  }
}

/**
 * Fast rejection of a name another combo already stores.
 *
 * This read is a convenience, not the enforcement point: it runs before the
 * write transaction, so two writers can both pass it. The repository claims
 * the exact name inside the combo graph write transaction, under the shared
 * graph lock, and that claim is what decides the race.
 */
async function assertNameAvailable(name, excludeId) {
  const existing = await getComboByName(name);
  // The stored id and the caller's id can differ in type (route string vs number).
  if (existing && String(existing.id) !== String(excludeId)) {
    throw new ComboManagementError("Combo name already exists");
  }
}

/**
 * Normalize `models`, and `members[].id` with it so weights still match.
 * A non-array `models` is left for the repository to reject.
 */
function normalizeTargets(models, members) {
  if (!Array.isArray(models)) return { models, members };
  const ids = models.map(normalizeComboModelId);
  if (ids.includes(null)) throw new ComboManagementError("Models must contain valid model IDs");
  return {
    models: ids,
    members: Array.isArray(members)
      ? members.map((member) => member ? { ...member, id: normalizeComboModelId(member.id) } : member)
      : members
  };
}

function normalizeCapabilities(capabilities) {
  const normalized = normalizeComboCapabilities(capabilities);
  if (!normalized.ok) throw new ComboManagementError(normalized.error);
  return normalized.capabilities;
}

/**
 * Create a combo from an untrusted body.
 *
 * A name another combo already stores is rejected twice over: the read here
 * rejects it before the write, and the repository claims the exact name inside
 * the combo graph write transaction, so two simultaneous creates of the same
 * name cannot both pass a check and then persist. The loser of that race is
 * reported as a client conflict, not as a server fault.
 *
 * @throws {ComboManagementError} 400 for a caller mistake, including an exact
 * name another combo already stores.
 */
export async function createComboManaged(body) {
  try {
    validateNoLog(body ?? {});
    const { name, models, members, kind, capabilities, noLog } = body ?? {};
    const allowedConnectionIds = await parseAllowedConnectionIds(body ?? {});

    // An unusable name is a caller mistake: it never reaches the repository.
    assertValidName(name);
    const normalizedCapabilities = normalizeCapabilities(capabilities);
    const targets = normalizeTargets(models || [], members);
    await assertNameAvailable(name);

    const data = {
      name,
      models: targets.models,
      members: targets.members,
      kind: kind || null,
      capabilities: normalizedCapabilities,
      allowedConnectionIds,
    };
    // Missing create fields stay absent. The repository stores null prompts and false noLog.
    if (Object.hasOwn(body ?? {}, "noLog")) data.noLog = noLog;
    if (Object.hasOwn(body ?? {}, "customPrompt")) {
      data.customPrompt = normalizeComboCustomPrompt(body.customPrompt);
    }
    return await createCombo(data);
  } catch (error) {
    const mapped = asManagementError(error);
    if (mapped) throw mapped;
    throw error;
  }
}

/**
 * Update a combo and invalidate its rotation/scoring state.
 *
 * A rename claims the exact name inside the combo graph write transaction,
 * before the row is updated and before the name-based grants follow it. The
 * read above is a fast rejection; the claim in the repository is what decides
 * a race, so two simultaneous renames onto the same name leave one combo
 * renamed and report the other one as a client conflict. An update that does
 * not change the name keeps the stored one and never touches the name claim.
 *
 * @throws {ComboManagementError} 400 for a caller mistake, including an exact
 * name another combo already stores; 404 when the combo does not exist.
 */
export async function updateComboManaged(id, patch) {
  try {
    // Omitted field preserves the stored policy; explicit [] clears it.
    const body = { ...(patch ?? {}) };
    validateNoLog(body);
    if (Object.prototype.hasOwnProperty.call(body, "allowedConnectionIds")) {
      body.allowedConnectionIds = await parseAllowedConnectionIds(body);
    }
    // An omitted name keeps the stored one; an explicitly supplied name is
    // validated even when it is empty, null or not a string. The read here is
    // a fast rejection; the exact name is claimed by the repository inside the
    // combo graph write transaction, so a concurrent rename cannot pass a
    // check and then persist anyway.
    if (Object.hasOwn(body, "name")) {
      assertValidName(body.name);
      await assertNameAvailable(body.name, id);
    }
    if (Object.hasOwn(body, "models")) {
      const targets = normalizeTargets(body.models, body.members);
      body.models = targets.models;
      if (Object.hasOwn(body, "members")) body.members = targets.members;
    }
    if (Object.hasOwn(body, "capabilities")) {
      body.capabilities = normalizeCapabilities(body.capabilities);
    }

    // Capture previous name to invalidate rotation state on rename
    const prev = await getComboById(id);
    const combo = await updateCombo(id, body);
    if (!combo) throw new ComboManagementError("Combo not found", 404);

    // Invalidate rotation + scoring state (models/strategy/name may have changed)
    if (prev?.name) { resetComboRotation(prev.name); resetComboScoring(prev.name); }
    if (combo.name && combo.name !== prev?.name) { resetComboRotation(combo.name); resetComboScoring(combo.name); }

    return combo;
  } catch (error) {
    const mapped = asManagementError(error);
    if (mapped) throw mapped;
    throw error;
  }
}

/**
 * Delete a combo and invalidate its rotation/scoring state.
 * @throws {ComboManagementError} 404 when the combo does not exist.
 */
export async function deleteComboManaged(id) {
  const prev = await getComboById(id);
  const success = await deleteCombo(id);
  if (!success) throw new ComboManagementError("Combo not found", 404);
  if (prev?.name) { resetComboRotation(prev.name); resetComboScoring(prev.name); }
  return { success: true };
}
