/**
 * Stored-connection refresh ownership shared by the request path
 * (src/shared/services/providerCredentials.js refreshAndUpdateCredentials) and
 * the proactive/background path (src/sse/services/tokenRefresh.js
 * checkAndRefreshToken) (#2313).
 *
 * Both entrypoints can rotate the same stored connection. Without one owner, a
 * request refresh and a proactive refresh each present the same single-use
 * refresh token: the loser is answered with `invalid_grant`/`refresh_token_reused`
 * (or, for a connection-bound Codex grant, a refused durable claim) and returns
 * stale or reauth-required credentials even though the winner already
 * published fresh ones.
 *
 * At most one flight is registered per connection at a time. A flight stays
 * registered, and shutdown-tracked through trackRefreshPersistence, until its
 * owner's durable publication (guarded commit, winner reload) settles; nothing
 * is cached after it settles. Arriving callers either:
 * - join it, only when the entrypoint opted into result sharing and the flight
 *   has the identical key (same connection, same credential epoch, same
 *   effective proxy route) and the same kind, so the result contract and
 *   validation profile are the caller's own; or
 * - wait for its publication, then let the entrypoint reload the stored row
 *   and re-evaluate with its own validation/publication policy, instead of
 *   presenting an already-spent refresh token a second time.
 *
 * Keys are SHA-256 digests (digestMemoryKey/proxyRouteFingerprint); no raw
 * token, proxy URL or pool id is retained. This sits above, and does not
 * replace, the purpose-specific protections below it: the rotation-group lane
 * and ALS reentrancy in refreshSerializer.js, the token dedup in
 * tokenRefresh/dedup.js, the oauthCredentialManager lock, CAS publication and
 * the Antigravity lease.
 */

import { digestMemoryKey } from "../utils/memoryKey.js";
import { proxyRouteFingerprint } from "./tokenRefresh/dedup.js";
import { trackRefreshPersistence } from "./refreshSerializer.js";

/** @type {Map<string, RefreshFlight>} connection digest -> active flight */
const flights = new Map();

/**
 * @typedef {object} RefreshFlightIdentity
 * @property {string} connectionKey Digest of provider + connection id.
 * @property {string} key Digest of connection + credential epoch + proxy route.
 */

/**
 * @typedef {object} RefreshFlight
 * @property {string} key
 * @property {string} kind Entrypoint that owns validation and publication.
 * @property {boolean} shareResults Whether same-kind exact-key callers may join.
 * @property {Promise<unknown>} operation Owner operation through durable publication.
 * @property {Promise<void>} settled Resolves (never rejects) once `operation` settles.
 * @property {Promise<void>} laneAcquired Resolves when the physical rotation lane is held.
 */

/**
 * Build the digest identity of one refresh attempt.
 *
 * @param {object} input
 * @param {string} input.provider
 * @param {string} input.connectionId Stored connection id.
 * @param {object} input.refreshContext providerRefreshContext() of the presented credentials.
 * @param {object|null} input.proxyOptions Effective proxy options for the network call.
 * @returns {RefreshFlightIdentity|null} null when the credentials are not a stored connection.
 */
export function refreshFlightIdentity({ provider, connectionId, refreshContext, proxyOptions }) {
  if (!provider || !connectionId) return null;
  const connectionKey = digestMemoryKey("refresh-flight-connection", provider, connectionId);
  const epoch = digestMemoryKey("refresh-flight-epoch", JSON.stringify(refreshContext ?? null));
  return {
    connectionKey,
    key: digestMemoryKey("refresh-flight", connectionKey, epoch, proxyRouteFingerprint(proxyOptions))
  };
}

/**
 * Claim refresh ownership for one stored connection.
 *
 * Loop: with no active flight, `start(onLaneAcquired)` is called synchronously
 * and registered before any other caller can observe the gap. A joinable
 * flight is returned as-is. Any other flight is awaited through `waitFor`
 * (which applies the caller's own abort/deadline policy and may throw), then
 * `reevaluate()` runs; a non-undefined value ends the claim with that value,
 * otherwise the loop checks again.
 *
 * @param {RefreshFlightIdentity|null} identity
 * @param {object} options
 * @param {string} options.kind
 * @param {boolean} [options.shareResults=false]
 * @param {(onLaneAcquired: () => void) => Promise<unknown>} options.start
 * @param {(flight: RefreshFlight) => Promise<unknown>} [options.waitFor]
 * @param {() => Promise<unknown>} options.reevaluate
 * @returns {Promise<{ flight: RefreshFlight, joined: boolean } | { value: unknown }>}
 */
export async function claimRefreshFlight(identity, { kind, shareResults = false, start, waitFor = (flight) => flight.settled, reevaluate }) {
  for (;;) {
    // Credentials with no stored connection have nothing to coordinate; they
    // still get a shutdown-tracked flight of their own.
    const active = identity ? flights.get(identity.connectionKey) : null;
    if (!active) return { flight: startFlight(identity, kind, shareResults, start), joined: false };
    if (isJoinable(active, identity, kind, shareResults)) return { flight: active, joined: true };
    await waitFor(active);
    const value = await reevaluate();
    if (value !== undefined) return { value };
  }
}

/**
 * Return the active flight a caller may join without waiting, or null.
 * Only an exact key (connection + credential epoch + proxy route) of the same
 * result-sharing kind is joinable.
 *
 * @param {RefreshFlightIdentity|null} identity
 * @param {string} kind
 * @returns {RefreshFlight|null}
 */
export function findJoinableRefreshFlight(identity, kind) {
  const active = identity ? flights.get(identity.connectionKey) : null;
  return active && isJoinable(active, identity, kind, true) ? active : null;
}

function isJoinable(active, identity, kind, shareResults) {
  return shareResults && active.shareResults && active.kind === kind && active.key === identity.key;
}

function startFlight(identity, kind, shareResults, start) {
  let signalLaneAcquired;
  const laneAcquired = new Promise((resolve) => {
    signalLaneAcquired = resolve;
  });
  const operation = start(() => signalLaneAcquired());
  const settled = operation.then(() => {}, () => {});
  /** @type {RefreshFlight} */
  const flight = { key: identity?.key ?? null, kind, shareResults, operation, settled, laneAcquired };
  if (identity) flights.set(identity.connectionKey, flight);
  // The owner's store write runs inside `operation`; shutdown drains it.
  trackRefreshPersistence(operation);
  settled.then(() => {
    // A settled flight must release its own lane signal so no waiter hangs on it.
    signalLaneAcquired();
    if (identity && flights.get(identity.connectionKey) === flight) flights.delete(identity.connectionKey);
  });
  return flight;
}

/** Test helper: number of active flights. */
export function __getRefreshFlightCountForTesting() {
  return flights.size;
}
