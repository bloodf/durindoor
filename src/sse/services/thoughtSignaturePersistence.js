/**
 * App persistence port for the shared Gemini thought-signature store
 * (`open-sse/services/thoughtSignatureStore.js`), which never imports the app
 * database itself (#2314).
 *
 * The port wraps namespace imports, so each driver call resolves when it runs:
 * nothing opens the database here or at installation.
 * `handleAppChatCore` installs it before chat-core runs.
 *
 * @module src/sse/services/thoughtSignaturePersistence
 */
import * as driver from "@/lib/db/driver.js";
import * as jsonCol from "@/lib/db/helpers/jsonCol.js";
import { makeKv } from "@/lib/db/helpers/kvStore.js";
import {
  installThoughtSignaturePersistence,
  THOUGHT_SIGNATURE_KV_SCOPE,
} from "open-sse/services/thoughtSignatureStore.js";

const signatureKv = makeKv(THOUGHT_SIGNATURE_KV_SCOPE);

/** @type {Readonly<import("open-sse/services/thoughtSignatureStore.js").ThoughtSignaturePersistence>} */
export const thoughtSignaturePersistence = Object.freeze({
  getAdapter: (...args) => driver.getAdapter(...args),
  getAdapterSync: (...args) => driver.getAdapterSync(...args),
  parseJson: (...args) => jsonCol.parseJson(...args),
  stringifyJson: (...args) => jsonCol.stringifyJson(...args),
  kv: Object.freeze({
    get: (key) => signatureKv.get(key),
    remove: (key) => signatureKv.remove(key),
  }),
});

/**
 * Install {@link thoughtSignaturePersistence} into the shared store. Idempotent.
 *
 * @returns {boolean} true when this call installed it.
 */
export function installAppThoughtSignaturePersistence() {
  return installThoughtSignaturePersistence(thoughtSignaturePersistence);
}
