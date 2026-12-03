/** Content/media conversion preserves part order, URI fidelity and legacy inline-data aliases. */
import { isString } from "../../../../src/shared/utils/typeChecks.js";
import { parseDataUri } from "../../concerns/image.js";
import { DEFAULT_IMAGE_MIME, OPENAI_BLOCK } from "../../schema/index.js";
function remoteImageMimeType(url) {
  let pathname;
  try { pathname = new URL(url).pathname.toLowerCase(); }
  catch { return DEFAULT_IMAGE_MIME; }
  if (pathname.endsWith(".jpg") || pathname.endsWith(".jpeg")) return "image/jpeg";
  if (pathname.endsWith(".webp")) return "image/webp";
  if (pathname.endsWith(".gif")) return "image/gif";
  if (pathname.endsWith(".bmp")) return "image/bmp";
  return DEFAULT_IMAGE_MIME;
}

/**
 * Convert OpenAI-style content into Gemini/Antigravity parts.
 *
 * For `type: "file"` blocks, the following data aliases are accepted in order:
 *   - top-level: `item.data`, `item.file_data`, `item.fileData`
 *   - inside `item.file`: `file.data`, `file.file_data`, `file.fileData`
 *   - inside `item.document`: `document.data`, `document.file_data`, `document.fileData`
 *
 * MIME type resolution precedence:
 *   1. explicit `mime_type` / `mimeType` / `media_type` on the block, `file`, or `document` object
 *   2. MIME extracted from a `data:` URI prefix
 *   3. fallback `application/pdf`
 *
 * HTTP(S) URIs are intentionally skipped (Gemini inlineData requires inline bytes).
 */
export function convertOpenAIContentToParts(content) {
  const parts = [];

  if (isString(content)) {
    if (content.trim() !== "") parts.push({ text: content });
  } else if (Array.isArray(content)) {
    for (const item of content) {
      if (item.type === OPENAI_BLOCK.TEXT && isString(item.text) && item.text.trim() !== "") {
        parts.push({ text: item.text });
      } else if (item.type === OPENAI_BLOCK.IMAGE_URL && item.image_url?.url?.startsWith("data:")) {
        const url = item.image_url.url;
        const commaIndex = url.indexOf(",");
        if (commaIndex !== -1) {
          const mimePart = url.substring(5, commaIndex); // skip "data:"
          const data = url.substring(commaIndex + 1);
          const mimeType = mimePart.split(";")[0];

          parts.push({
            inlineData: { mimeType: mimeType, data: data }
          });
        }
      } else if (item.type === OPENAI_BLOCK.IMAGE_URL && item.image_url?.url && (item.image_url.url.startsWith("http://") || item.image_url.url.startsWith("https://"))) {
        parts.push({
          fileData: { fileUri: item.image_url.url, mimeType: remoteImageMimeType(item.image_url.url) }
        });
      } else if (item.type === OPENAI_BLOCK.IMAGE && item.image) {
        const parsed = parseDataUri(item.image);
        if (parsed) {
          parts.push({
            inlineData: { mimeType: parsed.mimeType, data: parsed.base64 }
          });
        }
      } else if (item.type === OPENAI_BLOCK.INPUT_AUDIO && item.input_audio?.data) {
        const format = item.input_audio.format || "wav";
        const mimeType = format === "mp3" ? "audio/mpeg" : `audio/${format}`;
        parts.push({
          inlineData: { mimeType: mimeType, data: item.input_audio.data }
        });
      } else if (item.type === OPENAI_BLOCK.AUDIO_URL && item.audio_url?.url?.startsWith("data:")) {
        const url = item.audio_url.url;
        const commaIndex = url.indexOf(",");
        if (commaIndex !== -1) {
          const mimePart = url.substring(5, commaIndex);
          const data = url.substring(commaIndex + 1);
          const mimeType = mimePart.split(";")[0];
          parts.push({
            inlineData: { mimeType: mimeType, data: data }
          });
        }
      } else if (item.type === OPENAI_BLOCK.FILE) {
        const rawDataStr =
        item.data ||
        item.file_data ||
        item.fileData ||
        item.file?.data ||
        item.file?.file_data ||
        item.file?.fileData ||
        item.document?.data ||
        item.document?.file_data ||
        item.document?.fileData;

        const explicitMimeType =
        item.mime_type ||
        item.mimeType ||
        item.media_type ||
        item.file?.mime_type ||
        item.file?.mimeType ||
        item.file?.media_type ||
        item.document?.mime_type ||
        item.document?.mimeType ||
        item.document?.media_type;

        if (isString(rawDataStr) && !rawDataStr.startsWith("http")) {
          let mimeType = explicitMimeType;
          let data = rawDataStr;

          if (rawDataStr.startsWith("data:")) {
            const commaIndex = rawDataStr.indexOf(",");
            if (commaIndex !== -1) {
              mimeType = mimeType || rawDataStr.substring(5, commaIndex).split(";")[0];
              data = rawDataStr.substring(commaIndex + 1);
            }
          }

          parts.push({
            inlineData: {
              mimeType: String(mimeType || "application/pdf"),
              data
            }
          });
        }
      }
    }
  }

  return parts;
}

// Extract text content from OpenAI content
export function extractTextContent(content, separator = "") {
  if (isString(content)) return content;
  if (Array.isArray(content)) {
    return content.filter((c) => c.type === OPENAI_BLOCK.TEXT).map((c) => c.text).join(separator);
  }
  return "";
}

