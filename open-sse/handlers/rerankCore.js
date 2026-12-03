import { createErrorResult, parseUpstreamError } from "../utils/error.js";
import { HTTP_STATUS } from "../config/runtimeConfig.js";
import { getExecutor } from "../executors/index.js";
import { PROVIDERS, PROVIDER_MEDIA } from "../providers/index.js";
import { proxyAwareFetch } from "../utils/proxyFetch.js";
import { resolveCredentialProxyOptions } from "../services/oauthCredentialManager.js";
import { isObject, isString } from "../../src/shared/utils/typeChecks.js";
import { mediaAccounting } from "./mediaAccounting.js";
import { DEEPINFRA_ID, handleDeepinfraNative } from "../services/providerParity/native-deepinfra-embedding-rerank/index.js";
import { SILICONFLOW_ID, handleSiliconflowRerankNative } from "../services/providerParity/native-siliconflow-rerank/index.js";
import { TOGETHER_ID, handleTogetherRerankNative } from "../services/providerParity/native-together-rerank/index.js";

/**
 * Providers whose rerank runs one bounded native submit (validated request,
 * rebuilt response, upstream bodies never relayed) instead of the passthrough.
 */
const NATIVE_RERANK = Object.freeze({
  [SILICONFLOW_ID]: handleSiliconflowRerankNative,
  [TOGETHER_ID]: handleTogetherRerankNative,
});

function isRecord(value) {
  return value !== null && isObject(value) && !Array.isArray(value);
}

// Derive a provider's /rerank endpoint from two sources:
//   - chat providers: PROVIDERS[id].baseUrl ending in /chat/completions
//   - embedding-only providers: PROVIDER_MEDIA[id].embeddingConfig.baseUrl ending in /embeddings
//     (these have transport:null, so they are absent from PROVIDERS)
// Returns null when no rerank endpoint can be derived.
export function deriveRerankUrl(transportCfg, mediaCfg) {
  const mc = isRecord(mediaCfg) ? mediaCfg : undefined;
  if (isString(mc?.rerankConfig?.baseUrl)) return mc.rerankConfig.baseUrl;
  const tc = isRecord(transportCfg) ? transportCfg : undefined;
  const chat = isString(tc?.baseUrl) ? tc.baseUrl : undefined;
  if (chat && /\/chat\/completions$/.test(chat)) return chat.replace(/\/chat\/completions$/, "/rerank");
  const emb = isString(mc?.embeddingConfig?.baseUrl) ? mc.embeddingConfig.baseUrl : undefined;
  if (emb && /\/embeddings$/.test(emb)) return emb.replace(/\/embeddings$/, "/rerank");
  return null;
}

/**
 * Core rerank handler — generic passthrough for Cohere/Jina/Voyage-style /rerank.
 * Forwards { model, query, documents, top_n, ... } verbatim; the provider's native
 * response shape is returned unchanged.
 * Raw receipt accounting is returned separately from the unchanged response body.
 *
 * @param {object} options
 * @param {object} options.body - Request body { model, query, documents, top_n, ... }
 * @param {object} options.modelInfo - { provider, model }
 * @param {object} [options.credentials]
 * @param {object} [options.log]
 * @param {function} [options.onRequestSuccess]
 * @returns {Promise<{ success: boolean, response: Response, status?: number, error?: string }>}
 */
export async function handleRerankCore({
  body,
  modelInfo,
  credentials = null,
  log = null,
  onRequestSuccess = null,
  signal
}) {
  const { provider, model } = modelInfo;
  // DeepInfra ranks through its native /v1/inference/{model} envelope; the
  // derived /v1/openai/rerank is not an equivalent endpoint.
  if (provider === DEEPINFRA_ID) {
    const result = await handleDeepinfraNative({ kind: "rerank", body, modelInfo: { provider, model }, credentials, signal });
    if (result.success && onRequestSuccess) await onRequestSuccess();
    return result;
  }
  const native = Object.hasOwn(NATIVE_RERANK, provider) ? NATIVE_RERANK[provider] : null;
  if (native) {
    const result = await native({ body, modelInfo: { provider, model }, credentials, signal });
    if (result.success && onRequestSuccess) await onRequestSuccess();
    return result;
  }
  const url = deriveRerankUrl(PROVIDERS[provider], PROVIDER_MEDIA[provider]);
  if (!url) {
    return createErrorResult(HTTP_STATUS.BAD_REQUEST, `Provider '${provider}' does not expose a derivable /rerank endpoint`);
  }

  const executor = getExecutor(provider);
  const headers = executor.buildHeaders(credentials || {}, false, null, model);

  log?.debug?.("RERANK", `${provider} | ${model} | ${url}`);

  let res;
  try {
    res = await proxyAwareFetch(url, {
      method: "POST",
      signal,
      headers,
      body: JSON.stringify({ ...body, model })
    }, resolveCredentialProxyOptions(credentials));
  } catch (err) {
    return createErrorResult(HTTP_STATUS.BAD_GATEWAY, err?.message || "Rerank request failed");
  }

  if (!res.ok) {
    const errInfo = await parseUpstreamError(res, executor);
    return createErrorResult(errInfo.statusCode || res.status, errInfo.message || `Upstream error from ${provider}`);
  }

  if (onRequestSuccess) await onRequestSuccess();

  const text = await res.text();
  let raw;
  try { raw = JSON.parse(text); } catch { /* Preserve opaque successful responses. */ }
  const accounting = mediaAccounting(raw, provider, "rerank");
  return {
    success: true,
    status: res.status,
    accounting,
    response: new Response(text, {
      status: 200,
      headers: {
        "Content-Type": res.headers.get("content-type") || "application/json",
        "Access-Control-Allow-Origin": "*"
      }
    })
  };
}
