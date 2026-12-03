/**
 * Common tunnel-provider interface (#2291). Internal to the app.
 *
 * Callers inject a manager's existing operations. This module imports no
 * manager, runs nothing on load or construction, and keeps no tunnel state.
 * Ownership, generations, settings writes and child processes stay with the
 * managers, and their exports and result shapes are unchanged.
 *
 * @module src/lib/tunnel/shared/providerContract
 */

import { isFunction, isRecord, isString } from "../../../shared/utils/typeChecks.js";

const OPERATIONS = ["enable", "disable", "getStatus", "getService", "isReconnecting"];

/**
 * @typedef {object} TunnelProviderStatus
 * @property {string} providerId
 * @property {boolean} enabled - the manager's `enabled`
 * @property {boolean} running - the manager's `running`
 * @property {string} tunnelUrl - the manager's `tunnelUrl`
 * @property {object} details - the manager's untouched status object
 */

/**
 * @typedef {object} TunnelProvider
 * @property {string} providerId
 * @property {(localPort?: number) => Promise<object>} enable
 * @property {() => Promise<object>} disable
 * @property {() => Promise<TunnelProviderStatus>} getStatus
 * @property {() => object} getService - the manager's live service object
 * @property {() => boolean} isReconnecting - read from the manager on each call
 */

/**
 * Refuses a provider that lacks an id or any operation. No operation is called.
 *
 * @param {TunnelProvider} provider
 * @returns {TunnelProvider} the same object
 * @throws {TypeError}
 */
export function assertTunnelProvider(provider) {
  if (!isRecord(provider)) throw new TypeError("Tunnel provider is missing");
  if (!isString(provider.providerId) || provider.providerId === "") {
    throw new TypeError("Tunnel provider is missing providerId");
  }
  for (const name of OPERATIONS) {
    if (!isFunction(provider[name])) {
      throw new TypeError(`Tunnel provider "${provider.providerId}" is missing ${name}()`);
    }
  }
  return provider;
}

/**
 * Wraps a manager's operations in the common interface.
 *
 * `enable`, `disable`, `getService` and `isReconnecting` return exactly what the
 * injected operation returns, and its errors are not caught or wrapped. An
 * omitted `localPort` reaches the manager as `undefined`, so its own default
 * port applies. `enable` may resolve to a non-success result such as
 * `needsLogin`; it is passed through for the caller to read.
 *
 * `getStatus` copies `enabled`, `running` and `tunnelUrl` from the manager's
 * status. It does not derive them from `externalTunnel`, `systemTailscale` or
 * other fields, which remain available on `details`.
 *
 * @param {TunnelProvider} operations - `getStatus` here is the manager's own,
 *   returning its native status object
 * @returns {TunnelProvider}
 * @throws {TypeError} when the id or an operation is missing
 */
export function createTunnelProvider(operations) {
  const { providerId, enable, disable, getStatus, getService, isReconnecting } =
    assertTunnelProvider(operations);

  return {
    providerId,
    enable: (localPort) => enable(localPort),
    disable: () => disable(),
    async getStatus() {
      const details = await getStatus();
      return {
        providerId,
        enabled: details.enabled,
        running: details.running,
        tunnelUrl: details.tunnelUrl,
        details,
      };
    },
    getService: () => getService(),
    isReconnecting: () => isReconnecting(),
  };
}
