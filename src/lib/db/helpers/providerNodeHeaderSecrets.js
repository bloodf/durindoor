// Node-only storage for the ordered header contract derived from 9router #5731,
// 96ad0cad403aabcf79e23e3721265f04ea36cb56 (MIT). Dispatch remains unwired.
import { encryptField, decryptField, isEncryptedBlob } from "../../crypto/columnCrypto.js";
import { normalizeCustomHeaders } from "open-sse/utils/customHeaders.js";
import { isString } from "../../../shared/utils/typeChecks.js";

const aad = (nodeId, name) => `node:${nodeId}:customHeaders:${name.toLowerCase()}`;
const invalid = () => new Error("Invalid encrypted node headers");

/** Encrypt every value, including empty deletion values, with version 2 AAD. */
export function encryptNodeHeaderValues(list, nodeId) {
  const checked = normalizeCustomHeaders(list);
  if (checked.error || !Array.isArray(list) || !nodeId) throw invalid();
  return checked.headers.map(({ name, value }) => ({ name, value: encryptField(value, aad(nodeId, name), 2) }));
}

/** Stored plaintext, malformed blobs and authentication failures refuse reads. */
export function decryptNodeHeaderValues(list, nodeId) {
  if (!Array.isArray(list) || !nodeId) throw invalid();
  try {
    const headers = list.map((entry) => {
      if (!entry || !isString(entry.name) || !isEncryptedBlob(entry.value) || entry.value.v !== 2) throw invalid();
      const blob = entry.value;
      // Buffer's base64 decoder is permissive; stored envelopes must be canonical.
      if (Buffer.from(blob.iv, "base64").length !== 12 || Buffer.from(blob.iv, "base64").toString("base64") !== blob.iv ||
          Buffer.from(blob.ct, "base64").length < 16 || Buffer.from(blob.ct, "base64").toString("base64") !== blob.ct) throw invalid();
      return { name: entry.name, value: decryptField(blob, aad(nodeId, entry.name)) };
    });
    const checked = normalizeCustomHeaders(headers);
    if (checked.error || JSON.stringify(checked.headers) !== JSON.stringify(headers)) throw invalid();
    return headers;
  } catch {
    throw invalid();
  }
}

/** Default portable exports omit the whole field without exposing ciphertext. */
export function scrubNodeHeaderValues(node) {
  const out = { ...node };
  delete out.customHeaders;
  return out;
}
