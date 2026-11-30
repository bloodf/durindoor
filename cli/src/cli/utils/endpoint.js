const api = require("../api/client");

const COLORS = {
  reset: "\x1b[0m",
  green: "\x1b[32m"
};

/**
 * Get endpoint URL from the nested tunnel status; invalid, query-bearing, fragment-bearing or unavailable URLs use the local endpoint.
 * @param {number} port - Local server port
 * @returns {Promise<{endpoint: string, tunnelEnabled: boolean}>}
 */
async function getEndpoint(port) {
  const result = await api.getTunnelStatus();
  const tunnel = result?.success ? result.data?.tunnel : null;
  const publicUrl = tunnel?.publicUrl;
  const tunnelEnabled = tunnel?.enabled === true && Object.prototype.toString.call(publicUrl) === "[object String]" && URL.canParse(publicUrl) && !/[?#]/.test(publicUrl) && /^https?:\/\/[^\s/]+(?:\/[^\s]*)?$/i.test(publicUrl);
  
  const endpoint = tunnelEnabled && publicUrl ? `${publicUrl}/v1` : `http://localhost:${port}/v1`;
  return { endpoint, tunnelEnabled };
}

/**
 * Get endpoint with color formatting
 * @param {number} port - Local server port
 * @returns {Promise<string>} Colored endpoint string
 */
async function getEndpointColored(port) {
  const { endpoint, tunnelEnabled } = await getEndpoint(port);
  return tunnelEnabled ? `${COLORS.green}${endpoint}${COLORS.reset}` : endpoint;
}

module.exports = { getEndpoint, getEndpointColored };
