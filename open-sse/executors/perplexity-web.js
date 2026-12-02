import { createHash } from "node:crypto";
import { WebSessionExecutor } from "./webSessionBase.js";
import { PROVIDERS } from "../config/providers.js";
import { SSE_DONE, SSE_HEADERS_NO_BUFFER } from "../utils/sseConstants.js";
import { sseChunk } from "../utils/sse.js";
import { isQuotaDispatchUnavailable } from "../services/quota/dispatch.js";
import { isRecord, isString, isUndefined } from "../../src/shared/utils/typeChecks.js";
import { buildPerplexitySessionCookie } from "../../src/lib/providers/webCookieAuth.js";

// Read after module initialization: registry entries can import executor helpers.
const PPLX_SSE_ENDPOINT = () => PROVIDERS["perplexity-web"].baseUrl;
const PPLX_API_VERSION = "2.18";
const PPLX_USER_AGENT = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";

const MODEL_MAP = {
  "pplx-auto": ["concise", "pplx_pro"],
  "pplx-sonar": ["copilot", "experimental"],
  "pplx-gpt": ["copilot", "gpt54"],
  "pplx-gemini": ["copilot", "gemini31pro_high"],
  "pplx-sonnet": ["copilot", "claude46sonnet"],
  "pplx-opus": ["copilot", "claude46opus"],
  "pplx-nemotron": ["copilot", "nv_nemotron_3_super"]
};

const THINKING_MAP = {
  "pplx-gpt": "gpt54_thinking",
  "pplx-sonnet": "claude46sonnetthinking",
  "pplx-opus": "claude46opusthinking"
};

const CITATION_RE = /\[\d+\]/g;
// Citation cleanup used to run over the whole answer, so subscript indexing
// spelled exactly like a citation marker (`arr[0]`) got stripped from code
// output — including inside <tool> call arguments, corrupting generated code
// on disk, not just the rendered prose (OmniRoute #14122). CODE_SPAN_RE marks
// the regions stripCitations() must leave untouched. Alternation order is
// load-bearing: closed fenced/tool blocks first, then their unterminated
// tails (so a stream cut mid-answer still protects the partial block), and
// the inline span last (so a fence's own closing backticks are never read as
// an empty inline span).
const CODE_SPAN_RE = /```[\s\S]*?```|<tool>[\s\S]*?<\/tool>|```[\s\S]*$|<tool>[\s\S]*$|`[^`\n]+`/g;
const GROK_TAG_RE = /<grok:[^>]*>.*?<\/grok:[^>]*>/gs;
const GROK_SELF_RE = /<grok:[^>]*\/>/g;
const XML_DECL_RE = /<[?]xml[^?]*[?]>/g;
const RESPONSE_TAG_RE = /<\/?response\b[^>]*>/gi;
const MULTI_SPACE = / {2,}/g;
const MULTI_NL = /\n{3,}/g;

const SESSION_MAX_AGE_MS = 3600_000;
const SESSION_MAX_ENTRIES = 200;

const sessionCache = new Map();

// Hash the complete structured history to avoid ambiguous or colliding cache keys.
function sessionKey(history) {
  return createHash("sha256").update(JSON.stringify(history)).digest("hex");
}

function sessionLookup(history, credentialScope) {
  if (!credentialScope || history.length === 0) return null;
  const key = `${credentialScope}:${sessionKey(history)}`;
  const entry = sessionCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.ts > SESSION_MAX_AGE_MS) {
    sessionCache.delete(key);
    return null;
  }
  return entry.backendUuid;
}

function sessionStore(history, currentMsg, responseText, backendUuid, credentialScope) {
  if (!backendUuid || !credentialScope) return;
  const full = [...history, { role: "user", content: currentMsg }, { role: "assistant", content: responseText }];
  const key = `${credentialScope}:${sessionKey(full)}`;
  sessionCache.set(key, { backendUuid, ts: Date.now() });
  if (sessionCache.size > SESSION_MAX_ENTRIES) {
    let oldestKey = null;
    let oldestTs = Infinity;
    for (const [k, v] of sessionCache) {
      if (v.ts < oldestTs) {oldestTs = v.ts;oldestKey = k;}
    }
    if (oldestKey) sessionCache.delete(oldestKey);
  }
}

// Strip citation markers everywhere except fenced code blocks, <tool>
// payloads, and inline code spans, so array subscripts inside code survive.
function stripCitations(text) {
  if (!isString(text) || !text) return text;
  let result = "";
  let lastIndex = 0;
  for (const match of text.matchAll(CODE_SPAN_RE)) {
    result += text.slice(lastIndex, match.index).replace(CITATION_RE, "");
    result += match[0];
    lastIndex = match.index + match[0].length;
  }
  result += text.slice(lastIndex).replace(CITATION_RE, "");
  return result;
}

function cleanResponse(text, strip = true) {
  let t = text;
  t = t.replace(XML_DECL_RE, "");
  t = stripCitations(t);
  t = t.replace(GROK_TAG_RE, "");
  t = t.replace(GROK_SELF_RE, "");
  t = t.replace(RESPONSE_TAG_RE, "");
  if (strip) {
    t = t.replace(MULTI_SPACE, " ");
    t = t.replace(MULTI_NL, "\n\n");
    t = t.trim();
  }
  return t;
}

// Openers whose partial spelling at the end of a streamed answer could still
// turn into a marker cleanResponse() removes (or, for <tool>, a region it
// protects). Mirrors XML_DECL_RE, GROK_TAG_RE/GROK_SELF_RE, RESPONSE_TAG_RE
// and CODE_SPAN_RE; no other tag grammar is recognised. Each opener keeps the
// case sensitivity of the regex it mirrors: RESPONSE_TAG_RE is /i, so the
// response openers are matched case-insensitively; the others are exact.
const PARTIAL_OPENERS = ["<?xml", "<grok:", "</grok:", "<tool>"];
const PARTIAL_OPENERS_CI = ["<response", "</response"];
const GROK_OPEN_RE = /<grok:[^>]*>/g;
const GROK_CLOSE_RE = /<\/grok:[^>]*>/g;

// Length of the raw-answer prefix whose cleanup can no longer change when more
// text arrives. Only a short ambiguous tail is held back (issue #2788): an
// unfinished citation such as "[1", a partial opener from PARTIAL_OPENERS or
// one of those openers whose closing ">" has not arrived, an opened
// <grok:...> element still waiting for its closing tag, and an unmatched
// backtick on the final line that a later backtick could turn into a
// protected inline span or fence. Ordinary text is never held.
function stableRawLength(raw) {
  let cut = raw.length;
  const citation = /\[\d*$/.exec(raw);
  if (citation) cut = Math.min(cut, citation.index);

  const lt = raw.lastIndexOf("<");
  if (lt !== -1) {
    const tail = raw.slice(lt);
    const lower = tail.toLowerCase();
    const partial = PARTIAL_OPENERS.some((o) => o.startsWith(tail)) ||
      PARTIAL_OPENERS_CI.some((o) => o.startsWith(lower));
    const unclosed = !tail.includes(">") && (
      PARTIAL_OPENERS.some((o) => tail.startsWith(o)) ||
      PARTIAL_OPENERS_CI.some((o) => lower.startsWith(o)));
    const xmlOpen = tail.startsWith("<?xml") && !tail.includes("?>");
    if (partial || unclosed || xmlOpen) cut = Math.min(cut, lt);
  }

  // Walk grok elements the way GROK_TAG_RE pairs them (first open to first
  // following close). A self-closing tag without a later close is final.
  let pos = 0;
  while (pos < raw.length) {
    GROK_OPEN_RE.lastIndex = pos;
    const open = GROK_OPEN_RE.exec(raw);
    if (!open) break;
    const afterOpen = open.index + open[0].length;
    GROK_CLOSE_RE.lastIndex = afterOpen;
    const close = GROK_CLOSE_RE.exec(raw);
    if (close) {
      pos = close.index + close[0].length;
      continue;
    }
    if (!open[0].endsWith("/>")) cut = Math.min(cut, open.index);
    pos = afterOpen;
  }

  const lineStart = raw.lastIndexOf("\n") + 1;
  const tick = raw.lastIndexOf("`");
  if (tick >= lineStart) {
    const covered = [...raw.matchAll(CODE_SPAN_RE)].some(
      (m) => tick >= m.index && tick < m.index + m[0].length
    );
    if (!covered) {
      let start = tick;
      while (start > lineStart && raw[start - 1] === "`") start--;
      cut = Math.min(cut, start);
    }
  }
  return cut;
}

// Streaming cleanup state for issue #2788. Deltas are computed against the
// cleaned text already emitted, never against the raw prefix length, so
// removed citations/tags no longer shift the slice and skip later text. The
// concatenation of every emitted delta equals cleanResponse(rawAnswer, false).
function createStreamCleaner() {
  let emitted = "";
  const advance = (cleaned) => {
    if (cleaned.length <= emitted.length || !cleaned.startsWith(emitted)) return "";
    const delta = cleaned.slice(emitted.length);
    emitted = cleaned;
    return delta;
  };
  return {
    push(rawAnswer) {
      return advance(cleanResponse(rawAnswer.slice(0, stableRawLength(rawAnswer)), false));
    },
    flush(rawAnswer) {
      return advance(cleanResponse(rawAnswer, false));
    }
  };
}

async function cancelAndReleaseReader(reader) {
  let timer = null;
  try {
    const cancellation = Promise.resolve(reader.cancel()).catch(() => {});
    await Promise.race([
    cancellation,
    new Promise((resolve) => {timer = setTimeout(resolve, 250);})]
    );
  } catch {/* cancellation is best-effort */} finally
  {
    clearTimeout(timer);
    try {reader.releaseLock();} catch {/* already released */}
  }
}

async function* readPplxSseEvents(body, signal) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let dataLines = [];

  function flush() {
    if (dataLines.length === 0) return null;
    const payload = dataLines.join("\n");
    dataLines = [];
    const trimmed = payload.trim();
    if (!trimmed || trimmed === "[DONE]") return "done";
    try {return JSON.parse(trimmed);} catch {return null;}
  }

  try {
    while (true) {
      if (signal?.aborted) return;
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      while (true) {
        const idx = buffer.indexOf("\n");
        if (idx < 0) break;
        const rawLine = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 1);
        const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;
        if (line === "") {
          const parsed = flush();
          if (parsed === "done") return;
          if (parsed) yield parsed;
          continue;
        }
        if (line.startsWith("data:")) dataLines.push(line.slice(5).trimStart());
        if (line === "event: end_of_stream") return;
      }
    }
    buffer += decoder.decode();
    if (buffer.trim().startsWith("data:")) dataLines.push(buffer.trim().slice(5).trimStart());
    const tail = flush();
    if (tail && tail !== "done") yield tail;
  } finally {
    await cancelAndReleaseReader(reader);
  }
}

function parseOpenAIMessages(messages) {
  let systemMsg = "";
  const history = [];
  for (const msg of messages) {
    let role = String(msg.role || "user");
    if (role === "developer") role = "system";
    let content = "";
    if (isString(msg.content)) content = msg.content;else
    if (Array.isArray(msg.content)) {
      content = msg.content.filter((c) => c.type === "text").map((c) => String(c.text || "")).join(" ");
    }
    if (!content.trim()) continue;
    if (role === "system") systemMsg += content + "\n";else
    if (role === "user" || role === "assistant") history.push({ role, content });
  }
  let currentMsg = "";
  if (history.length > 0 && history[history.length - 1].role === "user") {
    currentMsg = history.pop().content;
  }
  return { systemMsg, history, currentMsg };
}

function buildPplxRequestBody(query, mode, modelPref, followUpUuid) {
  const tz = !isUndefined(Intl) ? Intl.DateTimeFormat().resolvedOptions().timeZone : "UTC";
  return {
    query_str: query,
    params: {
      query_str: query,
      search_focus: "internet",
      mode,
      model_preference: modelPref,
      sources: ["web"],
      attachments: [],
      frontend_uuid: crypto.randomUUID(),
      frontend_context_uuid: crypto.randomUUID(),
      version: PPLX_API_VERSION,
      language: "en-US",
      timezone: tz,
      search_recency_filter: null,
      is_incognito: true,
      use_schematized_api: true,
      last_backend_uuid: followUpUuid
    }
  };
}

function formatToolsHint(tools) {
  if (!Array.isArray(tools) || tools.length === 0) return "";
  const lines = tools.map((t) => {
    const fn = t?.function || t || {};
    const name = fn.name || "unnamed";
    const desc = (fn.description || "").split("\n")[0].slice(0, 200);
    return `- ${name}: ${desc}`;
  });
  return `Available tools (reference only, cannot invoke):\n${lines.join("\n")}`;
}

function buildQuery(parsed, followUpUuid, tools) {
  if (followUpUuid) return parsed.currentMsg;
  const obj = {};
  const instr = [];
  if (parsed.systemMsg.trim()) instr.push(parsed.systemMsg.trim());
  const toolsHint = formatToolsHint(tools);
  if (toolsHint) instr.push(toolsHint);
  instr.push("You have built-in web search. Answer questions directly using search results.");
  obj.instructions = instr;
  if (parsed.history.length > 0) obj.history = parsed.history;
  if (parsed.currentMsg) obj.query = parsed.currentMsg;else
  if (parsed.history.length === 0) obj.query = "";
  const json = JSON.stringify(obj);
  return json.length > 96000 ? json.slice(-96000) : json;
}

const MAX_WORKFLOW_CHUNK_INDEX = 1_000_000;
const MAX_WORKFLOW_ANSWERS = 128;

function workflowAnswerKey(stepIndex, itemIndex) {
  return `${stepIndex}:${itemIndex}`;
}

function isWorkflowAnswer(item) {
  const textPayload = item?.payload?.text_payload;
  return (textPayload?.variant ?? item?.variant) === "answer";
}

function seedWorkflowAnswer(answers, key, item) {
  if (!answers.has(key) && answers.size >= MAX_WORKFLOW_ANSWERS) return false;
  const textPayload = item?.payload?.text_payload;
  if (Array.isArray(textPayload?.chunks)) {
    answers.set(key, textPayload.chunks.map((chunk) => String(chunk)));
    return true;
  }
  if (isString(textPayload?.text)) {
    answers.set(key, [textPayload.text]);
    return true;
  }
  answers.set(key, []);
  return true;
}

function denseChunks(chunks) {
  let end = 0;
  while (end < chunks.length && isString(chunks[end])) end++;
  return chunks.slice(0, end).join("");
}

function selectWorkflowAnswer(answers, preferredKey) {
  if (preferredKey && answers.has(preferredKey)) {
    return { key: preferredKey, answer: denseChunks(answers.get(preferredKey)) };
  }
  let best = { key: null, answer: "" };
  for (const [key, chunks] of answers) {
    const answer = denseChunks(chunks ?? []);
    if (answer.length > best.answer.length) best = { key, answer };
  }
  return best;
}

function applyWorkflowBlock(answers, workflow) {
  let firstKey;
  for (const [stepIndex, step] of (workflow.steps ?? []).entries()) {
    for (const [itemIndex, item] of (step.items ?? []).entries()) {
      if (!isWorkflowAnswer(item)) continue;
      const key = workflowAnswerKey(stepIndex, itemIndex);
      if (seedWorkflowAnswer(answers, key, item)) firstKey ??= key;
    }
  }
  return firstKey;
}

function applyWorkflowDiff(answers, patches) {
  let firstKey;
  for (const patch of (Array.isArray(patches) ? patches : []).filter(isRecord)) {
    const step = /^\/steps\/(\d+)$/.exec(patch.path ?? "");
    if (step) {
      for (const [itemIndex, item] of (patch.value?.items ?? []).entries()) {
        if (!isWorkflowAnswer(item)) continue;
        const key = workflowAnswerKey(Number(step[1]), itemIndex);
        if (seedWorkflowAnswer(answers, key, item)) firstKey ??= key;
      }
      continue;
    }
    const item = /^\/steps\/(\d+)\/items\/(\d+)$/.exec(patch.path ?? "");
    if (item && isWorkflowAnswer(patch.value)) {
      const key = workflowAnswerKey(Number(item[1]), Number(item[2]));
      if (seedWorkflowAnswer(answers, key, patch.value)) firstKey ??= key;
      continue;
    }
    const chunk = /^\/steps\/(\d+)\/items\/(\d+)\/payload\/text_payload\/chunks\/(\d+)$/.exec(patch.path ?? "");
    if (chunk) {
      const chunkIndex = Number(chunk[3]);
      if (
      !Number.isSafeInteger(chunkIndex) ||
      chunkIndex < 0 ||
      chunkIndex > MAX_WORKFLOW_CHUNK_INDEX || !isString(
        patch.value))
      {
        continue;
      }
      const key = workflowAnswerKey(Number(chunk[1]), Number(chunk[2]));
      const track = answers.get(key);
      if (track && chunkIndex <= track.length) {
        track[chunkIndex] = patch.value;
        firstKey ??= key;
      }
      continue;
    }
    const text = /^\/steps\/(\d+)\/items\/(\d+)\/payload\/text_payload\/text$/.exec(patch.path ?? "");
    if (text && isString(patch.value)) {
      const key = workflowAnswerKey(Number(text[1]), Number(text[2]));
      const track = answers.get(key);
      if (track && track.length === 0) {
        answers.set(key, [patch.value]);
        firstKey ??= key;
      }
    }
  }
  return firstKey;
}

async function* extractContent(eventStream, signal) {
  let emitted = "";
  let backendUuid = null;
  let selectedWorkflowAnswerKey;
  const workflowAnswers = new Map();
  const seenThinking = new Set();

  for await (const event of readPplxSseEvents(eventStream, signal)) {
    if (event.error_code || event.error_message) {
      yield { error: event.error_message || `Perplexity error: ${event.error_code}`, done: true };
      return;
    }
    if (event.backend_uuid) backendUuid = event.backend_uuid;

    const blocks = Array.isArray(event.blocks) ? event.blocks.filter(isRecord) : [];
    for (const block of blocks) {
      const usage = block.intended_usage ?? "";

      if (usage === "pro_search_steps" && block.plan_block?.steps) {
        for (const step of block.plan_block.steps) {
          if (step.step_type === "SEARCH_WEB") {
            for (const q of step.search_web_content?.queries ?? []) {
              const qr = q.query ?? "";
              if (qr && !seenThinking.has(qr)) {
                seenThinking.add(qr);
                yield { thinking: `Searching: ${qr}`, backendUuid: backendUuid ?? undefined };
              }
            }
          } else if (step.step_type === "READ_RESULTS") {
            for (const u of (step.read_results_content?.urls ?? []).slice(0, 3)) {
              if (u && !seenThinking.has(u)) {
                seenThinking.add(u);
                yield { thinking: `Reading: ${u}`, backendUuid: backendUuid ?? undefined };
              }
            }
          }
        }
      }

      if (usage === "plan" && block.plan_block?.goals) {
        for (const goal of block.plan_block.goals) {
          const desc = goal.description ?? "";
          if (desc && !seenThinking.has(desc)) {
            seenThinking.add(desc);
            yield { thinking: desc, backendUuid: backendUuid ?? undefined };
          }
        }
      }

      if (block.workflow_block) {
        applyWorkflowBlock(workflowAnswers, block.workflow_block);
        const selection = selectWorkflowAnswer(workflowAnswers, selectedWorkflowAnswerKey);
        selectedWorkflowAnswerKey = selection.key;
        const answer = selection.answer;
        if (answer.startsWith(emitted) && answer.length > emitted.length) {
          const delta = answer.slice(emitted.length);
          emitted = answer;
          yield { delta, answer, backendUuid: backendUuid ?? undefined };
        }
        continue;
      }

      if (block.diff_block?.field === "workflow_block") {
        const firstKey = applyWorkflowDiff(workflowAnswers, block.diff_block.patches);
        selectedWorkflowAnswerKey ??= firstKey;
        const selection = selectWorkflowAnswer(workflowAnswers, selectedWorkflowAnswerKey);
        const answer = selection.answer;
        if (answer.startsWith(emitted) && answer.length > emitted.length) {
          const delta = answer.slice(emitted.length);
          emitted = answer;
          yield { delta, answer, backendUuid: backendUuid ?? undefined };
        }
        continue;
      }

      if (!usage.includes("markdown")) continue;
      const mb = block.markdown_block;
      if (!mb) continue;
      const chunks = mb.chunks ?? [];
      if (chunks.length === 0) continue;

      if (mb.progress === "DONE") {
        const finalAnswer = denseChunks(chunks);
        if (finalAnswer.startsWith(emitted) && finalAnswer.length > emitted.length) {
          const delta = finalAnswer.slice(emitted.length);
          emitted = finalAnswer;
          yield { delta, answer: finalAnswer, backendUuid: backendUuid ?? undefined };
        }
      } else {
        const cumulative = emitted + denseChunks(chunks);
        if (cumulative.startsWith(emitted) && cumulative.length > emitted.length) {
          const delta = cumulative.slice(emitted.length);
          emitted = cumulative;
          yield { delta, answer: cumulative, backendUuid: backendUuid ?? undefined };
        }
      }
    }
    if (blocks.length === 0 && event.text) {
      const t = event.text.trim();
      if (t.startsWith(emitted) && t.length > emitted.length) {
        const delta = t.slice(emitted.length);
        emitted = t;
        yield { delta, answer: t, backendUuid: backendUuid ?? undefined };
      }
    }

    if (event.final || event.status === "COMPLETED") break;
  }
  yield { delta: "", answer: emitted, backendUuid: backendUuid ?? undefined, done: true };
}

function buildStreamingResponse(eventStream, model, cid, created, history, currentMsg, signal, credentialScope) {
  const encoder = new TextEncoder();
  return new ReadableStream({
    async start(controller) {
      try {
        controller.enqueue(encoder.encode(sseChunk({
          id: cid, object: "chat.completion.chunk", created, model, system_fingerprint: null,
          choices: [{ index: 0, delta: { role: "assistant" }, finish_reason: null, logprobs: null }]
        })));

        let fullAnswer = "";
        let respBackendUuid = null;
        const cleaner = createStreamCleaner();
        const emitContent = (content) => {
          if (!content) return;
          controller.enqueue(encoder.encode(sseChunk({
            id: cid, object: "chat.completion.chunk", created, model, system_fingerprint: null,
            choices: [{ index: 0, delta: { content }, finish_reason: null, logprobs: null }]
          })));
        };

        for await (const chunk of extractContent(eventStream, signal)) {
          if (chunk.backendUuid) respBackendUuid = chunk.backendUuid;
          if (chunk.error) {
            emitContent(cleaner.flush(fullAnswer));
            controller.enqueue(encoder.encode(sseChunk({
              id: cid, object: "chat.completion.chunk", created, model, system_fingerprint: null,
              choices: [{ index: 0, delta: { content: `[Error: ${chunk.error}]` }, finish_reason: null, logprobs: null }]
            })));
            break;
          }
          if (chunk.thinking) {
            controller.enqueue(encoder.encode(sseChunk({
              id: cid, object: "chat.completion.chunk", created, model, system_fingerprint: null,
              choices: [{ index: 0, delta: { reasoning_content: chunk.thinking + "\n" }, finish_reason: null, logprobs: null }]
            })));
            continue;
          }
          if (chunk.done) {
            fullAnswer = chunk.answer || fullAnswer;
            emitContent(cleaner.flush(fullAnswer));
            break;
          }
          if (chunk.delta) {
            fullAnswer = chunk.answer || fullAnswer + chunk.delta;
            emitContent(cleaner.push(fullAnswer));
          }
        }

        controller.enqueue(encoder.encode(sseChunk({
          id: cid, object: "chat.completion.chunk", created, model, system_fingerprint: null,
          choices: [{ index: 0, delta: {}, finish_reason: "stop", logprobs: null }]
        })));
        controller.enqueue(encoder.encode(SSE_DONE));

        sessionStore(history, currentMsg, cleanResponse(fullAnswer), respBackendUuid, credentialScope);
      } catch (err) {
        controller.enqueue(encoder.encode(sseChunk({
          id: cid, object: "chat.completion.chunk", created, model, system_fingerprint: null,
          choices: [{ index: 0, delta: { content: `[Stream error: ${err.message || String(err)}]` }, finish_reason: "stop", logprobs: null }]
        })));
        controller.enqueue(encoder.encode(SSE_DONE));
      } finally {
        controller.close();
      }
    }
  });
}

async function buildNonStreamingResponse(eventStream, model, cid, created, history, currentMsg, signal, credentialScope) {
  let fullAnswer = "";
  let respBackendUuid = null;
  const thinkingParts = [];

  for await (const chunk of extractContent(eventStream, signal)) {
    if (chunk.backendUuid) respBackendUuid = chunk.backendUuid;
    if (chunk.error) {
      return new Response(JSON.stringify({
        error: { message: chunk.error, type: "upstream_error", code: "PPLX_ERROR" }
      }), { status: 502, headers: { "Content-Type": "application/json" } });
    }
    if (chunk.thinking) {thinkingParts.push(chunk.thinking);continue;}
    if (chunk.done) {fullAnswer = chunk.answer || fullAnswer;break;}
    if (chunk.answer) fullAnswer = chunk.answer;
  }

  fullAnswer = cleanResponse(fullAnswer);
  sessionStore(history, currentMsg, fullAnswer, respBackendUuid, credentialScope);

  const reasoningContent = thinkingParts.length > 0 ? thinkingParts.join("\n") : undefined;
  const msg = { role: "assistant", content: fullAnswer };
  if (reasoningContent) msg.reasoning_content = reasoningContent;

  const promptTokens = Math.ceil(currentMsg.length / 4);
  const completionTokens = Math.ceil(fullAnswer.length / 4);

  return new Response(JSON.stringify({
    id: cid, object: "chat.completion", created, model, system_fingerprint: null,
    choices: [{ index: 0, message: msg, finish_reason: "stop", logprobs: null }],
    usage: { prompt_tokens: promptTokens, completion_tokens: completionTokens, total_tokens: promptTokens + completionTokens }
  }), { status: 200, headers: { "Content-Type": "application/json" } });
}

export class PerplexityWebExecutor extends WebSessionExecutor {
  constructor() {
    super("perplexity-web", PROVIDERS["perplexity-web"], { observePatchedFetch: false });
  }

  // Shared session transport owns cancellation, proxy routing and quota dispatch.
  async runSession({ model, body, stream, credentials, signal, log }, transport) {
    const messages = body?.messages;
    if (!messages || !Array.isArray(messages) || messages.length === 0) {
      const errResp = new Response(JSON.stringify({
        error: { message: "Missing or empty messages array", type: "invalid_request" }
      }), { status: 400, headers: { "Content-Type": "application/json" } });
      return { response: errResp, url: PPLX_SSE_ENDPOINT(), headers: {}, transformedBody: body };
    }

    const thinking = body?.thinking === true || body?.reasoning_effort != null && body.reasoning_effort !== "none";

    let pplxMode;
    let modelPref;
    if (thinking && THINKING_MAP[model]) {
      pplxMode = "copilot";
      modelPref = THINKING_MAP[model];
      log?.info?.("PPLX-WEB", `Thinking mode → ${model} using ${modelPref}`);
    } else if (MODEL_MAP[model]) {
      [pplxMode, modelPref] = MODEL_MAP[model];
    } else {
      pplxMode = "copilot";
      modelPref = model;
      log?.info?.("PPLX-WEB", `Unmapped model ${model}, using as raw preference`);
    }

    // Scope continuation IDs to the actual outbound credential without retaining the secret.
    const auth = credentials?.accessToken ? `bearer:${credentials.accessToken}` :
      credentials?.apiKey ? `cookie:${buildPerplexitySessionCookie(credentials.apiKey)}` : null;
    const credentialScope = auth ? createHash("sha256").update(auth).digest("hex") : null;
    const parsed = parseOpenAIMessages(messages);
    const followUpUuid = sessionLookup(parsed.history, credentialScope);
    if (followUpUuid) log?.info?.("PPLX-WEB", `Session continue: ${followUpUuid.slice(0, 12)}...`);

    const query = buildQuery(parsed, followUpUuid, body?.tools);
    if (!query.trim()) {
      const errResp = new Response(JSON.stringify({
        error: { message: "Empty query after processing", type: "invalid_request" }
      }), { status: 400, headers: { "Content-Type": "application/json" } });
      return { response: errResp, url: PPLX_SSE_ENDPOINT(), headers: {}, transformedBody: body };
    }

    const pplxBody = buildPplxRequestBody(query, pplxMode, modelPref, followUpUuid);

    const headers = {
      "Content-Type": "application/json",
      Accept: "text/event-stream",
      Origin: "https://www.perplexity.ai",
      Referer: "https://www.perplexity.ai/",
      "User-Agent": PPLX_USER_AGENT,
      "X-App-ApiClient": "default",
      "X-App-ApiVersion": PPLX_API_VERSION
    };

    if (credentials.accessToken) {
      headers["Authorization"] = `Bearer ${credentials.accessToken}`;
    } else if (credentials.apiKey) {
      headers["Cookie"] = buildPerplexitySessionCookie(credentials.apiKey);
    }

    log?.info?.("PPLX-WEB", `Query to ${model} (pref=${modelPref}, mode=${pplxMode}), len=${query.length}`);

    const fetchOptions = { method: "POST", headers, body: JSON.stringify(pplxBody) };

    let response;
    try {
      response = await transport.sendBillable(PPLX_SSE_ENDPOINT(), fetchOptions);
    } catch (err) {
      if (isQuotaDispatchUnavailable(err)) throw err;
      log?.error?.("PPLX-WEB", `Fetch failed: ${err.message || String(err)}`);
      const errResp = new Response(JSON.stringify({
        error: { message: `Perplexity connection failed: ${err.message || String(err)}`, type: "upstream_error" }
      }), { status: 502, headers: { "Content-Type": "application/json" } });
      return { response: errResp, url: PPLX_SSE_ENDPOINT(), headers, transformedBody: pplxBody };
    }

    if (!response.ok) {
      const status = response.status;
      let errMsg = `Perplexity returned HTTP ${status}`;
      if (status === 401 || status === 403) errMsg = "Perplexity auth failed — session cookie may be expired. Re-paste your __Secure-next-auth.session-token (legacy), or your current Perplexity session cookies.";else
      if (status === 429) errMsg = "Perplexity rate limited. Wait a moment and retry.";
      log?.warn?.("PPLX-WEB", errMsg);
      const errResp = new Response(JSON.stringify({
        error: { message: errMsg, type: "upstream_error", code: `HTTP_${status}` }
      }), { status, headers: { "Content-Type": "application/json" } });
      return { response: errResp, url: PPLX_SSE_ENDPOINT(), headers, transformedBody: pplxBody };
    }

    if (!response.body) {
      const errResp = new Response(JSON.stringify({
        error: { message: "Perplexity returned empty response body", type: "upstream_error" }
      }), { status: 502, headers: { "Content-Type": "application/json" } });
      return { response: errResp, url: PPLX_SSE_ENDPOINT(), headers, transformedBody: pplxBody };
    }

    const cid = `chatcmpl-pplx-${crypto.randomUUID().slice(0, 12)}`;
    const created = Math.floor(Date.now() / 1000);

    let finalResponse;
    if (stream) {
      const sseStream = buildStreamingResponse(response.body, model, cid, created, parsed.history, parsed.currentMsg, signal, credentialScope);
      finalResponse = new Response(sseStream, {
        status: 200,
        headers: { ...SSE_HEADERS_NO_BUFFER }
      });
    } else {
      finalResponse = await buildNonStreamingResponse(response.body, model, cid, created, parsed.history, parsed.currentMsg, signal, credentialScope);
    }
    return { response: finalResponse, url: PPLX_SSE_ENDPOINT(), headers, transformedBody: pplxBody, terminalProvenance: "validated" };
  }
}

export { MAX_WORKFLOW_ANSWERS, parseOpenAIMessages, buildQuery, buildPplxRequestBody, formatToolsHint, seedWorkflowAnswer, sessionKey, cleanResponse };

export default PerplexityWebExecutor;
