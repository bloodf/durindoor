// Image upscale core (POST/GET /v1/images/upscale): the registration of
// open-sse/services/providerParity/native-image-upscale (register-wave3-image-upscale).
//
// Registered: topaz (topaz/topaz-enhance) and stability-ai (fast, conservative,
// creative). Unregistered: syntx / stx (no demonstrated identity contract here)
// answers the module's "no upscale adapter is configured" 400 and Adobe Firefly
// (adobe-firefly, firefly, adobe-firefly-api) its fixed 501 `unavailable: true`
// disposition. Neither reads a credential or sends a request.
//
// The core resolves and validates a request before any account is selected,
// then runs one module upscale per selected connection. Every bound, deadline,
// redirect refusal, source-image guard and credential redaction stays in the
// module; this file adds none and removes none.
import { HTTP_STATUS } from "../config/runtimeConfig.js";
import { createErrorResult } from "../utils/error.js";
import { isRecord } from "../../src/shared/utils/typeChecks.js";
import {
  MAX_UPSCALE_SOURCE_BYTES, STABILITY_PROVIDER_ID, TOPAZ_PROVIDER_ID, UPSCALE_ROUTE,
} from "../services/providerParity/native-image-upscale/config.js";
import { isRemoteReference } from "../services/providerParity/native-image-upscale/media.js";
import {
  createImageUpscaleService,
  createStabilityUpscaleAdapter,
  createTopazUpscaleAdapter,
  listImageUpscaleModels,
  parsePublicHttpUrl,
  parseStabilityUpscaleRequest,
  parseTopazUpscaleRequest,
  resolveUpscaleModel,
} from "../services/providerParity/native-image-upscale/index.js";

export const IMAGE_UPSCALE_ROUTE = UPSCALE_ROUTE;

/** Providers whose upscale adapter this gateway serves, with their pure request parsers. */
const REGISTERED = Object.freeze({
  [TOPAZ_PROVIDER_ID]: parseTopazUpscaleRequest,
  [STABILITY_PROVIDER_ID]: parseStabilityUpscaleRequest,
});
export const REGISTERED_UPSCALE_PROVIDERS = Object.freeze(Object.keys(REGISTERED));

/** JSON body cap: the largest inline source as base64, plus envelope room. */
export const IMAGE_UPSCALE_MAX_REQUEST_BYTES = Math.ceil(MAX_UPSCALE_SOURCE_BYTES / 3) * 4 + 64 * 1024;

/** Discovery body: the module's source catalog shape. */
export function listImageUpscaleDiscovery() {
  return { object: "list", data: listImageUpscaleModels() };
}

/**
 * A service holding only the registered adapters. `options` are the module's
 * per-adapter test seams ({ topaz, stability }); production passes none.
 */
export function createRegisteredUpscaleService(options = {}) {
  return createImageUpscaleService({
    adapters: {
      [TOPAZ_PROVIDER_ID]: createTopazUpscaleAdapter(options.topaz),
      [STABILITY_PROVIDER_ID]: createStabilityUpscaleAdapter(options.stability),
    },
  });
}

let defaultService = null;
const service = () => (defaultService ??= createRegisteredUpscaleService());

/**
 * Resolve and validate a request before any account is selected.
 * @returns {Promise<{ provider: string, model: string } | { result: object }>}
 *   `result` is a final error result reached without a credential read or network call.
 */
export async function prepareImageUpscale(body) {
  if (!isRecord(body)) return { result: createErrorResult(HTTP_STATUS.BAD_REQUEST, "Image upscale needs a JSON object body") };
  let resolved;
  try {
    resolved = resolveUpscaleModel(body.model);
  } catch (error) {
    return { result: createErrorResult(error.status ?? HTTP_STATUS.BAD_REQUEST, error.message) };
  }
  // Unavailable and unregistered rows: the service answers its fixed result
  // with no adapter call (no credential, no network).
  if (resolved.unavailable || !REGISTERED[resolved.provider]) return { result: await service().upscale({ body }) };
  try {
    const request = REGISTERED[resolved.provider](resolved.model, body);
    if (isRemoteReference(request.source) && !parsePublicHttpUrl(request.source)) {
      return { result: createErrorResult(HTTP_STATUS.BAD_REQUEST, "Source image URL must be http(s) on a public host without credentials") };
    }
  } catch (error) {
    return { result: createErrorResult(error.status ?? HTTP_STATUS.BAD_REQUEST, error.message) };
  }
  return { provider: resolved.provider, model: resolved.model };
}

/**
 * One upscale on one selected connection.
 * @returns {Promise<object>} the module result: `{ success: true, response, payload, accounting }`
 *   or an error result (`acceptedJob` when the vendor may have run and billed it; never resent)
 */
export function handleImageUpscaleCore({ body, credentials, signal = null, log, upscaleService = service() }) {
  return upscaleService.upscale({ body, credentials, signal, log });
}
