import { addAutoModelSelectors } from "@/shared/utils/autoModelSelectors.js";
import { corsHeaders } from "@/lib/http/cors.js";
import { LLM_KIND, buildModelsList } from "./buildModelsList.js";
import { buildModelsResponse } from "./_shared.js";
import { headOkResponse } from "open-sse/translator/validate.js";
import { getProviderValidationGuard } from "open-sse/utils/outboundUrlGuard.js";
import { filterModelsForRequest, getRequestModelDiscoveryOptions } from "@/sse/services/modelAccess.js";

/**
 * Handle CORS preflight
 */
export async function OPTIONS() {
  return new Response(null, {
    headers: {
      ...corsHeaders(["GET", "HEAD", "OPTIONS"]),
    },
  });
}

/**
 * GET /v1/models - OpenAI compatible models list (LLM/chat models only by default).
 * For other capabilities use /v1/models/{kind} (image, tts, stt, embedding, image-to-text, web).
 */
export async function GET(request) {
  try {
    // OmniRoute #6966: live model-list discovery uses the same local-first
    // SSRF guard tier as the provider test-connection path
    // (`getProviderValidationGuard`), so LAN-local OpenAI-compatible providers
    // (e.g. LM Studio) list models under the default settings while
    // cloud-metadata endpoints stay blocked. See buildModelsList.js JSDoc.
    // Keys with a model access rule only see the models they may call.
    const options = { ...await getRequestModelDiscoveryOptions(request), signal: request.signal };
    const models = await filterModelsForRequest(request, await buildModelsList([LLM_KIND], getProviderValidationGuard(), options));
    const data = await filterModelsForRequest(request, addAutoModelSelectors(models, LLM_KIND));
    return buildModelsResponse(request, data);
  } catch (error) {
    console.log("Error fetching models:", error);
    return Response.json(
      { error: { message: error.message, type: "server_error" } },
      { status: 500 }
    );
  }
}

/**
 * HEAD /v1/models (OmniRoute #6608 / #6517).
 *
 * Returns 200 with a null body immediately. Next 16 would otherwise auto-derive
 * HEAD from GET and stream the full model list (~hundreds of KB); SDK health
 * probes then hang ~6s waiting for the body RFC 9110 §9.3.2 says must be empty.
 */
export async function HEAD() {
  return headOkResponse();
}
