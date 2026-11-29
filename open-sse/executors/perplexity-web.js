import { createHash } from "node:crypto";
import { BaseExecutor } from "./base.js";
import { createExecutorSender, requestAbortError, withBillableDispatch } from "./sendRequest.js";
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

// Streaming keeps the raw answer and the emitted cleaned text apart. The
// client receives only the new suffix of the stable cleaned text. A trailing
// unfinished citation or tag is held so a delimiter split across chunks is
// not sent and then deleted. The hold is that suffix, not the rest of the
// answer: completed text is not buffered until EOF and is not repeated.
// cleanResponse is unchanged. Citations stay protected inside fenced, inline,
// and <tool> regions. Grok, XML, and response cleanup stay global. Session
// storage still cleans the raw answer once, under the same credential scope.
function indexInCodeSpan(text, index) {
  CODE_SPAN_RE.lastIndex = 0;
  for (const match of text.matchAll(CODE_SPAN_RE)) {
    const start = match.index;
    if (index >= start && index < start + match[0].length) {
      CODE_SPAN_RE.lastIndex = 0;
      return true;
    }
  }
  CODE_SPAN_RE.lastIndex = 0;
  return false;
}

function isUnfinishedXml(suffix) {
  const target = "<?xml";
  if (suffix.length < target.length) return target.startsWith(suffix);
  if (!suffix.startsWith(target)) return false;
  const body = suffix.slice(target.length);
  if (body.includes(">")) return false;
  const question = body.indexOf("?");
  return question === -1 || question === body.length - 1;
}

function responseBoundaryHolds(suffix, keywordLength) {
  if (suffix.length === keywordLength) return true;
  const boundary = suffix[keywordLength];
  const word = (boundary >= "0" && boundary <= "9") ||
    (boundary >= "A" && boundary <= "Z") ||
    (boundary >= "a" && boundary <= "z") ||
    boundary === "_";
  if (word) return false;
  return !suffix.slice(keywordLength).includes(">");
}

// The response keywords are matched case-insensitively, but only the keyword
// itself and the one boundary character behind it decide the match, so the
// comparison inspects that bounded prefix and nothing more. Lowercasing the
// whole remaining suffix made every literal "<" in the answer re-case the rest
// of it, so a text with N of them lowercased O(N^2) characters while the
// answers stayed the same. Bounding the prefix keeps them identical: the
// longest keyword plus its boundary is the only span any of the four checks
// below can read.
function isUnfinishedResponse(suffix) {
  const open = "<response";
  const close = "</response";
  const scanLength = Math.max(open.length, close.length) + 1;
  const lower = suffix.slice(0, scanLength).toLowerCase();
  if (open.startsWith(lower) || close.startsWith(lower)) return true;
  if (lower.startsWith(open) && responseBoundaryHolds(suffix, open.length)) return true;
  if (lower.startsWith(close) && responseBoundaryHolds(suffix, close.length)) return true;
  return false;
}

function isUnfinishedGrok(suffix) {
  const head = "<grok:";
  if (suffix.length < head.length) return head.startsWith(suffix);
  return suffix.startsWith(head);
}

function unfinishedCleanHoldLength(cleaned) {
  let holdStart = cleaned.length;
  const citation = /\[\d*$/.exec(cleaned);
  if (citation && !indexInCodeSpan(cleaned, citation.index)) holdStart = citation.index;
  for (let i = 0; i < cleaned.length; i++) {
    if (cleaned[i] !== "<") continue;
    const suffix = cleaned.slice(i);
    const unfinished = isUnfinishedXml(suffix) || isUnfinishedResponse(suffix) || isUnfinishedGrok(suffix);
    if (!unfinished) continue;
    if (i < holdStart) holdStart = i;
    break;
  }
  return cleaned.length - holdStart;
}

function nextCleanedDelta(raw, emitted, flush) {
  const cleaned = cleanResponse(raw, false);
  const hold = flush ? 0 : unfinishedCleanHoldLength(cleaned);
  const stable = cleaned.slice(0, cleaned.length - hold);
  if (!stable.startsWith(emitted)) return { delta: "", emitted };
  return { delta: stable.slice(emitted.length), emitted: stable };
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
        let emittedCleaned = "";
        let respBackendUuid = null;

        for await (const chunk of extractContent(eventStream, signal)) {
          if (chunk.backendUuid) respBackendUuid = chunk.backendUuid;
          if (chunk.error) {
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
            const flushed = nextCleanedDelta(fullAnswer, emittedCleaned, true);
            emittedCleaned = flushed.emitted;
            if (flushed.delta) {
              controller.enqueue(encoder.encode(sseChunk({
                id: cid, object: "chat.completion.chunk", created, model, system_fingerprint: null,
                choices: [{ index: 0, delta: { content: flushed.delta }, finish_reason: null, logprobs: null }]
              })));
            }
            break;
          }
          let dt = chunk.delta || "";
          if (dt) {
            const raw = isString(chunk.answer) ? chunk.answer : fullAnswer + dt;
            const step = nextCleanedDelta(raw, emittedCleaned, false);
            emittedCleaned = step.emitted;
            dt = step.delta;
            if (dt) {
              controller.enqueue(encoder.encode(sseChunk({
                id: cid, object: "chat.completion.chunk", created, model, system_fingerprint: null,
                choices: [{ index: 0, delta: { content: dt }, finish_reason: null, logprobs: null }]
              })));
            }
          }
          if (chunk.answer) fullAnswer = chunk.answer;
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

export class PerplexityWebExecutor extends BaseExecutor {
  constructor() {
    super("perplexity-web", PROVIDERS["perplexity-web"]);
  }

  async execute(input) {
    if (input.signal?.aborted) throw requestAbortError(input.signal.reason);
    const sender = createExecutorSender(this, input, { observePatchedFetch: false });
    return withBillableDispatch(sender, (billed) => this.runChat(input, sender, billed));
  }

  async runChat({ model, body, stream, credentials, signal, log, proxyOptions = null }, sender, billed) {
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
    if (signal) fetchOptions.signal = signal;

    let response;
    try {
      response = billed(await sender.sendRequest(PPLX_SSE_ENDPOINT(), fetchOptions, proxyOptions));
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
