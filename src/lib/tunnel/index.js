import { cloudflareProvider } from "./cloudflare/provider.js";
import { tailscaleProvider } from "./tailscale/provider.js";

// Common provider interface (#2291). The named manager exports below remain
// available and behave as before.
const TUNNEL_PROVIDERS = new Map(
  [cloudflareProvider, tailscaleProvider].map((provider) => [provider.providerId, provider]),
);

/**
 * Returns the adapter for an existing tunnel manager. Internal to the app.
 *
 * Lookup calls no manager operation: nothing is enabled, probed or written.
 * There is no default or fallback provider. See `./shared/providerContract.js`
 * for the interface.
 *
 * @param {"cloudflare"|"tailscale"} providerId
 * @returns {import("./shared/providerContract.js").TunnelProvider}
 * @throws {TypeError} when the id is not a known provider
 */
export function getTunnelProvider(providerId) {
  const provider = TUNNEL_PROVIDERS.get(providerId);
  if (!provider) throw new TypeError(`Unknown tunnel provider: ${String(providerId)}`);
  return provider;
}

// Cloudflare service
export {
  enableTunnel,
  disableTunnel,
  getTunnelStatus,
  isTunnelManuallyDisabled,
  isTunnelReconnecting,
  getTunnelService,
  setTunnelUnexpectedExitCallback,
} from "./cloudflare/manager.js";
export {
  killCloudflared,
  isCloudflaredRunning,
  ensureCloudflared,
  getDownloadStatus,
} from "./cloudflare/cloudflared.js";
export { probeUrlAlive as probeCloudflareAlive } from "./cloudflare/healthCheck.js";

// Tailscale service
export {
  enableTailscale,
  disableTailscale,
  getTailscaleStatus,
  isTailscaleReconnecting,
  getTailscaleService,
} from "./tailscale/manager.js";
export {
  isTailscaleInstalled,
  isTailscaleRunning,
  isTailscaleRunningStrict,
  isTailscaleLoggedIn,
  isTailscaleLoggedInStrict,
  isSystemDaemonRunning,
  isDaemonAlive,
  startFunnel,
  getTailscaleBin,
  installTailscale,
  startLogin,
  startDaemonWithPassword,
  TAILSCALE_SOCKET,
} from "./tailscale/tailscale.js";
export { probeUrlAlive as probeTailscaleAlive } from "./tailscale/healthCheck.js";

// Shared
export { loadState, generateShortId } from "./shared/state.js";
export { checkInternet } from "./shared/internetCheck.js";
export {
  RESTART_COOLDOWN_MS,
  NETWORK_SETTLE_MS,
  WATCHDOG_INTERVAL_MS,
  NETWORK_CHECK_INTERVAL_MS,
  VIRTUAL_IFACE_REGEX,
} from "./shared/watchdogConfig.js";
