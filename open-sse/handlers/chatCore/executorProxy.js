import { getExecutor } from "../../executors/index.js";
import { isCliproxyapiDeepModeEnabled } from "../../executors/cliproxyapi.js";
import { getUpstreamProxyConfigCached } from "./comboContextCache.js";
import { isFunction, isObject, isString } from "../../utils/typeChecks.js";

const CLIPROXYAPI_PROVIDER_ID = "cliproxyapi";
const DEFAULT_FALLBACK_CODES = [429, 500, 502, 503, 504];

function parseFallbackCodes(value) {
  if (!isString(value) || !value.trim()) return DEFAULT_FALLBACK_CODES;
  const parsed = value.
  split(",").
  map((part) => Number.parseInt(part.trim(), 10)).
  filter((code) => Number.isInteger(code));
  return parsed.length ? parsed : DEFAULT_FALLBACK_CODES;
}

async function resolveCliproxyapiModel(providerId, model, providerMapping, runtime) {
  if (providerMapping?.[model]) return providerMapping[model];
  if (providerId === CLIPROXYAPI_PROVIDER_ID) return model;

  const sentinelCfg = await getUpstreamProxyConfigCached(CLIPROXYAPI_PROVIDER_ID, runtime);
  return sentinelCfg.cliproxyapiModelMapping?.[model] || model;
}

async function mapCliproxyapiInput(providerId, input, providerMapping, runtime) {
  const mappedModel = await resolveCliproxyapiModel(providerId, input.model, providerMapping, runtime);
  if (mappedModel === input.model) return input;

  const mappedBody =
  input.body && isObject(input.body) ?
  { ...input.body, model: mappedModel } :
  input.body;

  return { ...input, model: mappedModel, body: mappedBody };
}

async function executeCliproxyapiMapped(proxyExec, providerId, input, providerMapping, runtime) {
  const mapped = await mapCliproxyapiInput(providerId, input, providerMapping, runtime);
  // The host runtime wins over anything the caller put on the input.
  return proxyExec.execute({ ...mapped, runtime });
}

async function getFallbackCodes(runtime) {
  try {
    const settings = await runtime.getSettings();
    return parseFallbackCodes(settings?.cliproxyapi_fallback_codes);
  } catch {
    return DEFAULT_FALLBACK_CODES;
  }
}

/**
 * Resolve the executor for a request, honoring provider-level and
 * per-connection CLIProxyAPI routing overrides.
 *
 * @param {string} providerId - Provider whose executor is resolved.
 * @param {object} [log] - Unified logger for the routing decision lines.
 * @param {object} [providerSpecificData] - Connection overrides (deep mode, mapping).
 * @param {import("./runtime.js").ChatCoreRuntime} runtime - Injected host bindings;
 *   supplies `getSettings` through the proxy-config cache. Required, no default.
 */
export async function resolveExecutorWithProxy(providerId, log, providerSpecificData = null, runtime) {
  if (isCliproxyapiDeepModeEnabled(providerSpecificData)) {
    log?.info?.(
      "UPSTREAM_PROXY",
      `${providerId} routed through CLIProxyAPI (per-connection claude-native override)`
    );
    const proxyExec = getExecutor(CLIPROXYAPI_PROVIDER_ID);
    const nativeExec = getExecutor(providerId);
    const wrapper = Object.create(proxyExec);
    wrapper.noAuth = nativeExec.noAuth === true;
    wrapper.execute = (input) =>
    executeCliproxyapiMapped(proxyExec, providerId, input, providerSpecificData?.cliproxyapiModelMapping, runtime);
    if (isFunction(nativeExec.refreshCredentials)) {
      wrapper.refreshCredentials = nativeExec.refreshCredentials.bind(nativeExec);
    }
    return wrapper;
  }

  const cfg = await getUpstreamProxyConfigCached(providerId, runtime);
  if (!cfg.enabled || cfg.mode === "native") return getExecutor(providerId);

  const proxyExec = getExecutor(CLIPROXYAPI_PROVIDER_ID);
  if (cfg.mode === "cliproxyapi") {
    log?.info?.("UPSTREAM_PROXY", `${providerId} routed through CLIProxyAPI (passthrough)`);
    const nativeExec = getExecutor(providerId);
    const wrapper = Object.create(proxyExec);
    wrapper.noAuth = nativeExec.noAuth === true;
    wrapper.execute = (input) =>
    executeCliproxyapiMapped(proxyExec, providerId, input, cfg.cliproxyapiModelMapping, runtime);
    if (isFunction(nativeExec.refreshCredentials)) {
      wrapper.refreshCredentials = nativeExec.refreshCredentials.bind(nativeExec);
    }
    return wrapper;
  }

  const nativeExec = getExecutor(providerId);
  const fallbackCodes = await getFallbackCodes(runtime);
  const isRetryableStatus = (status) => fallbackCodes.includes(status) || status === 0;
  const wrapper = Object.create(nativeExec);
  wrapper.noAuth = nativeExec.noAuth === true;
  wrapper.execute = async (input) => {
    let result;
    try {
      result = await nativeExec.execute(input);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      log?.info?.("UPSTREAM_PROXY", `${providerId} native error (${message}), retrying via CLIProxyAPI`);
      return executeCliproxyapiMapped(proxyExec, providerId, input, cfg.cliproxyapiModelMapping, runtime);
    }

    if (!isRetryableStatus(result.response.status)) return result;
    log?.info?.(
      "UPSTREAM_PROXY",
      `${providerId} native failed (${result.response.status}), retrying via CLIProxyAPI`
    );
    try {
      await result.response.body?.cancel?.();
    } catch {

      // ignore cancel errors; body may already be consumed or not cancelable
    }
    return executeCliproxyapiMapped(proxyExec, providerId, input, cfg.cliproxyapiModelMapping, runtime);
  };

  return wrapper;
}