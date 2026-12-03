/** Owns bidirectional content conversion and fail-closed tool-output media bounds; bounds mutate grouped messages in place. */
import { HTTP_STATUS } from "../../../config/runtimeConfig.js";
import { MAX_IMAGE_BYTES } from "../../../config/mediaConfig.js";
import { OPENAI_BLOCK, RESPONSES_ITEM } from "../../schema/index.js";
import { responsesImageUrl } from "../../formats/responsesApi.js";
import { parseDataUri } from "../../concerns/image.js";
import { collapseTextParts } from "../../concerns/message.js";
import { isObject, isString } from "../../../../src/shared/utils/typeChecks.js";

/**
 * Lower tool-output content parts without serializing away typed media. Native
 * Responses `input_image` parts become `image_url` parts in a following user
 * message. Other non-text blocks have no shared Chat tool-result representation
 * and fail closed with HTTP 400 before the second hop or upstream dispatch.
 * Missing/non-string text also fails closed. Text-only arrays collapse to text;
 * scalar output keeps its old encoding. Native same-format Responses bypasses
 * this lowering and retains its legal media output.
 */
export function splitToolOutputImages(output) {
  if (!Array.isArray(output)) {
    return { content: isString(output) ? output : JSON.stringify(output), images: [] };
  }
  const images = output.
  filter((c) => c?.type === RESPONSES_ITEM.INPUT_IMAGE).
  map(responsesContentToOpenAI);
  const parts = output.filter((c) => c?.type !== RESPONSES_ITEM.INPUT_IMAGE).map(responsesContentToOpenAI);
  for (const part of parts) {
    if (part?.type !== OPENAI_BLOCK.TEXT || !isString(part.text)) {
      const error = new Error(`UNSUPPORTED_TOOL_OUTPUT: Responses tool-output block "${part?.type ?? "unknown"}" cannot be lowered to Chat; use a native Responses transport`);
      error.statusCode = HTTP_STATUS.BAD_REQUEST;
      throw error;
    }
  }
  if (images.length > 0) parts.push({ type: OPENAI_BLOCK.TEXT, text: "[tool returned an image; see attached]" });
  return { content: parts.length === 0 ? "[]" : collapseTextParts(parts), images };
}

/**
 * Fixed per-request bounds for tool-output images re-injected into Chat
 * history (no configuration surface). Bytes reuse the existing per-image
 * `MAX_IMAGE_BYTES` ceiling at twice that size, measured as URL length (a data
 * URL's length is its base64 payload).
 */
export const MAX_TOOL_OUTPUT_IMAGES = 16;
export const MAX_TOOL_OUTPUT_IMAGE_BYTES = 2 * MAX_IMAGE_BYTES;

const imageUrlSize = (part) => {
  const url = part?.image_url?.url;
  return isString(url) ? url.length : 0;
};

/**
 * Keep the newest tool-output images that fit both budgets and replace older
 * ones, in place, with a text note. Keeping is a strict newest-first prefix, so
 * a smaller older image never survives a newer dropped one; surviving images
 * keep their original order. `groups` are follow-up user messages in history
 * order, each `{ message, entries: [{ part, callId }] }`.
 */
export function boundToolOutputImages(groups, maxCount = MAX_TOOL_OUTPUT_IMAGES, maxBytes = MAX_TOOL_OUTPUT_IMAGE_BYTES) {
  const all = groups.flatMap((g) => g.entries);
  let count = 0;
  let bytes = 0;
  let cut = all.length;
  while (cut > 0) {
    const size = imageUrlSize(all[cut - 1].part);
    if (count + 1 > maxCount || bytes + size > maxBytes) break;
    count++;
    bytes += size;
    cut--;
  }
  if (cut === 0) return;
  const dropped = new Set(all.slice(0, cut));
  for (const { message, entries } of groups) {
    message.content = entries.map((entry) => dropped.has(entry) ?
    { type: OPENAI_BLOCK.TEXT, text: `[Earlier tool output image omitted to bound request size (tool_call_id: ${entry.callId})]` } :
    entry.part);
  }
}

export function responsesContentToOpenAI(c) {
  if (c?.type === RESPONSES_ITEM.INPUT_TEXT || c?.type === RESPONSES_ITEM.OUTPUT_TEXT) return { type: OPENAI_BLOCK.TEXT, text: c.text, ...(c.cache_control?.type === "ephemeral" && { cache_control: c.cache_control }) };
  if (c?.type === RESPONSES_ITEM.INPUT_IMAGE) {
    const url = responsesImageUrl(c);
    return { type: OPENAI_BLOCK.IMAGE_URL, image_url: { url, detail: c.detail || "auto" } };
  }
  if (c?.type === RESPONSES_ITEM.INPUT_FILE) {
    const { file_data, file_id, file_url, filename } = c;
    return { type: OPENAI_BLOCK.FILE, file: Object.fromEntries(Object.entries({ file_data, file_id, file_url, filename }).filter(([, value]) => value !== undefined)) };
  }
  return c;
}

/**
 * Lower one Chat content part to a Responses content part. Chat `image_url`
 * `{url, detail}` becomes `input_image` with a string URL; unknown types
 * (tool_use, tool_result, thinking, ...) are serialized as text.
 */
export function chatPartToResponses(c, contentType) {
  if (c.type === OPENAI_BLOCK.TEXT) return { type: contentType, text: c.text };
  if (c.type === OPENAI_BLOCK.FILE && c.file && isObject(c.file)) {
    const { file_data, file_id, file_url, filename } = c.file;
    return { type: RESPONSES_ITEM.INPUT_FILE, ...Object.fromEntries(Object.entries({ file_data, file_id, file_url, filename }).filter(([, value]) => value !== undefined)) };
  }
  if (contentType === RESPONSES_ITEM.OUTPUT_TEXT && (c.type === OPENAI_BLOCK.IMAGE_URL || c.type === RESPONSES_ITEM.INPUT_IMAGE || c.type === OPENAI_BLOCK.IMAGE)) {
    const url = c.type === OPENAI_BLOCK.IMAGE ? (isString(c.image) ? c.image : null) : (isString(c.image_url) ? c.image_url : c.image_url?.url);
    return { type: contentType, text: isString(url) && url ? `[Image: ${url}]` : "[Image]" };
  }
  if (c.type === OPENAI_BLOCK.IMAGE_URL) {
    const url = isString(c.image_url) ? c.image_url : c.image_url?.url;
    // No usable URL: fall through to the text serialization below.
    if (isString(url) && url) return { type: RESPONSES_ITEM.INPUT_IMAGE, image_url: url, detail: c.image_url?.detail || "auto" };
  }
  if (c.type === OPENAI_BLOCK.IMAGE && parseDataUri(c.image)) {
    return { type: RESPONSES_ITEM.INPUT_IMAGE, image_url: c.image, detail: c.detail || "auto" };
  }
  if (c.type === RESPONSES_ITEM.INPUT_IMAGE) return c;
  const text = c.text || c.content || JSON.stringify(c);
  return { type: contentType, text: isString(text) ? text : JSON.stringify(text) };
}

