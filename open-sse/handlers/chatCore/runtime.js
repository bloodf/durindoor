/**
 * Runtime contract of the chat core: the persistence, settings and log-format
 * functions the host application supplies to it.
 *
 * This module is pure. It declares the members and checks that a runtime has
 * them. It holds no implementation, default or registry: the caller passes the
 * runtime explicitly. The app binding lives in
 * `src/sse/services/chatCoreRuntime.js`.
 *
 * @module open-sse/handlers/chatCore/runtime
 */
import { isFunction } from "../../utils/typeChecks.js";

/**
 * @typedef {object} ChatCoreRuntime
 *
 * @property {(model: string, provider: string, connectionId: string, started: boolean,
 *   error?: boolean,
 *   session?: ?{ requestId?: string, clientId?: string, sessionId?: string },
 *   keyName?: string) => (string|boolean)} trackPendingRequest
 *   Counts one in-flight request. With `started` true it returns the request id
 *   (`session.requestId` or a new one). With `started` false it finishes the
 *   matching request and returns whether one was found.
 *
 * @property {(session: { requestId?: string, promptTokens?: number,
 *   completionTokens?: number, status?: string }) => void} finishActiveSession
 *   Closes one live dashboard session by request id without changing the pending
 *   counters. `status` defaults to `"done"`; an unknown id is ignored.
 *
 * @property {(entry?: { model?: string, provider?: string, connectionId?: string,
 *   tokens?: ?object, status?: string }) => Promise<void>} appendRequestLog
 *   Records a request-log status line. Callers treat it as fire-and-forget. The
 *   SQLite implementation is a no-op because the log is derived from usage history.
 *
 * @property {(detail: object) => Promise<void>} saveRequestDetail
 *   Buffers one request-detail row. Does nothing when observability is disabled.
 *
 * @property {(entry: object) => Promise<boolean>} saveRequestUsage
 *   Commits one usage event (provider, model, tokens, cost, attribution).
 *   Resolves `false` on a failed write unless `entry.strict` is set, in which
 *   case it rejects.
 *
 * @property {(id: string, data: object, options?: object) => Promise<?object>} updateProviderConnection
 *   Atomically patches a provider connection. Resolves the stored connection, or
 *   `null` when the id does not exist. `options` carries commit guards such as
 *   `shouldCommitConnection`; with `returnCommitResult` it resolves
 *   `{ applied, connection }`.
 *
 * @property {(fields: object) => ?string} startTimelineTrace
 *   Starts a persisted proxy-timeline trace.
 * @property {(traceId: string, event: object) => void} recordTimelineEvent
 *   Records one proxy-timeline event.
 * @property {(traceId: string, fields: object) => void} finishTimelineTrace
 *   Finishes a persisted proxy-timeline trace.
 *
 * @property {() => Promise<object>} getSettings
 *   Resolves the stored settings merged with defaults.
 *
 * @property {(providerSpecificData: unknown) => (number|undefined)} resolveConnectionTimeoutMs
 *   Returns the connection's timeout override in milliseconds, or `undefined`
 *   when it is absent or out of range.
 *
 * @property {(request: { clientModel: string, routedModel: string, format: string,
 *   stream: boolean, messages: number, tools?: number, thinking?: ?string,
 *   account: string }) => string} formatRequestLine
 *   Formats the one-line request summary for the console log.
 *
 * @property {(settings: object) => object} resolveCompressionConfig
 *   Resolves the host's stored compression settings into the one runtime config
 *   view the core destructures (RTK, headroom, caveman, pxpipe and the
 *   compression stack). The host owns the settings schema and every default:
 *   this member is the only way the core reads them, so the core imports no
 *   settings module itself.
 *
 * @property {(input: { providerId?: string, providerSpecificData?: object,
 *   node?: object }) => string} resolveProviderPrefix
 *   Resolves the prefix a provider is labelled with in a published model id.
 *   A custom provider node is labelled with the prefix the operator configured;
 *   a built-in provider keeps its own id. Display only — it never selects an
 *   upstream credential and never builds an upstream URL. The host owns the
 *   provider-registry policy: the core imports no prefix module itself.
 *
 * @property {Readonly<object>} [refreshRuntime]
 *   OPTIONAL, not a required function: the host's immutable credential-refresh
 *   callback object (`claimCodexRefreshAttempt`, `refreshXaiAccessToken`, ...).
 *   The provider dispatch passes it as `{ runtime: refreshRuntime }` to an
 *   executor's own `refreshCredentials` fallback only — never to a caller's
 *   custom refresh callback. When absent, the core refresh callbacks are
 *   unreachable and refresh fails closed. It is not listed in
 *   {@link CHAT_CORE_RUNTIME_MEMBERS}.
 */

/** Names of every function a {@link ChatCoreRuntime} must provide. */
export const CHAT_CORE_RUNTIME_MEMBERS = Object.freeze([
  "trackPendingRequest",
  "finishActiveSession",
  "appendRequestLog",
  "saveRequestDetail",
  "saveRequestUsage",
  "updateProviderConnection",
  "getSettings",
  "resolveConnectionTimeoutMs",
  "formatRequestLine",
  "startTimelineTrace",
  "recordTimelineEvent",
  "finishTimelineTrace",
  "resolveCompressionConfig",
  "resolveProviderPrefix",
]);

/**
 * Check that a runtime provides the required functions.
 *
 * @param {ChatCoreRuntime} runtime - Candidate runtime.
 * @param {readonly string[]} [members] - Names to require; a caller that uses
 *   only part of the contract may pass that subset.
 * @returns {ChatCoreRuntime} The same `runtime` object.
 * @throws {TypeError} Lists every required name that is not a function.
 */
export function assertChatCoreRuntime(runtime, members = CHAT_CORE_RUNTIME_MEMBERS) {
  const missing = members.filter((name) => !isFunction(runtime?.[name]));
  if (missing.length > 0) {
    throw new TypeError(`chatCore runtime is missing: ${missing.join(", ")}`);
  }
  return runtime;
}
