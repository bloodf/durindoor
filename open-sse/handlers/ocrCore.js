// Native OCR core (#2034): one bounded OCR request on the connection the
// caller selected. Ported from OmniRoute c71f0065a7efe9230ec23b96a12253b050c4d7ad
// (MIT) open-sse/handlers/ocr.ts (handleOcr) through the native OCR
// foundation and its provider adapters:
//   - mistral: a fixed dispatcher over the Mistral adapter (https://api.mistral.ai);
//   - azure-document-intelligence: an adapter built per connection for that
//     connection's own Azure endpoint (providerSpecificData.baseUrl);
//   - vertex-deepseek-ocr: runVertexDeepseekOcr (project/region endpoint,
//     Service Account or Bearer credential).
// Every result is the foundation's: `local` when nothing was sent and
// `acceptedJob` when the provider may have done the work. The caller stops
// account fallback on either and never replays an accepted job.
import { HTTP_STATUS } from "../config/runtimeConfig.js";
import { createErrorResult } from "../utils/error.js";
import { createOcrDispatcher, defineOcrAdapter } from "../services/providerParity/native-ocr-foundation/index.js";
import { MISTRAL_OCR_PROVIDER_ID, mistralOcrAdapter } from "../services/providerParity/native-ocr-mistral/index.js";
import {
  AZURE_DI_PROVIDER_ID, azureDocumentIntelligenceEndpoint, azureDocumentIntelligenceOcrSpec,
} from "../services/providerParity/native-ocr-azure-document-intelligence/index.js";
import { VERTEX_DEEPSEEK_OCR_PROVIDER_ID, runVertexDeepseekOcr } from "../services/providerParity/native-ocr-vertex-deepseek-ocr/index.js";

/** Providers the public /v1/ocr route dispatches, in registration order. */
export const OCR_PROVIDER_IDS = Object.freeze([MISTRAL_OCR_PROVIDER_ID, AZURE_DI_PROVIDER_ID, VERTEX_DEEPSEEK_OCR_PROVIDER_ID]);

export const isOcrProvider = (provider) => OCR_PROVIDER_IDS.includes(provider);

const local = (status, message) => ({ ...createErrorResult(status, message), local: true });

/** Dispatcher options shared by every provider; tests inject fetch and sleep. */
function dispatcherOptions(adapter, { fetchImpl, sleepImpl, timeoutMs, maxResponseBytes }) {
  const options = { adapters: [adapter] };
  if (fetchImpl) options.fetchImpl = fetchImpl;
  if (sleepImpl) options.sleepImpl = sleepImpl;
  if (timeoutMs) options.timeoutMs = timeoutMs;
  if (maxResponseBytes) options.maxResponseBytes = maxResponseBytes;
  return options;
}

/**
 * Run one OCR request.
 *
 * @param {object} args
 * @param {string} args.provider the selected provider id
 * @param {string} args.model the resolved model id (without the provider prefix)
 * @param {object} args.body client body `{ model, document, ...provider options }`
 * @param {object} args.credentials the selected connection's credentials
 * @param {AbortSignal} [args.signal]
 * @param {object} [args.log]
 * @param {Function} [args.fetchImpl] transport (tests inject a closed mock)
 * @param {Function} [args.sleepImpl] poll sleep (tests inject a fake)
 * @param {Function} [args.mintToken] Vertex token minter (tests inject a fake)
 * @param {number} [args.timeoutMs] one deadline for submit and polls
 * @param {number} [args.maxResponseBytes]
 * @returns {Promise<object>} the foundation's success or failure result
 */
export async function handleOcrCore({
  provider, model, body, credentials, signal, log, fetchImpl, sleepImpl, mintToken, timeoutMs, maxResponseBytes,
} = {}) {
  if (!isOcrProvider(provider)) return local(HTTP_STATUS.BAD_REQUEST, `Provider '${provider}' does not support OCR`);
  // The route resolved "<provider>/<model>"; the adapters take the bare id.
  const request = { ...body, model: model ?? body?.model };
  const bounds = { fetchImpl, sleepImpl, timeoutMs, maxResponseBytes };

  if (provider === VERTEX_DEEPSEEK_OCR_PROVIDER_ID) {
    const args = { body: request, credentials, signal, log };
    for (const [key, value] of Object.entries({ ...bounds, mintToken })) if (value) args[key] = value;
    return runVertexDeepseekOcr(args);
  }

  let adapter = mistralOcrAdapter;
  if (provider === AZURE_DI_PROVIDER_ID) {
    // The key goes only to the selected connection's own Azure endpoint.
    const endpoint = azureDocumentIntelligenceEndpoint(credentials);
    if (!endpoint) {
      return local(HTTP_STATUS.BAD_REQUEST,
        "Azure Document Intelligence connection needs an https://<resource>.cognitiveservices.azure.com endpoint");
    }
    adapter = defineOcrAdapter(azureDocumentIntelligenceOcrSpec({ endpoint }));
  }
  return createOcrDispatcher(dispatcherOptions(adapter, bounds)).dispatch({ provider, body: request, credentials, signal });
}
