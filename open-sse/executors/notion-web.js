import { createHash, randomUUID } from "node:crypto";
import { WebSessionExecutor } from "./webSessionBase.js";
import { cancelDiscardedResponse } from "./sendRequest.js";
import { errorResponse } from "../utils/error.js";
import { isQuotaDispatchUnavailable } from "../services/quota/dispatch.js";
import { proxyAwareFetch } from "../utils/proxyFetch.js";
import { isString } from "../../src/shared/utils/typeChecks.js";

import { readBodyWithTimeout } from "../utils/bodyTimeout.js";
import { MAX_PROVIDER_BODY_BYTES, PROVIDER_BODY_TIMEOUT_MS } from "../config/runtimeConfig.js";

const ORIGIN = "https://app.notion.com";
const INFERENCE = `${ORIGIN}/api/v3/runInferenceTranscript`;
const MODELS = `${ORIGIN}/api/v3/getAvailableModels`;
const SPACES = `${ORIGIN}/api/v3/getSpaces`;
const sessions = new Map();
// Errors authored by this module carry fixed, credential-free messages that may
// reach the client; anything else (transport, JSON parse) is replaced by a fixed one.
const ownErrors = new WeakSet();
function notionError(message, status) {
  const error = Object.assign(new Error(message), { status });
  ownErrors.add(error);
  return error;
}

export function normalizeNotionCookie(raw = "") {
  const value = String(raw).trim();
  if (!value) return "";
  return value.includes("=") ? value : `token_v2=${value}`;
}

export function notionCookie(credentials = {}) {
  const ps = credentials.providerSpecificData || {};
  return normalizeNotionCookie(credentials.apiKey || credentials.cookie || ps.cookie || ps.token_v2 || ps.tokenV2 || "");
}

function cookieValue(cookie, name) {
  return cookie.match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`, "i"))?.[1] || "";
}

function headers(cookie, spaceId = "", userId = "") {
  const result = {
    accept: "application/x-ndjson, application/json, */*", "content-type": "application/json",
    cookie, origin: ORIGIN, referer: `${ORIGIN}/ai`, "user-agent": "Mozilla/5.0 Chrome/131.0.0.0 Safari/537.36",
    "notion-client-version": "23.13.20260720.1949", "notion-audit-log-platform": "web",
  };
  if (spaceId) result["x-notion-space-id"] = spaceId;
  if (userId) result["x-notion-active-user-header"] = userId;
  return result;
}

async function request(url, init, fetcher) {
  const response = await fetcher(url, { ...init, redirect: "manual" });
  if (response.status >= 300 && response.status < 400) {
    throw notionError("Notion session was rejected", 401);
  }
  return response;
}

function parseModels(json) {
  const rows = Array.isArray(json?.models) ? json.models : [];
  const models = rows.filter((row) => row && isString(row.model) && row.isDisabled !== true).map((row) => ({ id: row.modelMessage || row.model, name: row.modelMessage || row.model }));
  return models.length ? models : [{ id: "notion-ai", name: "Notion AI (default)" }];
}

export async function discoverNotionModels(cookie, fetcher = proxyAwareFetch) {
  let spaceId = cookieValue(cookie, "space_id");
  const userId = cookieValue(cookie, "notion_user_id") || cookieValue(cookie, "user_id");
  if (!spaceId) {
    const spaces = await request(SPACES, { method: "POST", headers: headers(cookie, "", userId), body: "{}" }, fetcher);
    if (spaces.status === 401 || spaces.status === 403) throw notionError("Notion session expired", spaces.status);
    const data = await spaces.json();
    for (const item of Object.values(data || {})) {
      const ids = Object.keys(item?.space || {});
      if (ids.length) { spaceId = ids[0]; break; }
    }
  }
  if (!spaceId) throw notionError("Could not resolve a Notion workspace; include space_id in the Cookie header", 400);
  const response = await request(MODELS, { method: "POST", headers: headers(cookie, spaceId, userId), body: JSON.stringify({ spaceId }) }, fetcher);
  if (response.status === 401 || response.status === 403) throw notionError("Notion session expired", response.status);
  if (!response.ok) throw notionError(`Notion model discovery failed (${response.status})`, response.status);
  return { spaceId, userId, models: parseModels(await response.json()) };
}

/**
 * Read-only session check for Validate and Test Connection: resolve the workspace and list its
 * models (POST getSpaces / getAvailableModels). It never calls runInferenceTranscript, so no
 * AI transcript is created on the account.
 */
export async function validateNotionWebSession({ apiKey, providerSpecificData, fetcher = proxyAwareFetch } = {}) {
  const cookie = notionCookie({ apiKey, providerSpecificData });
  if (!cookie) return { valid: false, status: null, error: "Paste the token_v2 cookie or the Cookie header from app.notion.com" };
  try {
    await discoverNotionModels(cookie, fetcher);
    return { valid: true, status: 200 };
  } catch (error) {
    const status = Number.isInteger(error?.status) ? error.status : null;
    if (status === 401 || status === 403) return { valid: false, status, expired: true, error: "Notion session expired - sign in again and re-import the cookie" };
    if (status === 429) return { valid: false, status, rateLimited: true, unavailable: true, error: "Notion rate limit reached - try again later" };
    if (status === null || status >= 500) return { valid: false, status, unavailable: true, error: "Provider unavailable - try again later" };
    return { valid: false, status, error: isString(error?.message) ? error.message : `Notion validation failed (HTTP ${status})` };
  }
}

function transcript(messages, model, spaceId, userId) {
  return [{ type: "config", value: { model: model || "notion-ai" } }, { type: "context", value: { spaceId, userId } }, ...messages.map((message) => ({ type: "step", value: { type: message.role === "assistant" ? "assistant" : message.role === "system" ? "system" : "user", content: isString(message.content) ? message.content : JSON.stringify(message.content) } }))];
}

/**
 * The thread-cache key inside one caller scope, or null when there is no scope.
 * The scope needs the gateway API key, the connection and a nonempty Notion
 * principal (the notion_user_id or user_id cookie). When the principal is
 * unknown, for example a token_v2 + space_id-only cookie, nothing is read from
 * or written to the cache and every request starts a fresh upstream thread, so
 * a replaced credential on the same key/connection/space cannot reuse a thread.
 * A caller's thread label wins and continues its thread across histories.
 * Otherwise the SHA-256 of the full message history (every message and field)
 * keys it, so only an identical history reuses a thread and no message text is
 * retained. The `client:` and `history:` prefixes keep a label from naming a
 * hashed history.
 */
function threadKey(scope, clientId, messages) {
  if (!scope) return null;
  if (clientId) return `${scope}:client:${clientId}`;
  return `${scope}:history:${createHash("sha256").update(JSON.stringify(messages)).digest("hex")}`;
}

export function parseNotionInference(raw) {
  const fragments = [];
  for (const line of String(raw).split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const row = JSON.parse(line);
      const text = row?.value?.text || row?.text || row?.value?.content || row?.content;
      if (isString(text)) fragments.push(text);
    } catch { /* NDJSON may include non-JSON keepalive lines. */ }
  }
  return fragments.join("");
}

export class NotionWebExecutor extends WebSessionExecutor {
  constructor(deps = {}) { super("notion-web", { id: "notion-web", baseUrl: INFERENCE }, { observePatchedFetch: false }); this.fetcher = deps.fetcher || null; }
  async runSession(input, transport) {
    const cookie = notionCookie(input.credentials);
    const body = input.body || {};
    if (!cookie || !/(?:^|;\s*)token_v2=/i.test(cookie)) return this.fail(401, "Missing Notion token_v2 cookie", body);
    if (!Array.isArray(body.messages) || !body.messages.some((message) => message.role === "user")) return this.fail(400, "No user message found", body);
    let inferenceSent = false;
    let inferenceResponseReceived = false;
    try {
      // Workspace and model discovery are not charged; the inference send is quota-bearing.
      // An injected fetcher replaces the network send under the same transport policy.
      const fetcher = async (target, init) => {
        const quotaBearing = target === INFERENCE;
        if (quotaBearing) inferenceSent = true;
        const response = await transport[quotaBearing ? "sendBillable" : "send"](target, init, {
          transport: this.fetcher ? (options) => this.fetcher(target, options, input.proxyOptions) : null,
        });
        if (quotaBearing) inferenceResponseReceived = true;
        return response;
      };
      const { spaceId, userId } = await discoverNotionModels(cookie, fetcher);
      const clientId = input.clientHeaders?.["x-notion-thread-id"] || body.notion_thread_id || "";
      const apiKeyId = input.apiKeyId;
      const connectionId = input.connectionId || input.credentials?.connectionId;
      const scope = apiKeyId && connectionId && userId ? JSON.stringify([apiKeyId, connectionId, userId, spaceId]) : null;
      const key = threadKey(scope, clientId, body.messages);
      const oldId = key ? sessions.get(key) : null;
      const threadId = oldId || randomUUID();
      const payload = { traceId: randomUUID(), spaceId, threadId, createThread: !oldId, generateTitle: !oldId, asPatchResponse: true, patchResponseVersion: 2, isPartialTranscript: Boolean(oldId), saveAllThreadOperations: true, setUnreadState: !oldId, createdSource: "ai_module", threadType: "workflow", transcript: transcript(body.messages, body.model, spaceId, userId), threadParentPointer: { table: "space", id: spaceId, spaceId }, debugOverrides: { annotationInferences: {}, cachedInferences: {}, emitAgentSearchExtractedResults: true, emitInferences: false } };
      const response = await fetcher(INFERENCE, { method: "POST", headers: headers(cookie, spaceId, userId), body: JSON.stringify(payload), signal: input.signal, redirect: "manual" });
      if (!response.ok) cancelDiscardedResponse(response);
      if (response.status >= 300 && response.status < 400) return this.fail(401, "Notion session was rejected", body);
      if (response.status === 401 || response.status === 403) return this.fail(response.status, "Notion session expired or invalid; re-import token_v2", body);
      if (response.status === 429) return this.fail(429, "Notion AI quota or rate limit reached", body);
      if (!response.ok) return this.unknown(body);
      const raw = await readBodyWithTimeout(response, { signal: input.signal, maxBytes: MAX_PROVIDER_BODY_BYTES, timeoutMs: PROVIDER_BODY_TIMEOUT_MS });
      // Preserve the frozen text-frame/EOF contract without inventing a vendor
      // completion frame. Explicit errors and broken JSON cannot confirm success.
      for (const line of raw.split(/\r?\n/)) {
        if (!line.trim()) continue;
        if (/^\s*[\[{]/.test(line)) {
          let row;
          try { row = JSON.parse(line); } catch { return this.unknown(body); }
          if (row?.error || row?.type === "error" || row?.value?.error) return this.unknown(body);
        }
      }
      const text = parseNotionInference(raw);
      if (!text || /text\/html/i.test(response.headers.get("content-type") || "")) return this.unknown(body);
      if (key) sessions.set(key, threadId);
      const model = String(body.model || "notion-ai").replace(/^(notion-web|nw)\//, "");
      const id = `chatcmpl-notion-${threadId}`;
      const chunk = (content, finish_reason = null) => ({ id, object: "chat.completion.chunk", created: Math.floor(Date.now() / 1000), model, choices: [{ index: 0, delta: content ? { content } : {}, finish_reason }] });
      const result = body.stream ? new Response(new ReadableStream({ start(controller) { controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(chunk(text))}\n\ndata: ${JSON.stringify(chunk("", "stop"))}\n\ndata: [DONE]\n\n`)); controller.close(); } }), { headers: { "content-type": "text/event-stream", "x-notion-thread-id": threadId } }) : new Response(JSON.stringify({ id, object: "chat.completion", created: Math.floor(Date.now() / 1000), model, choices: [{ index: 0, message: { role: "assistant", content: text }, finish_reason: "stop" }] }), { headers: { "content-type": "application/json", "x-notion-thread-id": threadId } });
      // The logged request headers never carry the session cookie.
      return { response: result, url: INFERENCE, headers: { ...headers(cookie, spaceId, userId), cookie: "[REDACTED]" }, transformedBody: payload };
    } catch (error) {
      if (isQuotaDispatchUnavailable(error)) throw error;
      // A transport failure after inference may represent accepted work. Only a
      // proven connection/setup refusal permits fallback; never expose vendor prose.
      const unsent = new Set(["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "ENETUNREACH", "EHOSTUNREACH", "UND_ERR_CONNECT_TIMEOUT", "ERR_PROXY_CONNECTION_FAILED"]);
      let provenUnsent = false;
      for (let cause = error, depth = 0; cause && depth < 4; cause = cause.cause, depth++) {
        if (unsent.has(cause.code)) provenUnsent = true;
      }
      if (inferenceSent && (inferenceResponseReceived || !provenUnsent)) return this.unknown(body);
      return this.fail(error?.status || 502, ownErrors.has(error) ? error.message : "Notion request failed", body);
    }
  }
  /** Private gateway terminal contract: uncertain accepted work must never replay.
   * Accounting registration is owned by register-cookie-outcome-accounting-02.
   */
  unknown(body) {
    return { ...this.fail(502, "Notion did not confirm the request outcome; check the conversation before retrying", body),
      response: errorResponse(502, "Notion did not confirm the request outcome; check the conversation before retrying", { type: "upstream_error", code: "upstream_outcome_unknown" }),
      claudeRequestScoped: true };
  }
  fail(status, message, body) { return { response: errorResponse(status, message, { type: "upstream_error", code: `HTTP_${status}` }), url: INFERENCE, headers: {}, transformedBody: body }; }
}

export default NotionWebExecutor;
