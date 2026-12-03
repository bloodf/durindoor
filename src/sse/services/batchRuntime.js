/**
 * App binding of the local batch runtime contract
 * (`open-sse/handlers/localBatchRuntime.js`) to the real persistence, request
 * identity and route handler modules.
 *
 * Callers import this module and pass it on; nothing registers it globally and
 * nothing in `open-sse` imports it.
 *
 * Each member is a wrapper, so the target is looked up when it is called rather
 * than captured when this module loads. The route handlers are imported on the
 * first row that needs them.
 *
 * @module src/sse/services/batchRuntime
 */
import * as localDb from "@/lib/localDb.js";
import * as batchKeyIdentity from "./batchKeyIdentity.js";

/** @type {Readonly<import("open-sse/handlers/localBatchRuntime.js").LocalBatchRuntime>} */
export const batchRuntime = Object.freeze({
  getApiKeyById: (...args) => localDb.getApiKeyById(...args),
  getAdmittedRequestKeyId: (...args) => batchKeyIdentity.getAdmittedRequestKeyId(...args),
  bindBatchRequestKey: (...args) => batchKeyIdentity.bindBatchRequestKey(...args),
  handleChat: async (...args) => {
    const { handleChat } = await import("@/sse/handlers/chat.js");
    return handleChat(...args);
  },
  handleEmbeddings: async (...args) => {
    const { handleEmbeddings } = await import("@/sse/handlers/embeddings.js");
    return handleEmbeddings(...args);
  },
});
