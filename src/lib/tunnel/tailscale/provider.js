/**
 * Internal common interface for the existing Tailscale manager. Legacy manager
 * exports remain available and retain ownership of all tunnel state and effects.
 */
import { createTunnelProvider } from "../shared/providerContract.js";
import {
  enableTailscale,
  disableTailscale,
  getTailscaleStatus,
  getTailscaleService,
  isTailscaleReconnecting,
} from "./manager.js";

export const tailscaleProvider = createTunnelProvider({
  providerId: "tailscale",
  enable: enableTailscale,
  disable: disableTailscale,
  getStatus: getTailscaleStatus,
  getService: getTailscaleService,
  isReconnecting: isTailscaleReconnecting,
});
