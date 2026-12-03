import { createErrorResult, parseUpstreamError } from "../utils/error.js";
import { HTTP_STATUS } from "../config/runtimeConfig.js";
import { PROVIDER_MEDIA } from "../providers/index.js";
import { proxyAwareFetch } from "../utils/proxyFetch.js";
import { isObject, isString } from "../../src/shared/utils/typeChecks.js";
import { resolveCredentialProxyOptions } from "../services/oauthCredentialManager.js";
import { headerOnlyCancel, mediaAccounting, returnedImageUnits } from "./mediaAccounting.js";
import { createMediaRegistry, lookupMediaAdapter } from "./mediaRegistry.js";
import { leonardoImageEditAdapter } from "../services/providerParity/native-leonardo-image-edits/index.js";
import { syntxImageAdapter } from "../services/providerParity/native-syntx-media/index.js";

// Native edit adapters, consulted before any edit config so the OpenAI
// multipart passthrough never sees these providers. Each one takes the parsed
// request as received and returns a result whose failures may carry
// `acceptedJob` (a submitted generation that may still bill).
export const IMAGE_EDIT_ADAPTERS = createMediaRegistry({
  // Init-image ticket, token-free pinned storage upload, then a polled generation.
  leonardo: leonardoImageEditAdapter,
  leo: leonardoImageEditAdapter,
  // Unofficial SYNTX web session, not live qualified (OmniRoute c71f0065, MIT):
  // references are uploaded, then sent as one never-replayed design/generate.
  syntx: { edit: editWithSyntx },
  stx: { edit: editWithSyntx },
});

// The SYNTX adapter reads string references only and has no mask input. The
// route also accepts `{ url }` and `{ file_id }` sources and a `mask`, which
// the adapter would drop and still submit a billable edit. Unwrap `{ url }`;
// refuse the rest before any network call.
async function editWithSyntx(options) {
  const { formData, jsonBody } = options;
  const refuse = (message) => ({ ...createErrorResult(HTTP_STATUS.BAD_REQUEST, message), phase: "request" });
  if (jsonBody?.mask != null || formData?.has("mask") || formData?.has("mask[]")) return refuse("SYNTX image edits do not support masks");
  if (!jsonBody) return syntxImageAdapter.edit(options);

  const body = { ...jsonBody };
  for (const field of ["image", "images", "image_url", "image_urls"]) {
    if (body[field] == null) continue;
    const sources = [body[field]].flat();
    if (!sources.every((source) => isImageSource(source) && (isString(source) || isString(source.url)))) {
      return refuse("SYNTX image edit sources must be URL or data URI strings, or { url } objects");
    }
    body[field] = sources.map((source) => toImageSource(source).url);
  }
  return syntxImageAdapter.edit({ ...options, jsonBody: body });
}

export function getImageEditAdapter(provider) {
  return lookupMediaAdapter(IMAGE_EDIT_ADAPTERS, provider);
}

const XAI_IMAGE_EDIT_FIELDS = new Set(["n", "response_format", "quality", "resolution", "aspect_ratio", "storage_options"]);

export function isImageSource(value) {
  if (isString(value)) return value.trim().length > 0;
  if (!isRecord(value)) return false;
  const hasUrl = isString(value.url) && value.url.trim().length > 0;
  const hasFile = isString(value.file_id) && value.file_id.trim().length > 0;
  return hasUrl !== hasFile &&
    (value.type === undefined || hasUrl && value.type === "image_url") &&
    Object.keys(value).every((key) => key === "url" || key === "file_id" || key === "type");
}

function toImageSource(value) {
  if (isString(value) && value.trim()) return { url: value };
  if (isRecord(value) && isImageSource(value)) return { ...value };
  throw new Error("image must be a nonempty URL/data URI or an object containing url or file_id");
}

async function toMultipartImageSource(value) {
  if (!(value instanceof Blob)) return toImageSource(value);
  return { url: `data:${value.type || "application/octet-stream"};base64,${Buffer.from(await value.arrayBuffer()).toString("base64")}` };
}

function setXaiImages(upstream, sources) {
  if (!sources.length || sources.length > 5) throw new Error("xAI image edits require between 1 and 5 source images");
  if (sources.length === 1) upstream.image = sources[0];else upstream.images = sources;
}

async function buildXaiImageEditBody(formData, jsonBody, model) {
  const upstream = { ...jsonBody, model, prompt: jsonBody?.prompt || formData.get("prompt") };
  if (jsonBody) {
    delete upstream.image;
    delete upstream.images;
    const hasImage = jsonBody.image !== undefined;
    const hasImages = jsonBody.images !== undefined;
    if (hasImage === hasImages) throw new Error("xAI image edits require exactly one of image or images");
    if (hasImages ? !Array.isArray(jsonBody.images) : Array.isArray(jsonBody.image)) throw new Error("xAI image edits require image as one source or images as an array of sources");
    const rawSources = hasImages ? jsonBody.images : [jsonBody.image];
    const sources = rawSources.map(toImageSource);
    setXaiImages(upstream, sources);
    return upstream;
  }

  for (const field of XAI_IMAGE_EDIT_FIELDS) {
    const value = formData.get(field);
    if (value !== null) upstream[field] = field === "n" ? Number(value) : field === "storage_options" ? JSON.parse(value) : value;
  }
  const sources = await Promise.all([...formData.getAll("image"), ...formData.getAll("images")].map(toMultipartImageSource));
  setXaiImages(upstream, sources);
  return upstream;
}

function isRecord(value) {
  return value !== null && isObject(value) && !Array.isArray(value);
}

// OpenAI-compatible providers derive `/images/edits` from generations. Native
// providers may declare their distinct endpoint and wire format explicitly.
export function getImageEditConfig(mediaCfg) {
  const nativeConfig = isRecord(mediaCfg?.imageEditConfig) ? mediaCfg.imageEditConfig : null;
  if (nativeConfig) return nativeConfig;
  const imageConfig = isRecord(mediaCfg) ? mediaCfg.imageConfig : undefined;
  const baseUrl = deriveImageEditsUrl(imageConfig);
  return baseUrl ? { baseUrl, format: "multipart", headers: imageConfig?.headers } : null;
}

export function deriveImageEditsUrl(imageConfig) {
  const rec = isRecord(imageConfig) ? imageConfig : undefined;
  const base = isString(rec?.baseUrl) ? rec.baseUrl : undefined;
  if (base && /\/images\/generations$/.test(base)) return base.replace(/\/generations$/, "/edits");
  return null;
}

/**
 * Core image-edit handler — OpenAI-compatible /v1/images/edits multipart passthrough.
 * Forwards the client's multipart formData (image, mask, prompt, model, n, size,
 * response_format) verbatim to the provider's /images/edits endpoint, overriding
 * `model` with the resolved upstream id.
 *
 * @param {object} options
 * @param {FormData} options.formData
 * @param {object|null} [options.jsonBody]
 * @param {object} options.modelInfo - { provider, model }
 * @param {object} [options.log]
 * @param {AbortSignal} [options.signal] - Client cancellation signal forwarded to the provider
 * @param {function} [options.onRequestSuccess] - Called only after the 2xx body is fully read
 * A client cancel while a non-2xx error body is read also returns 499, so the
 * caller neither cools the account nor falls back.
 * A client cancel while the 2xx body is read returns 499 with
 * `cancelledAfterHeaders: true` and no usage: the unread body could have been an
 * error envelope, so the status alone proves no billable work and records nothing.
 * @returns {Promise<{ success: boolean, response: Response, status?: number, error?: string, cancelledAfterHeaders?: boolean }>}
 */
export async function handleImageEditCore({
  formData,
  jsonBody = null,
  modelInfo,
  credentials = null,
  log = null,
  onRequestSuccess = null,
  signal
}) {
  const { provider, model } = modelInfo;
  const native = getImageEditAdapter(provider);
  if (native) {
    try {
      return await native.edit({ model, formData: jsonBody ? null : formData, jsonBody, credentials, signal, log });
    } catch {
      if (signal?.aborted) return createErrorResult(499, "Image edit request aborted");
      return createErrorResult(HTTP_STATUS.BAD_GATEWAY, "Image edit failed");
    }
  }
  const mediaCfg = PROVIDER_MEDIA[provider];
  const editConfig = getImageEditConfig(mediaCfg);
  if (!editConfig?.baseUrl) {
    return createErrorResult(HTTP_STATUS.BAD_REQUEST, `Provider '${provider}' does not expose an image edit endpoint`);
  }

  const isNativeJson = editConfig.format === "json";
  if (jsonBody && !isNativeJson) {
    return createErrorResult(HTTP_STATUS.BAD_REQUEST, `Provider '${provider}' requires multipart image edits`);
  }
  let upstream;
  try {
    if (isNativeJson) {
      upstream = await buildXaiImageEditBody(formData, jsonBody, model);
    } else {
      upstream = new FormData();
      for (const [key, value] of formData.entries()) {
        if (key === "model") continue;
        if (value instanceof Blob) upstream.append(key, value, value.name || key);else upstream.append(key, value);
      }
      upstream.append("model", model);
    }
  } catch (err) {
    return createErrorResult(HTTP_STATUS.BAD_REQUEST, err?.message || "Invalid image edit request");
  }

  const headers = {};
  const cfgHeaders = isRecord(editConfig.headers) ? editConfig.headers : {};
  for (const [k, v] of Object.entries(cfgHeaders)) headers[k] = v;
  if (isNativeJson) headers["Content-Type"] = "application/json";
  const key = credentials?.apiKey || credentials?.accessToken;
  if (key) headers.Authorization = `Bearer ${key}`;

  log?.debug?.("IMAGE-EDIT", `${provider} | ${model} | ${editConfig.baseUrl}`);
  let res;
  try {
    res = await proxyAwareFetch(editConfig.baseUrl, { method: "POST", headers, body: isNativeJson ? JSON.stringify(upstream) : upstream, signal }, resolveCredentialProxyOptions(credentials));
  } catch (err) {
    if (signal?.aborted || err?.name === "AbortError") return createErrorResult(499, "Image edit request aborted");
    return createErrorResult(HTTP_STATUS.BAD_GATEWAY, err?.message || "Image edit request failed");
  }
  if (!res.ok) {
    let errInfo;
    try {
      errInfo = await parseUpstreamError(res, null, { signal });
    } catch (err) {
      // A client cancel mid error-body read is a cancel, not an upstream
      // failure: no account cooldown, no fallback, no usage.
      if (signal?.aborted) return createErrorResult(499, "Image edit request aborted");
      throw err;
    }
    return createErrorResult(errInfo.statusCode || res.status, errInfo.message || `Upstream error from ${provider}`);
  }
  let text;
  try {
    text = await res.text();
  } catch (err) {
    // Other read failures keep propagating: the provider may already have billed.
    if (!signal?.aborted) throw err;
    // Nothing of the body was read, so the 2xx alone proves no billable work.
    return headerOnlyCancel(createErrorResult(499, "Image edit request aborted"), log, provider, model);
  }
  // Account health clears only once the successful body has been read.
  if (onRequestSuccess) await onRequestSuccess();
  let value = null;
  try { value = JSON.parse(text); } catch { /* Preserve opaque successful responses. */ }
  const accounting = mediaAccounting(value, provider, "image");
  returnedImageUnits(accounting, value);
  return { success: true, status: res.status, accounting, response: new Response(text, { status: 200, headers: { "Content-Type": res.headers.get("content-type") || "application/json", "Access-Control-Allow-Origin": "*" } }) };
}
