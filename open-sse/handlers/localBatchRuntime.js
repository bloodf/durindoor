/**
 * Runtime contract of the local batch executor: the key lookup, request
 * identity and route handler functions the host application supplies to it.
 *
 * This module is pure. It declares the members and checks that a runtime has
 * them. It holds no implementation, default or registry: the caller passes the
 * runtime explicitly. The app binding lives in
 * `src/sse/services/batchRuntime.js`.
 *
 * @module open-sse/handlers/localBatchRuntime
 */
import { isFunction } from "../../src/shared/utils/typeChecks.js";

/**
 * @typedef {object} LocalBatchRuntime
 *
 * @property {(id: string) => Promise<?{ key: string, isActive: boolean,
 *   expiresAt?: ?string }>} getApiKeyById
 *   Resolves the stored API key record, or a falsy value when the id does not
 *   exist. Read again for every row.
 *
 * @property {(request: Request) => ?string} getAdmittedRequestKeyId
 *   Returns the id of the stored key that admitted the request, or `null`.
 *
 * @property {(request: Request, keyId: string) => void} bindBatchRequestKey
 *   Attaches a stored key identity to an internal row request.
 *
 * @property {(request: Request) => Promise<Response>} handleChat
 *   Handles a chat-completions or messages row.
 *
 * @property {(request: Request) => Promise<Response>} handleEmbeddings
 *   Handles an embeddings row.
 */

/** Names of every function a {@link LocalBatchRuntime} must provide. */
export const LOCAL_BATCH_RUNTIME_MEMBERS = Object.freeze([
  "getApiKeyById",
  "getAdmittedRequestKeyId",
  "bindBatchRequestKey",
  "handleChat",
  "handleEmbeddings",
]);

/**
 * Check that a runtime provides the required functions.
 *
 * @param {LocalBatchRuntime} runtime - Candidate runtime.
 * @returns {LocalBatchRuntime} The same `runtime` object.
 * @throws {TypeError} Lists every required name that is not a function.
 */
export function assertLocalBatchRuntime(runtime) {
  const missing = LOCAL_BATCH_RUNTIME_MEMBERS.filter((name) => !isFunction(runtime?.[name]));
  if (missing.length > 0) {
    throw new TypeError(`local batch runtime is missing: ${missing.join(", ")}`);
  }
  return runtime;
}
