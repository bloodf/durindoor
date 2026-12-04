/**
 * Internal common interface for the existing Cloudflare tunnel manager.
 * Legacy manager exports remain available; all lifecycle ownership and behavior
 * stay with the manager, including reuse and retired callbacks.
 */
import { createTunnelProvider } from "../shared/providerContract.js";
import {
  enableTunnel,
  disableTunnel,
  getTunnelStatus,
  getTunnelService,
  isTunnelReconnecting,
} from "./manager.js";

export { enableTunnel, disableTunnel, getTunnelStatus, getTunnelService, isTunnelReconnecting };

export const cloudflareProvider = createTunnelProvider({
  providerId: "cloudflare",
  enable: enableTunnel,
  disable: disableTunnel,
  getStatus: getTunnelStatus,
  getService: getTunnelService,
  isReconnecting: isTunnelReconnecting,
});
