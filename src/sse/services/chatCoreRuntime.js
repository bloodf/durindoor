/**
 * App binding of the chat-core runtime contract
 * (`open-sse/handlers/chatCore/runtime.js`) to the real persistence, settings
 * and logger modules.
 *
 * Callers import this module and pass it on; nothing registers it globally and
 * nothing in `open-sse` imports it. The one exception is the thought-signature
 * persistence port, which `handleAppChatCore` installs into the shared store.
 *
 * Each member is a wrapper over a namespace import, so the target is looked up
 * when it is called rather than captured when this module loads.
 *
 * @module src/sse/services/chatCoreRuntime
 */
import { handleChatCore } from "open-sse/handlers/chatCore.js";
import * as proxyTimelineRepo from "@/lib/db/repos/proxyTimelineRepo.js";
import * as localDb from "@/lib/localDb.js";
import * as requestTimeout from "@/lib/providers/requestTimeout";
import * as usageDb from "@/lib/usageDb.js";
import * as compressionConfig from "@/shared/utils/compressionConfig.js";
import * as providerPrefix from "@/shared/utils/providerPrefix.js";
import * as logger from "../utils/logger.js";
import { installAppThoughtSignaturePersistence } from "./thoughtSignaturePersistence.js";

/** @type {Readonly<import("open-sse/handlers/chatCore/runtime.js").ChatCoreRuntime>} */
export const chatCoreRuntime = Object.freeze({
  startTimelineTrace: (...args) => proxyTimelineRepo.startTrace(...args),
  recordTimelineEvent: (...args) => proxyTimelineRepo.record(...args),
  finishTimelineTrace: (...args) => proxyTimelineRepo.finishTrace(...args),
  trackPendingRequest: (...args) => usageDb.trackPendingRequest(...args),
  finishActiveSession: (...args) => usageDb.finishActiveSession(...args),
  appendRequestLog: (...args) => usageDb.appendRequestLog(...args),
  saveRequestDetail: (...args) => usageDb.saveRequestDetail(...args),
  saveRequestUsage: (...args) => usageDb.saveRequestUsage(...args),
  updateProviderConnection: (...args) => localDb.updateProviderConnection(...args),
  getSettings: (...args) => localDb.getSettings(...args),
  resolveConnectionTimeoutMs: (...args) => requestTimeout.resolveConnectionTimeoutMs(...args),
  formatRequestLine: (...args) => logger.formatRequestLine(...args),
  // The two app policy ports (#2255). The core reaches the settings schema and
  // the provider-registry prefix policy only through these wrappers, so the
  // real policy and its defaults stay authoritative here in the app.
  resolveCompressionConfig: (...args) => compressionConfig.resolveCompressionConfig(...args),
  resolveProviderPrefix: (...args) => providerPrefix.resolveProviderPrefix(...args),
});

/**
 * `handleChatCore` bound to the app runtime. It first installs the app
 * thought-signature persistence (a synchronous no-op after the first call), so
 * every translation and executor replay in the request sees SQLite.
 *
 * @param {object} options - `handleChatCore` options. Any `runtime` in them is
 *   replaced by {@link chatCoreRuntime}.
 * @returns {ReturnType<typeof handleChatCore>}
 */
export function handleAppChatCore(options) {
  installAppThoughtSignaturePersistence();
  return handleChatCore({ ...options, runtime: chatCoreRuntime });
}
