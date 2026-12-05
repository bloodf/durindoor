import { BaseExecutor } from "./base.js";
import { getProviderPluginManifestHeader } from "../config/providerPluginManifestUrl.js";
import { createExecutorSender } from "./sendRequest.js";
import { isObject, isString } from "../utils/typeChecks.js";

const DEFAULT_HOST = "127.0.0.1";
const DEFAULT_PORT = "8317";
const URL_CACHE_TTL_MS = 60_000;
let cachedUrl = null;

export function clearCliproxyapiUrlCache() {
  cachedUrl = null;
}

/**
 * @param {{ getSettings?: () => Promise<object> }} [runtime] - Trusted host bindings.
 *   Without `getSettings` the environment or default address is used.
 */
async function resolveCliproxyapiBaseUrl(runtime) {
  if (cachedUrl && Date.now() - cachedUrl.ts < URL_CACHE_TTL_MS) return cachedUrl.url;

  try {
    const settings = await runtime?.getSettings?.();
    if (isString(settings?.cliproxyapi_url) && settings.cliproxyapi_url.trim()) {
      cachedUrl = { url: settings.cliproxyapi_url.trim().replace(/\/+$/, ""), ts: Date.now() };
      return cachedUrl.url;
    }
  } catch {

    // Environment/default fallback below.
  }
  const host = process.env.CLIPROXYAPI_HOST || DEFAULT_HOST;
  const port = process.env.CLIPROXYAPI_PORT || DEFAULT_PORT;
  cachedUrl = { url: `http://${host}:${port}`, ts: Date.now() };
  return cachedUrl.url;
}

function resolveCliproxyapiBaseUrlSync() {
  if (cachedUrl && Date.now() - cachedUrl.ts < URL_CACHE_TTL_MS) return cachedUrl.url;
  const host = process.env.CLIPROXYAPI_HOST || DEFAULT_HOST;
  const port = process.env.CLIPROXYAPI_PORT || DEFAULT_PORT;
  return `http://${host}:${port}`;
}

export { resolveCliproxyapiBaseUrl };

export function isCliproxyapiDeepModeEnabled(providerSpecificData) {
  return providerSpecificData?.cliproxyapiMode === "claude-native";
}

/**
 * CLIProxyAPI passthrough executor.
 *
 * It preserves chatCore's translated body and delegates dispatch to a local
 * CLIProxyAPI-compatible sidecar. The manifest header lets the sidecar discover
 * DurinDoor provider metadata without importing this JS runtime.
 */
export class CliproxyapiExecutor extends BaseExecutor {
  constructor(baseUrl = resolveCliproxyapiBaseUrlSync()) {
    super("cliproxyapi", {
      baseUrl: `${baseUrl}/v1/chat/completions`,
      headers: { "Content-Type": "application/json" },
      noAuth: true
    });
    this.noAuth = true;
  }

  buildUrl() {
    return `${resolveCliproxyapiBaseUrlSync()}/v1/chat/completions`;
  }

  buildHeaders(credentials, stream = true) {
    const headers = {
      "Content-Type": "application/json",
      ...getProviderPluginManifestHeader()
    };
    const key = credentials?.apiKey || credentials?.accessToken;
    if (key) headers.Authorization = `Bearer ${key}`;
    if (stream) headers.Accept = "text/event-stream";
    return headers;
  }

  async execute(input) {
    const { model, body, stream, credentials, signal, log, runtime } = input;
    const baseUrl = await resolveCliproxyapiBaseUrl(runtime);
    const url = `${baseUrl}/v1/chat/completions`;
    const transformedBody =
    body && isObject(body) ? { ...body, model: body.model || model } : body;
    const headers = this.buildHeaders(credentials, stream);
    const sender = createExecutorSender(this, input, { observePatchedFetch: false });

    log?.debug?.("CLIPROXYAPI", `dispatch ${model} -> ${url}`);
    // The sidecar is local: no connection proxy options.
    const response = await sender.sendRequest(url, {
      method: "POST",
      headers,
      // Keep bridge metadata internal; serialize failure meaning on a wire-only copy.
      body: JSON.stringify(this.prepareOpenAIToolMessagesForWire(transformedBody)),
      signal
    }, null, { unrouted: true });
    return { response, url, headers, transformedBody, attemptStartedAt: sender.attemptStartedAt };
  }
}
