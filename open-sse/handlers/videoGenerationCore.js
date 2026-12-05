import { createErrorResult } from "../utils/error.js";
import { HTTP_STATUS } from "../config/runtimeConfig.js";
import { getExecutor } from "../executors/index.js";
import { mediaAccounting } from "./mediaAccounting.js";
import { getVideoConfig } from "./videoCore.js";
import { isNumber, isString } from "../utils/typeChecks.js";
import { getVideoGenerationAdapter, VIDEO_GENERATION_RESPONSE_FORMATS } from "./videoProviders/index.js";

/** Providers /v1/video/generations can run (async job APIs use /v1/videos). */
export const supportsVideoGeneration = (provider) => provider === "veoaifree-web" || getVideoGenerationAdapter(provider) !== null;

/**
 * Run a job adapter (videoProviders/index.js). An unsupported response format
 * is refused before anything is sent; a failure the provider may still bill
 * keeps the adapter's `acceptedJob` for the route to record.
 */
async function generateWithAdapter(adapter, { model, body, credentials, signal, log }) {
  const formats = adapter.responseFormats ?? VIDEO_GENERATION_RESPONSE_FORMATS;
  const requested = body.response_format ?? adapter.defaultResponseFormat ?? "url";
  if (!formats.includes(requested)) {
    return createErrorResult(HTTP_STATUS.BAD_REQUEST, `This provider supports response_format ${formats.join(", ")} only`);
  }
  try {
    return await adapter.generate({ model, body, credentials, signal, log });
  } catch (error) {
    if (signal?.aborted || error?.name === "AbortError") return createErrorResult(499, "Video generation request aborted");
    return createErrorResult(HTTP_STATUS.BAD_GATEWAY, "Video generation failed");
  }
}

/** Return receipt accounting separately; never bill requested duration or prompt length. */
/**
 * Adapter boundary: `adapterOverride` is a trusted, in-process argument the app
 * handler passes for app-bound adapters (adobe-firefly-web, whose app adapter
 * supplies a lazy DATA_DIR callback). It is never read from the body,
 * credentials or any serialized payload, and it replaces only the registry
 * lookup; the prompt check and the adapter response-format guard still run.
 */
export async function handleVideoGenerationCore({ provider, model, body, credentials, signal, log, adapterOverride }) {
  if (!body?.prompt) return createErrorResult(HTTP_STATUS.BAD_REQUEST, "Missing required field: prompt");
  const adapter = adapterOverride ?? getVideoGenerationAdapter(provider);
  if (adapter) return generateWithAdapter(adapter, { model, body, credentials, signal, log });
  if (!supportsVideoGeneration(provider)) {
    // The provider may still serve video through the async job API, so name
    // the endpoint that can run it instead of denying video altogether.
    const hint = getVideoConfig(provider) ? " Use /v1/videos for asynchronous video jobs." : "";
    return createErrorResult(HTTP_STATUS.BAD_REQUEST, `Provider '${provider}' does not support synchronous video generation on /v1/video/generations.${hint}`);
  }
  try {
    const proxyOptions = {
      connectionProxyEnabled: credentials?.providerSpecificData?.connectionProxyEnabled === true,
      connectionProxyUrl: credentials?.providerSpecificData?.connectionProxyUrl || "",
      connectionNoProxy: credentials?.providerSpecificData?.connectionNoProxy || "",
      vercelRelayUrl: credentials?.providerSpecificData?.vercelRelayUrl || "",
    };
    const result = await getExecutor(provider).execute({
      model,
      body,
      stream: false,
      credentials: credentials || { apiKey: "public" },
      signal,
      proxyOptions,
    });
    if (!result.response.ok) {
      let message = `Video generation failed (${result.response.status})`;
      try {
        const json = await result.response.clone().json();
        message = json?.error?.message || message;
      } catch {}
      return createErrorResult(result.response.status, message);
    }
    // Read the executor receipt before any response normalization. Keep the
    // original response untouched, including successful opaque payloads.
    let value;
    try { value = await result.response.clone().json(); } catch { /* No reported usage. */ }
    const accounting = mediaAccounting(value, provider, "video");
    const seconds = value?.video?.duration ?? value?.duration ?? value?.seconds;
    const numeric = isString(seconds) && /^\d+(?:\.\d+)?$/.test(seconds) ? Number(seconds) : seconds;
    if (isNumber(numeric) && Number.isFinite(numeric) && numeric >= 0) {
      accounting.nativeUnits.videoSeconds = numeric;
      accounting.meta.nativeUnitsSource = "response-duration";
    }
    return { success: true, response: result.response, accounting };
  } catch (err) {
    return createErrorResult(HTTP_STATUS.BAD_GATEWAY, err?.message || "Video generation failed");
  }
}
