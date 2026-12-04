// Process-local registry of open fal HTTP-WebSocket sessions, so the job route
// (/v1/fal/jobs/{id}) can send follow-up inputs to, or close, a session opened
// by /v1/fal/run. Entries are owned by the resource owner that opened them,
// derived like Files/Batches (resolveResourceOwner: `operator`, the stored key
// id, or `local`); the operator (`allowAllOwners`) may reach any open session.
// A closed session leaves a bounded tombstone so its owner gets 410, not 404.
// Nothing here survives a restart.

/** At most this many sessions may be open in one process (429 beyond). */
export const FAL_MAX_OPEN_SESSIONS = 64;
/** Closed session ids remembered for a 410 answer. */
const MAX_TOMBSTONES = 256;

const sessions = new Map();
const tombstones = new Map();

/** True while another session can be opened. */
export function falSessionCapacity() {
  return sessions.size < FAL_MAX_OPEN_SESSIONS;
}

/** Register an open session; returns its id, or null when the registry is full. */
export function registerFalSession({ connection, ownerId }) {
  if (!ownerId) throw new TypeError("A fal session needs an owner");
  if (!falSessionCapacity()) return null;
  const id = crypto.randomUUID();
  sessions.set(id, { connection, ownerId });
  return id;
}

/**
 * `{ connection }` for an open session the caller owns (or any open session
 * for `allowAllOwners`), `{ ended: true }` for one it owned that has closed,
 * otherwise null (unknown and not owned are indistinguishable).
 */
export function getFalSession(id, { ownerId, allowAllOwners = false } = {}) {
  if (!ownerId) return null;
  const entry = sessions.get(id);
  if (entry) return allowAllOwners === true || entry.ownerId === ownerId ? { connection: entry.connection } : null;
  return tombstones.has(id) && tombstones.get(id) === ownerId ? { ended: true } : null;
}

/** Forget a closed session, keeping a bounded tombstone. */
export function removeFalSession(id) {
  const entry = sessions.get(id);
  if (!entry) return;
  sessions.delete(id);
  tombstones.set(id, entry.ownerId);
  if (tombstones.size > MAX_TOMBSTONES) tombstones.delete(tombstones.keys().next().value);
}

/** Number of open sessions (tests and diagnostics). */
export function falSessionCount() {
  return sessions.size;
}
