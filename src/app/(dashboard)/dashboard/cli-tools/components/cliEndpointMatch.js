// Only match full endpoint origins and path segments. A lookalike hostname or
// "localhost" in a query string does not mean the tool is using DurinDoor.
const localHosts = new Set(["localhost", "127.0.0.1", "0.0.0.0", "[::1]"]);

/** Keep the picker, manual examples and saved API base on the same versioned path. */
export function ensureV1(value) {
  return (value || "").replace(/^\s*([a-z][a-z\d+.-]*:\/\/)?([^?#]*)/i, (_, scheme = "", rest) => {
    const base = rest.replace(/[\s/]+$/, "");
    return scheme + base + (!base || base.endsWith("/v1") ? "" : "/v1");
  });
}

function parseEndpoint(value) {
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) ? url : null;
  } catch {
    return null;
  }
}

export function matchKnownEndpoint(currentUrl, { tunnelPublicUrl, tailscaleUrl, cloudUrl } = {}) {
  const current = parseEndpoint(currentUrl);
  if (!current) return false;
  if (localHosts.has(current.hostname)) return true;
  return [tunnelPublicUrl, tailscaleUrl, cloudUrl].some((value) => {
    if (!value) return false;
    const endpoint = parseEndpoint(value);
    if (!endpoint || current.origin !== endpoint.origin) return false;
    const path = endpoint.pathname.replace(/\/+$/, "");
    return current.pathname === path || current.pathname.startsWith(`${path}/`);
  });
}
