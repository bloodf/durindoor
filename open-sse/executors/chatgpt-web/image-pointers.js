/** ChatGPT Web image asset pointer helpers shared by the SSE reader and the async wait. */
import { isObject, isString } from "../../../src/shared/utils/typeChecks.js";


// ChatGPT can announce a `file_upload` placeholder before the real image id.
// It is not downloadable, and accepting it would end the async image wait early.
const UPLOAD_PLACEHOLDER_POINTER_RE = /^(?:(?:file-service|sediment):\/\/)?file_upload/;


function isImagePointer(value) {
  return isString(value) && !UPLOAD_PLACEHOLDER_POINTER_RE.test(value);
}


/**
 * Pull image asset pointers out of a multimodal_text parts array.
 *
 * For text-only messages parts is `["text..."]` and this returns `[]`. For
 * `image_gen` tool output, parts looks like:
 *   [
 *     { content_type: "image_asset_pointer",
 *       asset_pointer: "file-service://file-abc..." or "sediment://..." }
 *   ]
 * We collect every asset_pointer seen so the caller can resolve them once
 * the stream terminates.
 */
function extractImagePointers(parts) {
  const out = [];
  for (const p of parts) {
    if (!p || !isObject(p)) continue;
    const obj = p;
    if (obj.content_type === "image_asset_pointer" && isImagePointer(obj.asset_pointer)) {
      out.push(obj.asset_pointer);
    }
  }
  return out;
}


/**
 * Source forms from decolua/9router #5324 (318edf79ada0bc4b687a17a7b049a746980aca2d):
 * raw file-[A-Za-z0-9_-]{16,} and file_00000000 plus exactly 24 lowercase hex
 * characters, alongside structured pointers and attachment download_url fields.
 * Raw text is read only in assistant/tool image context, never user echoes.
 * URLs remain opaque candidates until the download helper validates their origin;
 * placeholders never terminate the image wait. No recursive whole-document scrape.
 */
function extractMessageImagePointers(message) {
  if (!["assistant", "tool"].includes(message?.author?.role)) return [];
  const parts = Array.isArray(message.content?.parts) ? message.content.parts : [];
  const structured = extractImagePointers(parts);
  const metadata = message.metadata ?? {};
  const imageContext = structured.length > 0 || metadata.async_task_type === "image_gen" ||
    isString(metadata.image_gen_task_id);
  if (!imageContext) return structured;
  const found = new Set(structured);
  for (const part of parts) {
    if (isString(part)) {
      for (const match of part.matchAll(/(?<![A-Za-z0-9_-])(?:file-[A-Za-z0-9_-]{16,}|file_00000000[a-f0-9]{24})(?![A-Za-z0-9_-])/g)) {
        found.add(`file-service://${match[0]}`);
      }
    }
  }
  for (const attachment of [...parts.filter(isObject), ...(Array.isArray(message.attachments) ? message.attachments : []), ...(Array.isArray(metadata.attachments) ? metadata.attachments : [])]) {
    if (isString(attachment?.download_url) && /^https?:\/\//.test(attachment.download_url)) found.add(attachment.download_url);
  }
  return [...found];
}


function imagePointerEntry(pointer, messageId) {
  const entry = { pointer };
  if (messageId) entry.messageId = messageId;
  return entry;
}


export { isImagePointer, extractImagePointers, extractMessageImagePointers, imagePointerEntry };
