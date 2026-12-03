// Process-local registry of open fal HTTP-WebSocket sessions, so the job route
// (/v1/fal/jobs/{id}) can send follow-up inputs to, or close, a session opened
// by /v1/fal/run. Entries are owned by the client key that opened them. A
// closed session leaves a bounded tombstone so its owner gets 410, not 404.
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
export function registerFalSession({ connection, ownerKeyId }) {
  if (!falSessionCapacity()) return null;
  const id = crypto.randomUUID();
  sessions.set(id, { connection, ownerKeyId: ownerKeyId ?? null });
  return id;
}

/**
 * `{ connection }` for an open session `ownerKeyId` opened, `{ ended: true }`
 * for one it opened that has closed, otherwise null (unknown or not owned).
 */
export function getFalSession(id, ownerKeyId) {
  const owner = ownerKeyId ?? null;
  const entry = sessions.get(id);
  if (entry) return entry.ownerKeyId === owner ? { connection: entry.connection } : null;
  return tombstones.has(id) && tombstones.get(id) === owner ? { ended: true } : null;
}

/** Forget a closed session, keeping a bounded tombstone. */
export function removeFalSession(id) {
  const entry = sessions.get(id);
  if (!entry) return;
  sessions.delete(id);
  tombstones.set(id, entry.ownerKeyId);
  if (tombstones.size > MAX_TOMBSTONES) tombstones.delete(tombstones.keys().next().value);
}

/** Number of open sessions (tests and diagnostics). */
export function falSessionCount() {
  return sessions.size;
}
