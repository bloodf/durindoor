import { OPENAI_BLOCK } from "../schema/index.js";
import { isString } from "../../utils/typeChecks.js";
import { encodeDataUri } from "./image.js";

/** Convert supported top-level Claude documents without fetching remote URLs. */
export function claudeDocumentToOpenAIPart(block) {
  const source = block.source;
  let part;
  if (source?.type === "text" && isString(source.data) && source.data) {
    part = { type: OPENAI_BLOCK.TEXT, text: block.title ? `[${block.title}]\n${source.data}` : source.data };
  } else if (source?.type === "url" && isString(source.url) && /^https?:\/\//i.test(source.url)) {
    part = { type: OPENAI_BLOCK.TEXT, text: `[Document${block.title ? `: ${block.title}` : ""}] ${source.url}` };
  } else if (source?.type === "base64" && isString(source.data) && /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(source.data) && source.data.length > 0 && (source.media_type === undefined || source.media_type === "application/pdf")) {
    const file = { file_data: encodeDataUri("application/pdf", source.data) };
    if (isString(block.title) && block.title) file.filename = block.title;
    part = { type: OPENAI_BLOCK.FILE, file };
  }
  return part;
}
