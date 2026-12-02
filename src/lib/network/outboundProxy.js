import { isUndefined } from "../../shared/utils/typeChecks.js";
function normalizeString(value) {
  if (value === undefined || value === null) return "";
  return String(value).trim();
}

const ALLOWED_PROXY_SCHEMES = ["http:", "https:", "socks5:", "socks4:", "socks5h:", "socks4a:"];

function validateProxyUrl(url) {
  if (!url) return null;
  if (/[\n\r`$]/.test(url)) return null;
  try {
    const parsed = new URL(url);
    if (!ALLOWED_PROXY_SCHEMES.includes(parsed.protocol)) return null;
    return parsed.href;
  } catch {
    return null;
  }
}

// Process-local ownership survives module reloads, but never persists proxy credentials.
// A shared legacy marker is not evidence that we own any individual variable.
const OWNERSHIP_KEY = Symbol.for("durindoor.outboundProxy.envOwnership");
const PROXY_VARIABLES = ["HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "NINE_ROUTER_PROXY_URL"];

function applyVariable(ownership, name, value) {
  let record = ownership.get(name);
  if (record && process.env[name] !== record.managed) record.external = true;
  if (value === undefined) {
    if (record && !record.external) {
      if (record.prior === undefined) delete process.env[name];
      else process.env[name] = record.prior;
    }
    ownership.delete(name);
    return;
  }
  // Once another writer intervenes, leave its value alone until this field is released.
  if (record?.external) return;
  if (!record) {
    record = { prior: process.env[name], managed: value, external: false };
    ownership.set(name, record);
  }
  process.env[name] = value;
  record.managed = value;
}

export function applyOutboundProxyEnv(
{ outboundProxyEnabled, outboundProxyUrl, outboundNoProxy } = {})
{
  if (isUndefined(globalThis.process) || !process.env) return;
  const ownership = globalThis[OWNERSHIP_KEY] ??= new Map();
  const enabled = Boolean(outboundProxyEnabled);
  const proxyUrl = normalizeString(outboundProxyUrl);
  const noProxy = normalizeString(outboundNoProxy);
  const validated = enabled && proxyUrl ? validateProxyUrl(proxyUrl) : undefined;

  // Invalid nonempty URLs leave existing proxy ownership and values unchanged.
  if (!enabled || !proxyUrl || validated) {
    for (const name of PROXY_VARIABLES) {
      applyVariable(ownership, name, enabled && validated ? validated : undefined);
    }
  }
  applyVariable(ownership, "NO_PROXY", enabled && noProxy ? noProxy : undefined);
  applyVariable(ownership, "NINE_ROUTER_NO_PROXY", enabled && noProxy ? noProxy : undefined);
  const hasProxy = PROXY_VARIABLES.some(name => ownership.has(name));
  applyVariable(ownership, "NINE_ROUTER_PROXY_MANAGED",
    enabled && (hasProxy || noProxy) ? "1" : undefined);
}
