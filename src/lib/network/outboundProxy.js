import { isUndefined } from "../../shared/utils/typeChecks.js";

/**
 * Outbound proxy environment management.
 *
 * The dashboard can point the gateway at an outbound proxy. The provider
 * transports read the proxy from the process environment, so the dashboard
 * mirrors its configuration into `HTTP_PROXY`, `HTTPS_PROXY`, `ALL_PROXY` and
 * `NO_PROXY`.
 *
 * Contract (#2780):
 *
 * 1. The dashboard owns only the variables it actually wrote. Every write
 *    records the value the variable held before (`prior`, `undefined` when the
 *    variable was absent) together with the value the dashboard last wrote
 *    (`applied`).
 * 2. When the dashboard stops managing a variable it restores `prior`: the
 *    operator's value, or removal of the variable when it was absent before.
 *    A variable the dashboard never wrote is never touched, and a stale
 *    `NINE_ROUTER_PROXY_MANAGED=1` marker from an earlier run never
 *    authorizes deleting operator values.
 * 3. A value the operator changed after the dashboard wrote it wins: the
 *    recorded `prior` value is not restored over it.
 * 4. Repeated updates keep the original `prior` value, so a second write
 *    never turns the dashboard's own previous value into the restored one.
 * 5. Ownership is in-memory only. It lives on the `process.env` object, so
 *    every module instance in the process (route handlers, the boot-time
 *    initializer, duplicated bundles) shares one view of it, while replacing
 *    `process.env` starts from a clean slate. No environment snapshot is
 *    serialized and nothing is persisted to disk.
 *
 * `NINE_ROUTER_PROXY_MANAGED` is dashboard state rather than operator state:
 * it is set while the dashboard manages the proxy environment and removed when
 * it stops, so the flag never claims an ownership that no longer exists.
 *
 * @module src/lib/network/outboundProxy
 */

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

// Variables the dashboard mirrors into the process environment. The lowercase
// twins are read by the transports but never written here.
const PROXY_ENV_VARS = ["HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY"];
const NO_PROXY_ENV_VARS = ["NO_PROXY"];
// Dashboard-owned echoes of the configured values.
const MANAGED_PROXY_URL_ENV_VAR = "NINE_ROUTER_PROXY_URL";
const MANAGED_NO_PROXY_ENV_VAR = "NINE_ROUTER_NO_PROXY";
// Dashboard-owned state flag.
const MANAGED_FLAG_ENV_VAR = "NINE_ROUTER_PROXY_MANAGED";

// The proxy URL group and the no-proxy group are managed independently: an
// update may clear one of them while the other keeps running.
const PROXY_GROUP = [...PROXY_ENV_VARS, MANAGED_PROXY_URL_ENV_VAR];
const NO_PROXY_GROUP = [...NO_PROXY_ENV_VARS, MANAGED_NO_PROXY_ENV_VAR];

// Ownership registry, keyed by the live `process.env` object. Symbol.for
// keeps the key stable across duplicate module instances of this file, and
// the WeakMap keeps the records attached to the environment they describe.
const OWNERSHIP_REGISTRY_KEY = Symbol.for("durindoor.outboundProxy.ownership");

function getOwnershipRegistry() {
  const scope = globalThis;
  const existing = scope[OWNERSHIP_REGISTRY_KEY];
  if (existing) return existing;
  const registry = new WeakMap();
  Object.defineProperty(scope, OWNERSHIP_REGISTRY_KEY, {
    value: registry,
    enumerable: false,
    writable: false,
    configurable: true
  });
  return registry;
}

function getOwnershipRecords(env) {
  const registry = getOwnershipRegistry();
  const existing = registry.get(env);
  if (existing) return existing;
  const records = new Map();
  registry.set(env, records);
  return records;
}

/**
 * Take ownership of `name` and write `value` into it. The value the variable
 * held before the first write is kept, so later releases hand the operator's
 * value back instead of the dashboard's own previous write.
 */
function claimEnvVar(records, env, name, value) {
  const record = records.get(name);
  if (record) {
    record.applied = value;
  } else {
    records.set(name, { prior: env[name], applied: value });
  }
  env[name] = value;
}

/**
 * Stop managing `name` and restore the value it held before the dashboard
 * touched it. Variables the dashboard never wrote, and values the operator
 * changed after the dashboard wrote them, are left alone.
 */
function releaseEnvVar(records, env, name) {
  const record = records.get(name);
  if (!record) return;
  records.delete(name);
  if (env[name] !== record.applied) return;
  if (record.prior === undefined) delete env[name];
  else env[name] = record.prior;
}

function claimGroup(records, env, names, value) {
  for (const name of names) claimEnvVar(records, env, name, value);
}

function releaseGroup(records, env, names) {
  for (const name of names) releaseEnvVar(records, env, name);
}

export function applyOutboundProxyEnv(
{ outboundProxyEnabled, outboundProxyUrl, outboundNoProxy } = {})
{
  if (isUndefined(globalThis.process) || !process.env) return;
  const env = process.env;
  const records = getOwnershipRecords(env);
  const enabled = Boolean(outboundProxyEnabled);
  const proxyUrl = normalizeString(outboundProxyUrl);
  const noProxy = normalizeString(outboundNoProxy);

  // Disabled: hand back every variable the dashboard owns and leave the
  // operator's environment exactly as it is.
  if (!enabled) {
    releaseGroup(records, env, PROXY_GROUP);
    releaseGroup(records, env, NO_PROXY_GROUP);
    delete env[MANAGED_FLAG_ENV_VAR];
    return;
  }

  // When enabled:
  // - A usable value is written and marked as managed.
  // - A blank or unusable value releases the group, so the previous value
  //   comes back while the other group keeps running.
  const proxyValue = proxyUrl ? validateProxyUrl(proxyUrl) : null;
  const noProxyValue = noProxy || null;

  if (proxyValue) claimGroup(records, env, PROXY_GROUP, proxyValue);
  else releaseGroup(records, env, PROXY_GROUP);

  if (noProxyValue) claimGroup(records, env, NO_PROXY_GROUP, noProxyValue);
  else releaseGroup(records, env, NO_PROXY_GROUP);

  if (proxyValue || noProxyValue) env[MANAGED_FLAG_ENV_VAR] = "1";
  else delete env[MANAGED_FLAG_ENV_VAR];
}
