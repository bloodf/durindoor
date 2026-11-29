import crypto from "crypto";

import { BaseExecutor } from "./base.js";
import { PROVIDERS } from "../config/providers.js";
import { MEMORY_CONFIG } from "../config/runtimeConfig.js";
import { injectReasoningContent } from "../utils/reasoningContentInjector.js";
import { stripUnsupportedParams } from "../translator/concerns/paramSupport.js";
import { isString } from "../../src/shared/utils/typeChecks.js";
import { normalizeResponsesTools, sanitizeResponsesItems } from "./opencode-go.js";
import { ANTHROPIC_API_VERSION } from "../providers/shared.js";
import { applyFingerprintTools } from "../utils/opencodeFingerprint.js";
import { readBoundedResponseText } from "../utils/error.js";
import { getOpencodeTlsFetch } from "../services/opencodeTlsClient.js";
import { aliasLongResponsesToolNames } from "../utils/responsesToolNames.js";
import { extractClientSessionId } from "../utils/sessionManager.js";
import { composeToolNameMaps } from "../translator/concerns/toolCall.js";

/**
 * OpenCode free-tier executor (upstream #4041-adjacent cluster: 93837af0 +
 * 6091ff59 + 0c6ab4f9 + 2b65c49, PR #4155, then the OpenCode v2 move in
 * 5bdcd5e7 + ef4679df + 483c10f5).
 *
 * Since 2026-10-14 the free tier lives under /inference; /zen/v1 answers every
 * free request with 403 FreeTierError. The v2 gate requires:
 *
 * 1. `x-opencode-session` (mirrored as `x-opencode-session-id`,
 *    `x-session-affinity`, `x-session-id`) in the canonical
 *    `ses_<12 hex><14 base62>` shape, whose hex prefix is the CLI's inverted
 *    `timeMs * 0x1000 + counter` with a small counter (`descendingTimeHex`).
 *    A fresh `req_` identifier uses `x-request-id` per outbound attempt;
 *    the shipped v2 contract still excludes `x-opencode-request`.
 * 2. A v2 `User-Agent`: `opencode/<channel>/<major>.<minor>.<patch>/<client>`
 *    with major >= 2.
 * 3. OpenCode's own `read` and `shell` tool definitions, verbatim, plus the
 *    CLI's `<env>` system-prompt block (see utils/opencodeFingerprint.js), on
 *    every request.
 * 4. The CLI's TLS ClientHello cipher list (upstream ce060c79), sent through
 *    services/opencodeTlsClient.js when the optional wreq-js is installed.
 *
 * Session identity is resolved once per request in `prepareRequestCredentials`
 * (called from `execute`) onto a request-local credentials copy: no session
 * state lives on this singleton executor. Every session hint is memoized under
 * the selected connection/account, server-established apiKeyId (when available),
 * client tool and agent. Workspace/project hints only select a project within
 * that namespace. Canonical-looking native IDs never bypass this boundary.
 *
 * The source is what separates callers, not the id itself: the id must decode
 * to a recent inverted timestamp for Zen's free tier to accept it, so it
 * cannot be a pure function of the source (upstream 0c6ab4f9's guarantee is
 * kept by the memo instead of by a hash — upstream decolua/9router#4791).
 *
 * Anonymous (no-auth) callers all share the literal connectionId "noauth", so
 * the session source alone can be identical across unrelated callers on a
 * first turn — see `anonymousCallerIp`. The public peer IP, when available, is
 * folded into the source so different anonymous callers land on different
 * sessions; this is a mitigation, not a full fix.
 *
 * Union Alpha (upstream 2b65c49) is a routing concern: `MESSAGES_MODELS` pins
 * it to /inference/anthropic/v1/messages (Claude wire format) in `buildUrl`, and
 * `buildHeaders` only adds `anthropic-version` on that route.
 */
// OpenCode v2 UA shape (upstream 5bdcd5e7): opencode/<channel>/<version>/<client>.
// Upstream rejects the v1 "opencode/1.18.x" form with 403 FreeTierError since
// 2026-10-14.
export const OPENCODE_UA = "opencode/latest/2.4.1/cli";
const OPENCODE_CLIENT = "cli";
// Models served by /inference/v1/messages (Claude wire format); every other model
// stays on /chat/completions (or /responses, gated separately by /muse/).
const MESSAGES_MODELS = new Set(["union-alpha"]);

export const OPENCODE_SESSION_RE = /^ses_[0-9a-f]{12}[0-9A-Za-z]{14}$/;
const BASE62_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const SESSION_HEADER = "x-opencode-session";
const SESSION_FIELD = "_opencodeSession";
// Only preparation that saw the body can replace its explicit cache hint.
// Standalone transforms retain their existing caller-key contract.
const PREPARED_BODY = Symbol("opencodePreparedBody");
const IDENTITY_HEADERS = new Set(["x-opencode-client", "x-opencode-project", "x-opencode-request",
  "x-opencode-session", "x-opencode-session-id", "x-session-affinity", "x-session-id", "x-request-id"]);

// Session prefix = 12 hex of ~(timeMs * 0x1000 + counter), low 48 bits, like the
// CLI. Upstream decodes it and rejects a non-small counter with 403
// FreeTierError (live probes upstream: counter 0-16 pass, >=100 fail).
const SESSION_PREFIX_MASK = (1n << 48n) - 1n;

function descendingTimeHex(time, counter) {
  return (~(BigInt(time) * 0x1000n + BigInt(counter)) & SESSION_PREFIX_MASK).
  toString(16).
  padStart(12, "0");
}

// v2 CLI UA only: the whole header must be the v2 shape with major >= 2.
function hasValidOpencodeVersion(ua) {
  const m = String(ua || "").match(/^opencode\/[a-z0-9-]+\/(\d+)\.\d+\.\d+\/[a-z0-9-]+$/i);
  return !!m && parseInt(m[1], 10) >= 2;
}

function normalizeSession(value) {
  if (!isString(value)) return null;
  const trimmed = value.trim();
  return trimmed && trimmed.length <= 256 && !/[\u0000-\u001f\u007f]/.test(value) ? trimmed : null;
}

function readHeader(rawHeaders, name) {
  if (!rawHeaders) return null;
  for (const [key, value] of rawHeaders instanceof Headers ? rawHeaders : Object.entries(rawHeaders)) {
    if (key.toLowerCase() === name) return value;
  }
  return null;
}

// A native-shaped session is a high-priority hint, always namespaced below.
function nativeSession(rawHeaders) {
  const normalized = normalizeSession(readHeader(rawHeaders, SESSION_HEADER));
  return normalized && OPENCODE_SESSION_RE.test(normalized) ? normalized : null;
}

// Deterministic translation from an arbitrary source string into the
// canonical `ses_<12 hex><14 base62>` shape OpenCode Zen's free tier
// validates.
//
// The 12-hex prefix must decode to a RECENT inverted timestamp: Zen rejects a
// session whose decoded time is in the future or older than the free-tier
// window (upstream live probes: a current-time session passed 10/10, a
// digest-derived one 1/10 — a digest is uniform over 2^36 ms). So the id is
// minted from the current time, not from a hash, and memoized per downstream
// session so one conversation keeps one stable, valid session.
//
// Namespacing by clientTool isolates different downstream agents that happen
// to reuse the same raw conversation id.
const MAX_TRANSLATED_SESSIONS = 1000;
const translatedSessions = new Map();
const translatedSessionCleanup = setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of translatedSessions) {
    if (now - entry.lastUsed > MEMORY_CONFIG.sessionTtlMs) translatedSessions.delete(key);
  }
}, MEMORY_CONFIG.sessionCleanupIntervalMs);
if (translatedSessionCleanup.unref) translatedSessionCleanup.unref();

function canonicalSessionId(source, clientTool) {
  const key = JSON.stringify([normalizeSession(clientTool) || "generic", source]);
  const existing = translatedSessions.get(key);
  if (existing) {
    existing.lastUsed = Date.now();
    return existing.sessionId;
  }
  const sessionId = generateSessionId();
  if (translatedSessions.size >= MAX_TRANSLATED_SESSIONS) {
    translatedSessions.delete(translatedSessions.keys().next().value);
  }
  translatedSessions.set(key, { sessionId, lastUsed: Date.now() });
  return sessionId;
}

// Fallback generator for contexts with no resolvable session seed at all
// (e.g. buildHeaders invoked standalone, outside execute()).
function generateSessionId() {
  const bytes = crypto.randomBytes(14);
  let randomPart = "";
  for (let i = 0; i < 14; i++) randomPart += BASE62_CHARS[bytes[i] % 62];
  return `ses_${descendingTimeHex(Date.now(), 1)}${randomPart}`;
}

// All client identifiers are hints. Only the selected connection and the caller's
// server-established apiKeyId form the authenticated namespace; never raw keys.
const SESSION_HINT_HEADERS = ["x-session-id", "session-id", "session_id", "x-amp-thread-id",
  "x-claude-code-session-id", "x-conversation-id"];
function identityNamespace(credentials, apiKeyId, connectionId, headers, fallback) {
  const account = normalizeSession(connectionId) || normalizeSession(credentials.connectionId) ||
    normalizeSession(credentials.id) || fallback;
  const anonymous = credentials.id === "noauth" || account === "noauth";
  return [account, normalizeSession(apiKeyId), anonymous ? anonymousCallerIp(headers) : null];
}

function isEnabled(name) {
  return /^(1|true|yes|on)$/i.test(process.env[name]?.trim() ?? "");
}

// PR #3321: OpenCode Zen's free-tier IP rate limiter buckets anonymous
// clients by x-real-ip; without it every free-tier user shares one bucket
// and hits FreeUsageLimitError/429. Forward the real client IP so each user
// gets their own bucket. Never forward loopback/private IPs (would put every
// local DurinDoor user into one shared bucket) — custom-server.js stamps
// x-9r-real-ip from the unspoofable TCP peer, which is 127.0.0.1 for local
// clients.
function isPrivateIp(ip) {
  if (!ip) return true;
  if (ip === "127.0.0.1" || ip === "::1" || ip.startsWith("::ffff:127.")) return true;
  if (ip.startsWith("10.") || ip.startsWith("192.168.")) return true;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(ip)) return true;
  if (ip.startsWith("fc00:") || ip.startsWith("fe80:")) return true;
  return false;
}

// Every no-auth caller shares the literal connectionId "noauth" (there is no
// per-account row for the public fallback — src/sse/services/auth.js
// buildNoAuthCredential/buildOptionalNoAuthCredential). The connection namespace and
// chatCore's own resolveSessionId(connectionId) fallback both derive from that
// same shared literal on a first turn with no client session hint, so two
// unrelated anonymous callers can land on the identical canonical session.
// The unspoofable TCP-peer IP (same signal PR #3321 already trusts for
// free-tier bucketing, above) is the only other caller-distinguishing signal
// available at this point, so anonymous identity folds it in as an extra hash
// dimension. This narrows the collision from "every anonymous caller on this
// instance" to "every anonymous caller sharing one public IP" — still a real
// collision behind NAT/VPN/CGNAT, and still open when the peer IP itself is
// private (no reverse proxy, e.g. plain local dev) or unavailable; there is
// no stronger identity signal available at the executor layer to close that
// gap (see PR report for the full trace and the discarded alternatives).
function anonymousCallerIp(rawHeaders) {
  const raw = (readHeader(rawHeaders, "x-9r-real-ip") || readHeader(rawHeaders, "x-real-ip") || "").trim();
  return raw && !isPrivateIp(raw) ? raw : null;
}

// Rename map (sent alias -> caller name) for chatCore's response-side restore.
// Non-enumerable, so it never reaches the provider JSON (same contract as
// antigravity.js); attached last because injectReasoningContent may copy body.
function withToolNameMap(body, toolNameMap, source = body) {
  if (body && toolNameMap?.size) {
    for (const target of new Set([body, source])) {
      if (target) Object.defineProperty(target, "_toolNameMap", { value: toolNameMap, configurable: true });
    }
  }
  return body;
}

// A retry re-runs transformRequest on the already-rewritten body, where no
// collisions remain and the fresh map is empty; reuse the first pass's map.
function ensureToolNameMap(source, fresh) {
  return fresh?.size ? fresh : source?._toolNameMap ?? fresh;
}

// Strip the thinking suffix "model(level)" so quirk checks hit the base id.
function baseModelId(model) {
  return String(model || "").replace(/\([^()]+\)\s*$/, "").trim();
}

export class OpenCodeExecutor extends BaseExecutor {
  constructor() {
    super("opencode", PROVIDERS.opencode);
    this._privateSessionKey = crypto.randomUUID();
  }

  /**
   * Resolve the free-tier session onto a request-local credentials copy
   * (never mutates the shared `credentials` object or `this`). A validated native
   * `x-opencode-session` hint has first priority, followed by bounded body and
   * header hints, forwarded session and context fallback. Every hint is
   * namespaced and memoized (see class doc). Anonymous callers fold in
   * their public peer IP (see `anonymousCallerIp`).
   */
  prepareRequestCredentials({ credentials, body, apiKeyId, connectionId, providerSessionId, clientTool, requestContext } = {}) {
    const sourceCredentials = credentials || {};
    const headers = sourceCredentials.rawHeaders || requestContext?.clientHeaders;
    const namespace = identityNamespace(sourceCredentials, apiKeyId, connectionId, headers, this._privateSessionKey);
    const hint = nativeSession(headers) || normalizeSession(body?.prompt_cache_key) ||
      normalizeSession(body?.session_id) || normalizeSession(body?.conversation_id) ||
      SESSION_HINT_HEADERS.map((name) => normalizeSession(readHeader(headers, name))).find(Boolean) ||
      normalizeSession(providerSessionId) || normalizeSession(extractClientSessionId({}, body, "opencode")) ||
      normalizeSession(requestContext?.sessionId) || "default";
    // Separate agent/subagent identities even when a higher-priority hint wins.
    const agent = [body?.metadata?.agent_id, body?.metadata?.subagent_id,
      readHeader(headers, "x-claude-code-agent-id"), readHeader(headers, "x-agent-id"),
      body?.request?.metadata?.agent_id, body?.request?.metadata?.subagent_id]
      .map(normalizeSession).find((value) => value && value !== "main") || null;
    const workspace = normalizeSession(readHeader(headers, "x-opencode-project")) ||
      normalizeSession(readHeader(headers, "x-workspace-id")) || normalizeSession(sourceCredentials.workspaceId);
    return {
      ...sourceCredentials,
      [SESSION_FIELD]: canonicalSessionId(JSON.stringify([namespace, hint, agent]), clientTool),
      [PREPARED_BODY]: body != null,
      _opencodeProject: crypto.createHash("sha1").update(JSON.stringify([namespace, workspace])).digest("hex"),
    };
  }

  // The free gate also keys on the TLS ClientHello (upstream ce060c79), so the
  // no-proxy path goes through the wreq-js transport. Without wreq-js the
  // request stays on native fetch (logged once in opencodeTlsClient.js).
  async execute(args) {
    const body = args.body ? structuredClone(args.body) : args.body;
    // Non-enumerable response restoration metadata must survive the local copy.
    if (body && args.body?._toolNameMap) {
      Object.defineProperty(body, "_toolNameMap", { value: new Map(args.body._toolNameMap), configurable: true });
    }
    // Filter only provider-local overrides; retain authentication, proxy options
    // and unrelated headers without mutating the caller's override object.
    let providerOverrides = args.providerOverrides;
    if (providerOverrides?.headers) {
      const entries = providerOverrides.headers instanceof Headers ? providerOverrides.headers :
        Object.entries(providerOverrides.headers);
      providerOverrides = { ...providerOverrides, headers: Object.fromEntries(
        [...entries].filter(([name]) => !IDENTITY_HEADERS.has(name.toLowerCase()))
      ) };
    }
    const request = { ...args, body, providerOverrides, credentials: this.prepareRequestCredentials(args) };
    const directFetch = await getOpencodeTlsFetch();
    if (directFetch) request.directFetch = directFetch;
    return super.execute(request);
  }

  async computeRetryDelay(response, attempt, defaultDelay, options) {
    if (response.status !== 429) return defaultDelay;
    // Retry only the explicit transient capacity response. A quota or access
    // rejection retains its original response and session.
    const body = await readBoundedResponseText(response.clone(), options);
    if (!/the inference service is overloaded/i.test(body) ||
      /FreeUsageLimitError|quota exceeded/i.test(body)) return false;
    return Math.min(800 * attempt, 4000);
  }

  transformRequest(model, body, stream, credentials, requestContext = null) {
    delete body.client_metadata;
    // Zen rejects non-streaming requests on free models with 403 FreeTierError;
    // always stream upstream and let chatCore's forceStream registry flag
    // aggregate the SSE back to JSON for non-streaming clients. The Codex
    // compact-responses contract stays unary — chatCore forces stream:false
    // for it unconditionally (ignores forceStream), so it can never be
    // satisfied here. Fail fast with a clear message instead of silently
    // deleting body.stream and letting Zen 403 with an opaque FreeTierError.
    if (requestContext?.compact === true) {
      throw new Error(
        "OpenCode free tier requires a streaming upstream dispatch and is incompatible with the compact-responses endpoint (stream is forced off there); use the regular /v1/responses or /v1/chat/completions endpoint for opencode models instead."
      );
    }
    if (body) body.stream = true;
    if (/muse/i.test(model) && body) {
      body.store = false;
      const longNames = aliasLongResponsesToolNames(body);
      normalizeResponsesTools(body);
      // Strips prior-turn `reasoning` items and their encrypted_content (port of
      // decolua/9router eafac37d) as part of its existing item-shape pass.
      sanitizeResponsesItems(body);
      const toolNameMap = ensureToolNameMap(body, composeToolNameMaps(longNames, applyFingerprintTools(body, "responses")));
      // Responses cache affinity must match the namespaced outbound session,
      // including when the incoming cache key supplied the session hint. A
      // standalone transform has no binding between its body and credentials;
      // retain its explicit key unless preparation actually saw that body.
      const hasUsableCacheKey = isString(body.prompt_cache_key) ? body.prompt_cache_key.trim() !== "" :
        body.prompt_cache_key !== undefined && body.prompt_cache_key !== null;
      if (credentials?.[SESSION_FIELD] && (credentials[PREPARED_BODY] || !hasUsableCacheKey)) {
        body.prompt_cache_key = credentials[SESSION_FIELD];
      }
      // OpenCode Free 400s muse-spark-1.3-contributor-free when tool_choice is
      // anything but "auto" (port of decolua/9router aa14ef72). The fingerprint
      // pass above only defaults a missing tool_choice; this demotes an explicit
      // non-auto one regardless of whether the caller also sent tools.
      if ("tool_choice" in body && body.tool_choice !== "auto" &&
      this.config.quirks?.forceAutoToolChoiceModels?.includes(baseModelId(model))) {
        body.tool_choice = "auto";
      }
      return withToolNameMap(stripUnsupportedParams(this.provider, model,
        injectReasoningContent({ provider: this.provider, model, body })), toolNameMap, body);
    }
    if (MESSAGES_MODELS.has(model)) {
      // Claude Messages bodies have no reasoning_content field; the registry's
      // reasoningInject placeholder is Chat Completions only.
      return withToolNameMap(body, body ? ensureToolNameMap(body, applyFingerprintTools(body, "claude")) : null);
    }
    const toolNameMap = body ? ensureToolNameMap(body, applyFingerprintTools(body, "chat")) : null;
    return withToolNameMap(injectReasoningContent({ provider: this.provider, model, body }), toolNameMap, body);
  }

  /**
   * OpenCode Muse rejects Chat Completions and is served only by Responses.
   * The free tier moved from /zen/v1 to /inference (OpenCode v2, upstream
   * 5bdcd5e7); /zen/v1 now answers every free request with 403 FreeTierError.
   */
  buildUrl(model) {
    const base = this.config.baseUrl;
    if (/muse/i.test(model)) return `${base}/inference/openai/v1/responses`;
    return MESSAGES_MODELS.has(model) ?
    `${base}/inference/anthropic/v1/messages` :
    `${base}/inference/openai/v1/chat/completions`;
  }

  buildHeaders(credentials, stream = true, requestContext = null, model = null) {
    const clientHeaders = new Headers(requestContext?.clientHeaders ?? credentials?.rawHeaders ?? {});
    const clientUa = clientHeaders.get("user-agent");
    const credentialToken = credentials?.apiKey || credentials?.accessToken || credentials?.authorization;
    const isNoAuthFallback = credentials?.id === "noauth" || credentials?.connectionId === "noauth";
    const hasPaidIdentity = !isNoAuthFallback && Boolean(credentialToken);
    const baseHeaders = {
      "Content-Type": "application/json",
      "x-opencode-client": clientHeaders.get("x-opencode-client") || "desktop",
      "Accept": stream ? "text/event-stream" : "*/*"
    };
    if (MESSAGES_MODELS.has(model)) baseHeaders["anthropic-version"] = ANTHROPIC_API_VERSION;
    if (hasPaidIdentity) {
      baseHeaders.Authorization = credentialToken.startsWith?.("Bearer ") ? credentialToken : `Bearer ${credentialToken}`;
    }

    if (hasPaidIdentity || isEnabled("OPENCODE_DISABLE_FREE_TIER_HEADERS")) {
      if (clientUa) baseHeaders["User-Agent"] = clientUa;
      if (!hasPaidIdentity) baseHeaders["x-opencode-client"] = "desktop";
      return baseHeaders;
    }

    const clientUaIsCli = /^opencode-cli\//i.test(clientUa?.trim() ?? "");
    // Unsupported under v2: the synthesized opencode-cli/1.0.0 UA is rejected
    // (v2 needs major >= 2). Kept only for legacy /zen deployments.
    const synthesizeCli = isEnabled("OPENCODE_SYNTHESIZE_CLI_HEADERS");
    // Build anew per attempt. Incoming headers are never spread over generated
    // identity headers, so casing cannot override session/project/request IDs.
    const prepared = credentials?.[SESSION_FIELD] ? credentials : this.prepareRequestCredentials({ credentials, requestContext });
    const session = prepared[SESSION_FIELD];
    const headers = {
      ...baseHeaders,
      "x-opencode-client": OPENCODE_CLIENT,
      "x-opencode-session": session,
      "x-opencode-session-id": session,
      "x-session-affinity": session,
      "x-session-id": session,
      "x-opencode-project": prepared._opencodeProject,
      "x-request-id": `req_${crypto.randomBytes(12).toString("hex")}`
    };
    const rawIp = (clientHeaders.get("x-9r-real-ip") || clientHeaders.get("x-real-ip") || "").trim();
    if (rawIp && !isPrivateIp(rawIp)) headers["x-real-ip"] = rawIp;
    if (synthesizeCli && !clientUaIsCli) headers["User-Agent"] = "opencode-cli/1.0.0";else
    if (clientUaIsCli) headers["User-Agent"] = clientUa;else
    if (hasValidOpencodeVersion(clientUa)) headers["User-Agent"] = clientUa;else
    headers["User-Agent"] = OPENCODE_UA;
    return headers;
  }
}
