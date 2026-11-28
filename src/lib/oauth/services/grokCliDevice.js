// In-process Grok CLI device poll (#2034). The dashboard's one-step /poll
// stays a single request. This binds the production transport for a caller
// that already holds the device code, such as a server-side loop.
import { getProvider } from "../providers.js";
import { pollGrokDeviceAuthorization } from "../providerParity/xai-grok-cli/device.js";

export function pollGrokCliDeviceAuthorization({
  deviceCode,
  interval,
  expiresIn,
  signal,
  proxyOptions = null,
  now,
  sleep
} = {}) {
  const provider = getProvider("grok-cli");
  return pollGrokDeviceAuthorization({
    deviceCode,
    interval,
    expiresIn,
    signal,
    now,
    sleep,
    poll: (code) => provider.pollToken(provider.config, code, null, null, proxyOptions)
  });
}
