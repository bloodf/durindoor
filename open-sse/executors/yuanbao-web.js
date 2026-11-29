import { BaseExecutor } from "./base.js";
import { abortable, createExecutorSender, requestAbortError, withBillableDispatch } from "./sendRequest.js";
import { isQuotaDispatchUnavailable } from "../services/quota/dispatch.js";
import { BodyReadTimeoutError, readBodyWithTimeout } from "../utils/bodyTimeout.js";
import { MAX_PROVIDER_BODY_BYTES, PROVIDER_BODY_TIMEOUT_MS } from "../config/runtimeConfig.js";
import {
  errorJson,
  estimateTokens,
  extractCookieValue,
  extractTextFromContent,
  jsonResponse,
  mergeUpstreamExtraHeaders,
  sanitizeErrorMessage,
  stripCookieInputPrefix,
  WEBSESSION_FETCH_TIMEOUT_MS } from
"./websession-utils.js";
import yuanbaoWebRegistry from "../providers/registry/yuanbao-web.js";
import { isRecord, isString } from "../../src/shared/utils/typeChecks.js";

const YUANBAO_BASE = "https://yuanbao.tencent.com";
const CREATE_URL = `${YUANBAO_BASE}/api/user/agent/conversation/create`;
const CHAT_URL = `${YUANBAO_BASE}/api/chat`;
const DEFAULT_AGENT_ID = "naQivTmsDa";
const DEFAULT_MODEL = yuanbaoWebRegistry.models?.[0]?.id || "deepseek-v3";
const USER_AGENT =
"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36";

const MODEL_MAP = {
  "deepseek-v3": { chatModelId: "deep_seek_v3" },
  "deepseek-r1": { chatModelId: "deep_seek" },
  "deepseek-v3-search": { chatModelId: "deep_seek_v3", supportFunctions: ["supportInternetSearch"] },
  "deepseek-r1-search": { chatModelId: "deep_seek", supportFunctions: ["supportInternetSearch"] },
  hunyuan: { chatModelId: "hunyuan_gpt_175B_0404" },
  "hunyuan-t1": { chatModelId: "hunyuan_t1" },
  "hunyuan-search": { chatModelId: "hunyuan_gpt_175B_0404", supportFunctions: ["supportInternetSearch"] },
  "hunyuan-t1-search": { chatModelId: "hunyuan_t1", supportFunctions: ["supportInternetSearch"] }
};

function isEncryptedCredentialBlob(value) {
  return isString(value) && value.trim().startsWith("enc:v1:");
}

function buildPrompt(messages) {
  const parts = [];
  for (const msg of messages) {
    const role = String(msg.role || "user");
    const text = extractTextFromContent(msg.content).trim();
    if (text) parts.push({ role, content: text });
  }
  if (parts.length === 0) return "";
  if (parts.length === 1) return parts[0].content;
  return parts.map((part) => `#[${part.role.trim()}]\n${part.content}`).join("\n\n");
}

export function buildYuanbaoCookie(rawApiKey = "") {
  const raw = stripCookieInputPrefix(rawApiKey);
  const hyUser = extractCookieValue(raw, "hy_user");
  const hyToken = extractCookieValue(raw, "hy_token");
  if (/^[^\s;]+$/.test(hyUser) && /^[^\s;]+$/.test(hyToken)) return { cookie: `hy_source=web; hy_user=${hyUser}; hy_token=${hyToken}`, hasToken: true };
  return { cookie: "", hasToken: false };
}

async function readUpstreamErrorDetails(response) {
  const text = await response.text().catch(() => "");
  if (!text) return { message: null, details: null };
  try {
    const parsed = JSON.parse(text);
    return { message: parsed.message || parsed.error || null, details: parsed };
  } catch {
    return { message: sanitizeErrorMessage(text), details: { body: text } };
  }
}

// A JSON frame that does not parse, or a provider error frame, means the turn failed.
const FAILED_FRAME = Symbol("yuanbao failed frame");
const STREAM_FAILED = "Yuanbao stream returned an unusable or failed frame";

/**
 * Classify one source line. Non-JSON `data:` markers (trace ids, `[DONE]`) and
 * other lines are framing and return null; a usable or ignorable JSON event is
 * returned; a malformed JSON frame or an error frame returns FAILED_FRAME.
 */
function parseYuanbaoDataLine(line) {
  if (!line.startsWith("data: ")) return null;
  const payload = line.slice(6).trim();
  if (!payload || payload === "[DONE]" || !payload.startsWith("{")) return null;
  let event;
  try {
    event = JSON.parse(payload);
  } catch {
    return FAILED_FRAME;
  }
  if (!isRecord(event) || event.error || event.type === "error") return FAILED_FRAME;
  return event;
}

const isUsableEvent = (event) => event?.type === "think" && Boolean(event.content) || event?.type === "text" && isString(event.msg) && Boolean(event.msg);

/** Lines of a streamed body, decoded across chunk boundaries; null at EOF. */
function yuanbaoLines(body) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  const queue = [];
  let buffer = "";
  return {
    async next() {
      while (queue.length === 0) {
        if (buffer === null) return null;
        const { done, value } = await reader.read();
        if (done) {
          const tail = (buffer + decoder.decode()).trim();
          buffer = null;
          if (tail) queue.push(tail);
          continue;
        }
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        queue.push(...lines);
      }
      return queue.shift();
    },
    cancel: () => reader.cancel().catch(() => {}),
    release: () => { try { reader.releaseLock(); } catch {/* already released */} }
  };
}

/**
 * Wait, within the body deadline, for the first usable event. Nothing reaches
 * the client before this settles, so an unusable reply is returned as an error
 * instead of a 200 stream the gateway could treat as an empty success or retry.
 */
async function readFirstYuanbaoEvent(lines, signal, timeoutMs) {
  let timer;
  const deadline = new Promise((_, reject) => {
    if (Number.isFinite(timeoutMs) && timeoutMs > 0) timer = setTimeout(() => reject(new BodyReadTimeoutError()), timeoutMs);
  });
  try {
    while (true) {
      const line = await abortable(Promise.race([lines.next(), deadline]), signal);
      if (line === null) return { failed: true };
      const event = parseYuanbaoDataLine(line);
      if (event === FAILED_FRAME) return { failed: true };
      if (isUsableEvent(event)) return { event };
    }
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Pull-based so frames already enqueued reach the client before a later
 * failure errors the stream (an error discards anything still queued).
 */
function transformYuanbaoStream(lines, first, model, id, created, signal, log) {
  const encoder = new TextEncoder();
  const frame = (delta, finish = null) => encoder.encode(`data: ${JSON.stringify({ id, object: "chat.completion.chunk", created, model, choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`);
  const deltaOf = (event) => {
    if (event?.type === "think" && event.content) return { reasoning_content: event.content };
    if (event?.type === "text" && isString(event.msg) && event.msg) return { content: event.msg };
    return null;
  };
  let finished = false;
  return new ReadableStream({
    start(controller) {
      controller.enqueue(frame({ role: "assistant", content: "" }));
      controller.enqueue(frame(deltaOf(first)));
    },
    async pull(controller) {
      try {
        while (true) {
          if (signal?.aborted) throw signal.reason ?? new DOMException("Aborted", "AbortError");
          const line = await lines.next();
          if (line === null) {
            finished = true;
            controller.enqueue(frame({}, "stop"));
            controller.enqueue(encoder.encode("data: [DONE]\n\n"));
            controller.close();
            lines.release();
            return;
          }
          const event = parseYuanbaoDataLine(line);
          // A failure after output has started ends the stream without a success terminal.
          if (event === FAILED_FRAME) throw new Error(STREAM_FAILED);
          const delta = deltaOf(event);
          if (delta) {
            controller.enqueue(frame(delta));
            return;
          }
        }
      } catch (err) {
        finished = true;
        log?.error?.("YUANBAO-WEB", `Stream error: ${err?.name || "Error"}`);
        await lines.cancel();
        lines.release();
        controller.error(err);
      }
    },
    async cancel() {
      if (finished) return;
      finished = true;
      await lines.cancel();
      lines.release();
    }
  });
}

/** Parse a complete buffered body; null when it holds no usable output or a failed frame. */
function collectYuanbaoResponse(text) {
  let content = "";
  let reasoning = "";
  let usable = false;
  for (const line of text.split(/\r?\n/)) {
    const event = parseYuanbaoDataLine(line.trim());
    if (event === FAILED_FRAME) return null;
    if (!event) continue;
    if (isUsableEvent(event)) usable = true;
    if (event.type === "think" && event.content) reasoning += event.content;else
    if (event.type === "text" && isString(event.msg)) content += event.msg;
  }
  return usable ? { content, reasoning } : null;
}

/**
 * A failure after the chat POST may have reached Yuanbao. It carries the
 * existing request-scoped terminal metadata so neither account fallback nor
 * an outer transient retry sends the turn again. The message is fixed text.
 */
function outcomeUnknown(status, message, url, headers, transformedBody) {
  const response = errorJson(status, message, "upstream_error", { code: "upstream_outcome_unknown" });
  response.upstreamPartialOutput = true;
  return { response, url, headers, transformedBody, claudeRequestScoped: true };
}

export class YuanbaoWebExecutor extends BaseExecutor {
  constructor() {
    super("yuanbao-web", { id: "yuanbao-web", baseUrl: CHAT_URL, timeoutMs: WEBSESSION_FETCH_TIMEOUT_MS });
  }

  // Generic translation must not expose this session credential.
  buildHeaders() { throw new Error("Yuanbao requires its specialized executor"); }
  buildUrl() { throw new Error("Yuanbao requires its specialized executor"); }

  async execute(input) {
    if (input.signal?.aborted) throw requestAbortError(input.signal.reason);
    const sender = createExecutorSender(this, input, { observePatchedFetch: false });
    return withBillableDispatch(sender, (billed) => this.runChat(input, sender, billed));
  }

  async runChat(input, sender, billed) {
    const { model, body, stream, credentials = {}, signal, log, upstreamExtraHeaders, proxyOptions = null } = input;
    const messages = body?.messages;
    if (!Array.isArray(messages) || messages.length === 0) {
      return { response: errorJson(400, "Missing or empty messages array", "invalid_request"), url: CHAT_URL, headers: {}, transformedBody: body };
    }
    if (isEncryptedCredentialBlob(credentials.apiKey)) {
      return { response: errorJson(401, "Yuanbao credentials are encrypted but STORAGE_ENCRYPTION_KEY is not loaded.", "auth_error"), url: CREATE_URL, headers: {}, transformedBody: body };
    }

    const { cookie, hasToken } = buildYuanbaoCookie(credentials.apiKey || "");
    if (!hasToken) {
      return { response: errorJson(401, "Yuanbao requires a Cookie header containing hy_user and hy_token.", "auth_error"), url: CREATE_URL, headers: {}, transformedBody: body };
    }

    const resolvedModel = model && MODEL_MAP[model] ? model : DEFAULT_MODEL;
    const modelSpec = MODEL_MAP[resolvedModel];
    const prompt = buildPrompt(messages);
    if (!prompt.trim()) {
      return { response: errorJson(400, "Empty prompt after processing messages", "invalid_request"), url: CHAT_URL, headers: {}, transformedBody: body };
    }

    const baseHeaders = { Cookie: cookie, "User-Agent": USER_AGENT, Origin: YUANBAO_BASE, Referer: `${YUANBAO_BASE}/chat/${DEFAULT_AGENT_ID}`, "X-Agentid": DEFAULT_AGENT_ID };
    let conversationId;
    try {
      // Creating the conversation is not charged; only the message send is quota-bearing.
      const createRes = await sender.sendRequest(CREATE_URL, { method: "POST", headers: { ...baseHeaders, "Content-Type": "application/json" }, body: JSON.stringify({ agentId: DEFAULT_AGENT_ID }), signal, redirect: "error" }, proxyOptions, { quotaBearing: false });
      if (!createRes.ok) {
        const upstreamError = await readUpstreamErrorDetails(createRes);
        let message = createRes.status === 401 || createRes.status === 403 ? "Yuanbao auth failed; hy_user/hy_token may be expired." : createRes.status === 429 ? "Yuanbao rate limited. Wait and retry." : `Yuanbao conversation creation failed (HTTP ${createRes.status})`;
        if (upstreamError.message) message = `${message}: ${upstreamError.message}`;
        return { response: errorJson(createRes.status, message, "upstream_error", { details: upstreamError.details }), url: CREATE_URL, headers: baseHeaders, transformedBody: body };
      }
      conversationId = String((await createRes.json()).id || "");
      if (!conversationId) return { response: errorJson(502, "Yuanbao did not return a conversation id"), url: CREATE_URL, headers: baseHeaders, transformedBody: body };
    } catch (err) {
      log?.error?.("YUANBAO-WEB", `Conversation creation failed: ${err?.message || err}`);
      return { response: errorJson(502, `Yuanbao connection failed: ${err?.message || err}`), url: CREATE_URL, headers: baseHeaders, transformedBody: body };
    }

    const messageUrl = `${CHAT_URL}/${encodeURIComponent(conversationId)}`;
    const chatBody = {
      model: "gpt_175B_0404",
      prompt,
      plugin: "Adaptive",
      displayPrompt: prompt,
      displayPromptType: 1,
      options: { imageIntention: { needIntentionModel: true, backendUpdateFlag: 2, intentionStatus: true } },
      multimedia: [],
      agentId: DEFAULT_AGENT_ID,
      supportHint: 1,
      version: "v2",
      chatModelId: modelSpec.chatModelId
    };
    if (modelSpec.supportFunctions) chatBody.supportFunctions = modelSpec.supportFunctions;
    const chatHeaders = { ...baseHeaders, "Content-Type": "application/json", Accept: "text/event-stream" };
    mergeUpstreamExtraHeaders(chatHeaders, upstreamExtraHeaders);
    for (const key of Object.keys(chatHeaders)) {
      if (key.toLowerCase() === "cookie" && key !== "Cookie") delete chatHeaders[key];
    }
    chatHeaders.Cookie = cookie;

    let upstreamResponse;
    try {
      upstreamResponse = billed(await sender.sendRequest(messageUrl, { method: "POST", headers: chatHeaders, body: JSON.stringify(chatBody), signal, redirect: "error" }, proxyOptions));
    } catch (err) {
      if (isQuotaDispatchUnavailable(err)) throw err;
      if (signal?.aborted) throw requestAbortError(signal.reason);
      log?.error?.("YUANBAO-WEB", `Message send failed: ${err?.name || "Error"}`);
      // A reset or header deadline can follow an accepted send.
      return outcomeUnknown(502, "Yuanbao message send failed", messageUrl, chatHeaders, chatBody);
    }

    if (!upstreamResponse.ok) {
      const upstreamError = await readUpstreamErrorDetails(upstreamResponse);
      // A 5xx may follow accepted work; 401/403/429 remain proven refusals eligible for fallback.
      if (upstreamResponse.status >= 500) return outcomeUnknown(upstreamResponse.status, `Yuanbao returned HTTP ${upstreamResponse.status}`, messageUrl, chatHeaders, chatBody);
      let message = upstreamResponse.status === 401 || upstreamResponse.status === 403 ? "Yuanbao auth failed; session cookie may be expired." : upstreamResponse.status === 429 ? "Yuanbao rate limited. Wait and retry." : `Yuanbao returned HTTP ${upstreamResponse.status}`;
      if (upstreamError.message) message = `${message}: ${upstreamError.message}`;
      return { response: errorJson(upstreamResponse.status, message, "upstream_error", { details: upstreamError.details }), url: messageUrl, headers: chatHeaders, transformedBody: chatBody };
    }
    if (!upstreamResponse.body) return outcomeUnknown(502, "Yuanbao returned empty response body", messageUrl, chatHeaders, chatBody);

    const id = `chatcmpl-yuanbao-${crypto.randomUUID().slice(0, 12)}`;
    const created = Math.floor(Date.now() / 1000);
    if (stream) {
      const lines = yuanbaoLines(upstreamResponse.body);
      let first;
      try {
        first = await readFirstYuanbaoEvent(lines, signal, PROVIDER_BODY_TIMEOUT_MS);
      } catch (err) {
        await lines.cancel();
        lines.release();
        if (signal?.aborted) throw requestAbortError(signal.reason);
        if (err instanceof BodyReadTimeoutError) return outcomeUnknown(504, "Yuanbao response body timed out", messageUrl, chatHeaders, chatBody);
        return outcomeUnknown(502, STREAM_FAILED, messageUrl, chatHeaders, chatBody);
      }
      if (first.failed) {
        await lines.cancel();
        lines.release();
        return outcomeUnknown(502, STREAM_FAILED, messageUrl, chatHeaders, chatBody);
      }
      return { response: new Response(transformYuanbaoStream(lines, first.event, resolvedModel, id, created, signal, log), { status: 200, headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", "X-Accel-Buffering": "no" } }), url: messageUrl, headers: chatHeaders, transformedBody: chatBody };
    }

    let text;
    try {
      text = await readBodyWithTimeout(upstreamResponse, { signal, maxBytes: MAX_PROVIDER_BODY_BYTES, timeoutMs: PROVIDER_BODY_TIMEOUT_MS });
    } catch (err) {
      if (signal?.aborted) throw requestAbortError(signal.reason);
      if (err instanceof BodyReadTimeoutError) return outcomeUnknown(504, "Yuanbao response body timed out", messageUrl, chatHeaders, chatBody);
      return outcomeUnknown(502, STREAM_FAILED, messageUrl, chatHeaders, chatBody);
    }
    const collected = collectYuanbaoResponse(text);
    if (!collected) return outcomeUnknown(502, STREAM_FAILED, messageUrl, chatHeaders, chatBody);
    const { content, reasoning } = collected;
    const messagePayload = { role: "assistant", content };
    if (reasoning) messagePayload.reasoning_content = reasoning;
    return {
      response: jsonResponse({
        id,
        object: "chat.completion",
        created,
        model: resolvedModel,
        choices: [{ index: 0, message: messagePayload, finish_reason: "stop" }],
        usage: { prompt_tokens: estimateTokens(prompt), completion_tokens: estimateTokens(content + reasoning), total_tokens: estimateTokens(prompt) + estimateTokens(content + reasoning) }
      }),
      url: messageUrl,
      headers: chatHeaders,
      transformedBody: chatBody
    };
  }
}