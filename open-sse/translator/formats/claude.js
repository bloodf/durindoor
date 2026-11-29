// Claude helper functions for translator
import { DEFAULT_THINKING_CLAUDE_SIGNATURE } from "../../config/defaultThinkingSignature.js";
import { ROLE, CLAUDE_BLOCK } from "../schema/index.js";
import { adjustMaxTokens } from "./maxTokens.js";
import { applyCloaking } from "../../utils/claudeCloaking.js";
import { resolveSessionId } from "../../utils/sessionManager.js";
import { isValidClaudeSignature } from "../../utils/claudeSignature.js";
import { PROVIDERS } from "../../providers/index.js";
import { isClaudeModel } from "../../providers/models/helpers.js";
import { getCapabilitiesForModel, isLegacyHaikuModel } from "../../providers/capabilities.js";
import { resolveClaudeCacheTtl, DEFAULT_MAX_TOKENS } from "../../config/runtimeConfig.js";
import { isObject, isRecord, isString, runtimeTypeName } from "../../../src/shared/utils/typeChecks.js";
import { applyAssistantPrefillPolicy } from "../concerns/assistantPrefillPolicy.js";
import { flattenRootCombinators, toClaudeInputSchema } from "../concerns/claudeInputSchema.js";
import { GLM_ANTHROPIC_PROVIDERS, EFFORT_LEVELS, effortToBudget } from "../concerns/thinking.js";

const CACHE_CONTROL_5M = { type: "ephemeral" };
const CACHE_CONTROL_1H = { type: "ephemeral", ttl: "1h" };

/** Remove nameless assistant calls and their corresponding results in encounter order.
 * Other blocks, including custom content and valid calls sharing an ID, survive.
 */
function removeNamelessToolHistory(messages) {
  const pending = new Map();
  const emptied = new Set();
  for (const msg of messages) {
    normalizeMessageContent(msg);
    if (!Array.isArray(msg.content)) continue;
    const previousLength = msg.content.length;
    msg.content = msg.content.filter((block) => {
      if (msg.role === ROLE.ASSISTANT && block?.type === CLAUDE_BLOCK.TOOL_USE) {
        const valid = isString(block.name) && block.name.trim().length > 0;
        if (block.id != null) {
          const queue = pending.get(block.id) || [];
          queue.push(valid);
          pending.set(block.id, queue);
        }
        return valid;
      }
      if (msg.role === ROLE.USER && block?.type === CLAUDE_BLOCK.TOOL_RESULT) {
        const queue = pending.get(block.tool_use_id);
        if (queue?.length) return queue.shift();
      }
      return true;
    });
    if (previousLength && !msg.content.length) emptied.add(msg);
  }
  return messages.filter((msg) => !emptied.has(msg));
}

/** Remove malformed OpenAI calls before name aliasing or orphan-result repair. */
export function removeNamelessOpenAIToolHistory(messages) {
  const pending = new Map();
  const record = (id, valid) => {
    if (id == null) return;
    const queue = pending.get(id) || [];
    queue.push(valid);
    pending.set(id, queue);
  };
  const consume = (id) => {
    const queue = pending.get(id);
    return queue?.length ? queue.shift() : true;
  };
  return messages.filter((msg) => {
    if (msg.role === ROLE.TOOL) return consume(msg.tool_call_id);
    if (msg.role === ROLE.ASSISTANT) {
      let removed = false;
      if (Array.isArray(msg.content)) {
        msg.content = msg.content.filter((block) => {
          if (block?.type !== CLAUDE_BLOCK.TOOL_USE) return true;
          const valid = isString(block.name) && !!block.name.trim();
          if (!valid) removed = true;
          record(block.id, valid);
          return valid;
        });
      }
      if (Array.isArray(msg.tool_calls)) {
        msg.tool_calls = msg.tool_calls.filter((call) => {
          const valid = isString(call?.function?.name) && !!call.function.name.trim();
          if (!valid) removed = true;
          record(call?.id, valid);
          return valid;
        });
      }
      return !removed || !!(msg.content && (!Array.isArray(msg.content) || msg.content.length) || msg.tool_calls?.length || msg.reasoning_content);
    }
    if (msg.role === ROLE.USER && Array.isArray(msg.content)) {
      const length = msg.content.length;
      msg.content = msg.content.filter((block) => block?.type !== CLAUDE_BLOCK.TOOL_RESULT || consume(block.tool_use_id));
      return !length || msg.content.length > 0;
    }
    return true;
  });
}

function lastCacheableToolIndex(tools) {
  for (let i = tools.length - 1; i >= 0; i--) {
    if (tools[i]?.defer_loading !== true) return i;
  }
  return -1;
}

// Passthrough tools skip toClaudeInputSchema, including the `custom` wrapper.
function withFlatInputSchema(tool) {
  const direct = flattenRootCombinators(tool.input_schema);
  if (direct !== tool.input_schema) return { ...tool, input_schema: direct };
  const wrapped = flattenRootCombinators(tool.custom?.input_schema);
  return wrapped === tool.custom?.input_schema ? tool : { ...tool, custom: { ...tool.custom, input_schema: wrapped } };
}

const HOISTABLE_SYSTEM_BLOCKS = new Set([CLAUDE_BLOCK.TEXT]);
// OpenAI "developer" is an instruction turn. Anthropic rejects it in messages[]
// the same way it rejects role "system", so both share this fold/hoist policy.
function isInstructionRole(role) {
  return role === ROLE.SYSTEM || role === ROLE.DEVELOPER;
}
const USER_SYSTEM_FOLDABLE_BLOCKS = new Set([
CLAUDE_BLOCK.TEXT,
CLAUDE_BLOCK.IMAGE,
CLAUDE_BLOCK.DOCUMENT,
CLAUDE_BLOCK.TOOL_RESULT,
CLAUDE_BLOCK.SEARCH_RESULT]
);

// Claude Code asks for a 1h TTL on its message breakpoints. Re-anchoring drops the
// client's markers, so the TTL of the client's last message marker carries over: a 5m
// tail expires during a pause and the whole conversation is cache-written again.
// Read before markers are stripped.
function clientMessageCacheControl(messages) {
  const tail = Array.isArray(messages) ?
  messages.flatMap((msg) => [msg?.content].flat()).findLast((block) => block?.cache_control) :
  null;
  return tail?.cache_control.ttl === "1h" ? CACHE_CONTROL_1H : CACHE_CONTROL_5M;
}

// Keep explicit client 1h markers when the operator selects the default 5m.
function conversationCacheControl(messages, ttl) {
  return resolveClaudeCacheTtl(ttl) === "1h" ? CACHE_CONTROL_1H : clientMessageCacheControl(messages);
}

function raiseConversationCacheTtl(body, ttl) {
  if (resolveClaudeCacheTtl(ttl) !== "1h") return;
  for (const message of body.messages ?? []) {
    if (!Array.isArray(message?.content)) continue;
    for (const block of message.content) {
      if (block?.cache_control) block.cache_control = { ...CACHE_CONTROL_1H };
    }
  }
}

// Put a breakpoint (5m unless the client asked for 1h) on the last cache-eligible block of a message.
// thinking/redacted_thinking blocks do not accept cache_control.
function markLastCacheableBlock(msg, cacheControl) {
  if (!Array.isArray(msg?.content)) return false;
  for (let i = msg.content.length - 1; i >= 0; i--) {
    const block = msg.content[i];
    if (!isObject(block) || block === null) continue;
    if (block.type === CLAUDE_BLOCK.THINKING || block.type === CLAUDE_BLOCK.REDACTED_THINKING) continue;
    block.cache_control = { ...cacheControl };
    return true;
  }
  return false;
}

/**
 * Own each message and its content blocks. A combo shares them with its other
 * targets, and the cache-marker and thinking passes write into blocks. Nested
 * values are not copied: those passes replace them.
 */
function ownContentBlocks(message) {
  const copyBlock = (block) => isRecord(block) ? { ...block } : block;
  if (!isRecord(message)) return message;
  const { content } = message;
  if (Array.isArray(content)) return { ...message, content: content.map(copyBlock) };
  return { ...message, content: copyBlock(content) };
}

/**
 * A lifted instruction turn leaves messages[], so its `output_config` moves to
 * the top-level parameter. An explicit top-level value wins.
 */
function liftOutputConfig(body, message) {
  if (body.output_config == null && isRecord(message.output_config)) {
    body.output_config = message.output_config;
  }
}

/** Wrap a client-supplied single content block without changing its data. */
function normalizeMessageContent(msg) {
  const content = msg?.content;
  if (isObject(content) && content !== null && !Array.isArray(content)) {
    msg.content = [content];
  }
  return msg;
}

/**
 * After a turn is dropped, the user turns on either side become adjacent. Merge them so
 * strict Claude-wire upstreams that require alternating roles accept the history.
 * tool_result blocks stay first, as Anthropic requires.
 */
function mergeAdjacentUserTurns(messages, index) {
  const a = messages[index];
  const b = messages[index + 1];
  if (a?.role !== ROLE.USER || b?.role !== ROLE.USER) return;
  const blocks = (m) => Array.isArray(m.content) ? m.content :
    isString(m.content) && m.content ? [{ type: CLAUDE_BLOCK.TEXT, text: m.content }] : [];
  const all = [...blocks(a), ...blocks(b)];
  const results = all.filter((x) => x?.type === CLAUDE_BLOCK.TOOL_RESULT);
  a.content = [...results, ...all.filter((x) => x?.type !== CLAUDE_BLOCK.TOOL_RESULT)];
  messages.splice(index + 1, 1);
}

// Anthropic rejects cache_control nested inside tool_result.content[]; the
// breakpoint belongs on the tool_result block. Only the first-party Anthropic
// targets are verified to enforce this, so compatible Claude-wire providers
// keep their existing bodies.
const TOOL_RESULT_CACHE_MARKER_TARGETS = new Set(["claude", "anthropic"]);

// Anthropic's own wire. Other Claude-format hosts set their own thinking-history rules.
function enforcesTrailingThinkingRule(provider) {
  return provider === "claude" || provider === "anthropic" || Boolean(provider?.startsWith("anthropic-compatible"));
}

function isThinkingBlock(block) {
  return block?.type === CLAUDE_BLOCK.THINKING || block?.type === CLAUDE_BLOCK.REDACTED_THINKING;
}

/**
 * Anthropic answers 400 "The final block in an assistant message cannot be `thinking`".
 * A past turn like that fails every later request, so trim its trailing thinking and
 * drop it when nothing is left. The latest assistant turn must stay byte-exact.
 */
function dropTrailingHistoricalThinking(messages) {
  const latest = messages.findLastIndex((msg) => msg.role === ROLE.ASSISTANT);
  const result = [];
  let removedAt = -1;
  for (let i = 0; i < messages.length; i++) {
    const msg = messages[i];
    let next = msg;
    if (i !== latest && msg.role === ROLE.ASSISTANT && Array.isArray(msg.content)) {
      const end = msg.content.findLastIndex((block) => !isThinkingBlock(block)) + 1;
      if (end < msg.content.length) {
        if (end === 0) {
          removedAt = result.length;
          continue;
        }
        next = { ...msg, content: msg.content.slice(0, end) };
      }
    }
    result.push(next);
    if (removedAt === result.length - 1) {
      mergeAdjacentUserTurns(result, removedAt - 1);
      removedAt = -1;
    }
  }
  return result;
}

export function normalizesToolResultCacheMarkers(provider) {
  return TOOL_RESULT_CACHE_MARKER_TARGETS.has(provider);
}

function validCacheMarker(value) {
  if (!isObject(value) || value === null || value.type !== "ephemeral") return null;
  if (value.ttl === undefined) return { type: "ephemeral" };
  return value.ttl === "5m" || value.ttl === "1h" ? { type: "ephemeral", ttl: value.ttl } : null;
}

/**
 * Move the first valid nested tool_result.content marker onto the enclosing
 * tool_result and drop every nested marker (malformed ones are never hoisted).
 * An existing parent marker keeps precedence. Parts are copied rather than
 * mutated, so caller-owned blocks stay untouched. Budget enforcement stays with
 * the caller's existing cap/anchor logic.
 */
export function hoistToolResultCacheMarkers(body) {
  if (!Array.isArray(body?.messages)) return body;
  for (const message of body.messages) {
    if (!Array.isArray(message?.content)) continue;
    for (const block of message.content) {
      if (!isObject(block) || block === null || block.type !== CLAUDE_BLOCK.TOOL_RESULT || !Array.isArray(block.content)) continue;
      if (!block.content.some((part) => isObject(part) && part !== null && "cache_control" in part)) continue;
      let hoisted = null;
      block.content = block.content.map((part) => {
        if (!isObject(part) || part === null || !("cache_control" in part)) return part;
        const { cache_control, ...rest } = part;
        hoisted ??= validCacheMarker(cache_control);
        return rest;
      });
      if (hoisted && (block.cache_control === undefined || block.cache_control === null)) block.cache_control = hoisted;
    }
  }
  return body;
}

/** Count request-wide Anthropic cache breakpoints. */
function countCacheControlBlocks(body) {
  let count = 0;
  if (Array.isArray(body?.system)) for (const block of body.system) if (block?.cache_control) count++;
  if (Array.isArray(body?.tools)) for (const tool of body.tools) if (tool?.cache_control) count++;
  if (Array.isArray(body?.messages)) {
    for (const message of body.messages) {
      if (!Array.isArray(message?.content)) continue;
      for (const block of message.content) if (block?.cache_control) count++;
    }
  }
  return count;
}

/** Keep head anchors, then the newest remaining markers, within Anthropic's four-marker limit. */
function capCacheControlBlocks(body) {
  const systemAnchor = Array.isArray(body?.system) ? body.system.at(-1) : null;
  const tools = Array.isArray(body?.tools) ? body.tools : [];
  const toolAnchor = tools[lastCacheableToolIndex(tools)];
  const marked = [];
  if (Array.isArray(body?.system)) for (const block of body.system) if (block?.cache_control) marked.push(block);
  for (const tool of tools) if (tool?.cache_control) marked.push(tool);
  if (Array.isArray(body?.messages)) {
    for (const message of body.messages) {
      if (!Array.isArray(message?.content)) continue;
      for (const block of message.content) if (block?.cache_control) marked.push(block);
    }
  }
  const isHeadAnchor = (block) => block === systemAnchor || block === toolAnchor;
  const headAnchors = marked.filter(isHeadAnchor);
  const remaining = marked.filter((block) => !isHeadAnchor(block));
  const keep = Math.max(0, 4 - headAnchors.length);
  for (const block of remaining.slice(0, Math.max(0, remaining.length - keep))) delete block.cache_control;
}
/**
 * Anthropic rejects a 1h breakpoint after a 5m one in prefix order (tools, system,
 * messages). The newest 1h marker is a client 1h request (#5860: the newest client
 * marker sets the TTL; #5037: 5m unless the client asked), and it already covers
 * every earlier prefix, so earlier 5m markers are raised to 1h. Markers after the
 * last 1h stay as they are.
 */
function enforceCacheTtlOrder(body) {
  const marked = [
  ...(Array.isArray(body?.tools) ? body.tools : []),
  ...(Array.isArray(body?.system) ? body.system : []),
  ...(Array.isArray(body?.messages) ? body.messages.flatMap((m) => Array.isArray(m?.content) ? m.content : []) : [])].
  filter((block) => block?.cache_control);
  const lastHour = marked.findLastIndex((block) => block.cache_control.ttl === "1h");
  for (const block of marked.slice(0, Math.max(0, lastHour))) {
    if (block.cache_control.ttl !== "1h") block.cache_control = { ...CACHE_CONTROL_1H };
  }
}
// Re-anchor cache breakpoints on a Claude passthrough body after transformations.
export function anchorClaudeCache(body, provider = null, { messageCacheTtl } = {}) {
  if (!body || !isObject(body)) return body;
  if (normalizesToolResultCacheMarkers(provider)) hoistToolResultCacheMarkers(body);
  const messageCacheControl = conversationCacheControl(body.messages, messageCacheTtl);
  if (Array.isArray(body.messages)) {
    for (const msg of body.messages) {
      delete msg.cache_control;
      if (isString(msg.content)) {
        msg.content = msg.content ? [{ type: CLAUDE_BLOCK.TEXT, text: msg.content }] : [];
      }
      normalizeMessageContent(msg);
      if (!Array.isArray(msg.content)) continue;
      for (const block of msg.content) {
        if (block?.type === CLAUDE_BLOCK.THINKING || block?.type === CLAUDE_BLOCK.REDACTED_THINKING) {
          delete block.cache_control;
        }
      }
    }
  }
  // defer_loading and cache_control are mutually exclusive in Anthropic's API.
  if (Array.isArray(body.tools)) {
    for (const tool of body.tools) if (tool?.defer_loading === true) delete tool.cache_control;
  }

  if (Array.isArray(body.system)) {
    const last = body.system.length - 1;
    body.system.forEach((block, i) => {
      if (!isObject(block) || block === null) return;
      if (i === last) block.cache_control = { ...CACHE_CONTROL_1H };else
      delete block.cache_control;
    });
  }

  if (Array.isArray(body.tools)) {
    const last = lastCacheableToolIndex(body.tools);
    body.tools.forEach((tool, i) => {
      if (i === last) tool.cache_control = { ...CACHE_CONTROL_1H };else
      delete tool.cache_control;
    });
  }
  // Preserve re-anchored system/tool precedence and newest valid client markers
  // when the request already fills Anthropic's four-breakpoint budget.
  if (countCacheControlBlocks(body) >= 4) {
    capCacheControlBlocks(body);
    raiseConversationCacheTtl(body, messageCacheTtl);
    enforceCacheTtlOrder(body);
    return body;
  }
  if (Array.isArray(body.messages)) {
    let anchored = null;
    for (let i = body.messages.length - 1; i >= 0; i--) {
      const msg = body.messages[i];
      if (!Array.isArray(msg.content)) continue;
      for (const block of msg.content) {if (block && isObject(block)) delete block.cache_control;}
      if (anchored || msg.role !== ROLE.ASSISTANT) continue;
      anchored = markLastCacheableBlock(msg, messageCacheControl);
    }
    if (!anchored) {
      for (let i = body.messages.length - 1; i >= 0 && !anchored; i--) {
        anchored = markLastCacheableBlock(body.messages[i], messageCacheControl);
      }
    }
  }
  enforceCacheTtlOrder(body);
  return body;
}

// Check if message has valid non-empty content
export function hasValidContent(msg) {
  if (isObject(msg.content) && msg.content !== null && !Array.isArray(msg.content)) {
    const block = msg.content;
    return !!(block.type === CLAUDE_BLOCK.TEXT && block.text?.trim() ||
    block.type === CLAUDE_BLOCK.TOOL_USE ||
    block.type === CLAUDE_BLOCK.TOOL_RESULT ||
    block.type === CLAUDE_BLOCK.SERVER_TOOL_USE && !hasForeignClaudeServerToolId(block) ||
    block.type === CLAUDE_BLOCK.WEB_SEARCH_TOOL_RESULT ||
    block.type === CLAUDE_BLOCK.IMAGE ||
    block.type === CLAUDE_BLOCK.DOCUMENT ||
    block.type === CLAUDE_BLOCK.THINKING ||
    block.type === CLAUDE_BLOCK.REDACTED_THINKING ||
    // decolua/9router#4323: keep container_upload alive on Claude→Claude
    // passthrough instead of dropping the message as empty.
    block.type === CLAUDE_BLOCK.CONTAINER_UPLOAD);
  }
  if (isString(msg.content) && msg.content.trim()) return true;
  if (Array.isArray(msg.content)) {
    return msg.content.some((block) =>
    block.type === CLAUDE_BLOCK.TEXT && block.text?.trim() ||
    block.type === CLAUDE_BLOCK.TOOL_USE ||
    block.type === CLAUDE_BLOCK.TOOL_RESULT ||
    block.type === CLAUDE_BLOCK.SERVER_TOOL_USE && !hasForeignClaudeServerToolId(block) ||
    block.type === CLAUDE_BLOCK.WEB_SEARCH_TOOL_RESULT ||
    block.type === CLAUDE_BLOCK.IMAGE ||
    block.type === CLAUDE_BLOCK.DOCUMENT ||
    block.type === CLAUDE_BLOCK.THINKING ||
    block.type === CLAUDE_BLOCK.REDACTED_THINKING ||
    block.type === CLAUDE_BLOCK.CONTAINER_UPLOAD
    );
  }
  return false;
}

// Fix tool_use/tool_result ordering for Claude API
// 1. Assistant message with tool_use: remove text AFTER tool_use (Claude doesn't allow)
// 2. Merge consecutive same-role messages
export function fixToolUseOrdering(messages) {
  if (messages.length <= 1) return messages;

  // Pass 1: Fix assistant messages with tool_use - remove text after tool_use
  for (const msg of messages) {
    if (msg.role === ROLE.ASSISTANT && Array.isArray(msg.content)) {
      const hasToolUse = msg.content.some((b) => b.type === CLAUDE_BLOCK.TOOL_USE);
      if (hasToolUse) {
        // Keep only: thinking blocks + tool_use blocks (remove text blocks after tool_use)
        const newContent = [];
        let foundToolUse = false;

        for (const block of msg.content) {
          if (block.type === CLAUDE_BLOCK.TOOL_USE) {
            foundToolUse = true;
            newContent.push(block);
          } else if (block.type === CLAUDE_BLOCK.THINKING || block.type === CLAUDE_BLOCK.REDACTED_THINKING) {
            newContent.push(block);
          } else if (!foundToolUse) {
            // Keep text blocks BEFORE tool_use
            newContent.push(block);
          }
          // Skip text blocks AFTER tool_use
        }

        msg.content = newContent;
      }
    }
  }

  // Pass 2: Merge consecutive same-role messages
  const merged = [];

  for (const msg of messages) {
    const last = merged[merged.length - 1];

    if (last && last.role === msg.role) {
      // Merge content arrays
      const lastContent = Array.isArray(last.content) ? last.content : [{ type: CLAUDE_BLOCK.TEXT, text: last.content }];
      const msgContent = Array.isArray(msg.content) ? msg.content : [{ type: CLAUDE_BLOCK.TEXT, text: msg.content }];

      // Put tool_result first, then other content
      const toolResults = [...lastContent.filter((b) => b.type === CLAUDE_BLOCK.TOOL_RESULT), ...msgContent.filter((b) => b.type === CLAUDE_BLOCK.TOOL_RESULT)];
      const otherContent = [...lastContent.filter((b) => b.type !== CLAUDE_BLOCK.TOOL_RESULT), ...msgContent.filter((b) => b.type !== CLAUDE_BLOCK.TOOL_RESULT)];

      last.content = [...toolResults, ...otherContent];
    } else {
      // Ensure content is array
      const content = Array.isArray(msg.content) ? msg.content : [{ type: CLAUDE_BLOCK.TEXT, text: msg.content }];
      merged.push({ role: msg.role, content: [...content] });
    }
  }

  // Pass 3: Claude accepts a tool_result only for a tool_use in the IMMEDIATELY
  // previous assistant message. Compacted cross-model history can retain an
  // output after dropping its call; keep that output as user text instead of
  // sending an invalid structured reference or discarding useful context (#2663).
  for (let i = 0; i < merged.length; i++) {
    const msg = merged[i];
    if (msg.role !== ROLE.USER || !Array.isArray(msg.content)) continue;

    const previous = merged[i - 1];
    const regularToolIds = new Set();
    const serverToolIds = new Set();
    if (previous?.role === ROLE.ASSISTANT && Array.isArray(previous.content)) {
      for (const block of previous.content) {
        if (!block.id) continue;
        if (block.type === CLAUDE_BLOCK.TOOL_USE) regularToolIds.add(block.id);
        if (block.type === CLAUDE_BLOCK.SERVER_TOOL_USE) serverToolIds.add(block.id);
      }
    }
    const pairedById = new Map();
    const otherContent = [];

    for (const block of msg.content) {
      if (block.type === CLAUDE_BLOCK.WEB_SEARCH_TOOL_RESULT) {
        if (serverToolIds.has(block.tool_use_id)) otherContent.push(block);
        else otherContent.push(demoteUnpairedToolResult(block));
        continue;
      }
      if (block.type !== CLAUDE_BLOCK.TOOL_RESULT) {
        otherContent.push(block);
        continue;
      }
      if (serverToolIds.has(block.tool_use_id)) {
        otherContent.push(block);
        continue;
      }
      if (regularToolIds.has(block.tool_use_id) && !pairedById.has(block.tool_use_id)) {
        pairedById.set(block.tool_use_id, block);
        continue;
      }
      otherContent.push(demoteUnpairedToolResult(block));
    }

    if (pairedById.size === 0 && !msg.content.some((block) =>
      block.type === CLAUDE_BLOCK.TOOL_RESULT || block.type === CLAUDE_BLOCK.WEB_SEARCH_TOOL_RESULT
    )) continue;
    const pairedResults = [...regularToolIds].map((id) =>
    pairedById.get(id) || { type: CLAUDE_BLOCK.TOOL_RESULT, tool_use_id: id, content: "" }
    );
    msg.content = [...pairedResults, ...otherContent];
  }

  return merged;
}

function demoteUnpairedToolResult(block) {
  let serialized;
  try {
    serialized = isString(block.content) ? block.content : JSON.stringify(block.content ?? "");
  } catch {
    serialized = String(block.content ?? "");
  }
  const text = {
    type: CLAUDE_BLOCK.TEXT,
    text: `[Unpaired tool result ${block.tool_use_id || "unknown"}]\n${serialized ?? ""}`
  };
  if (block.cache_control) text.cache_control = block.cache_control;
  return text;
}

// Adaptive-thinking models (Fable/Mythos) do not support unsigned or default-
// signature historical thinking blocks and must never receive synthetic placeholders.
function isAdaptiveThinkingModel(model) {
  return /claude-(fable|mythos)/i.test(model || "");
}

const CLAUDE_PROVIDER_MODEL_PREFIXES = ["cc/", "claude/"];

/**
 * Strip routing-only Claude provider prefixes from nested server-tool models
 * while preserving every other tool field for Anthropic dispatch.
 */
function normalizeClaudeServerToolModels(tools) {
  if (!Array.isArray(tools)) return;

  for (const tool of tools) {
    if (!tool || !isObject(tool) || !isString(tool.model)) continue;
    const prefix = CLAUDE_PROVIDER_MODEL_PREFIXES.find((candidate) => tool.model.startsWith(candidate));
    if (prefix) tool.model = tool.model.slice(prefix.length);
  }
}

function handlesThinkingBlocks(provider) {
  return provider === "claude" || provider?.startsWith("anthropic-compatible") || provider === "deepseek";
}

function buildThinkingPlaceholder(provider) {
  const block = {
    type: CLAUDE_BLOCK.THINKING,
    thinking: "."
  };

  // DeepSeek's Anthropic-compatible endpoint requires a thinking block in
  // thinking mode, but it does not need Anthropic's signed-thinking fallback.
  if (provider !== "deepseek") {
    block.signature = DEFAULT_THINKING_CLAUDE_SIGNATURE;
  }

  return block;
}

/** Room kept for the answer above a derived thinking budget, as in the reconcile step below. */
const GLM_THINKING_RESPONSE_ROOM = 1024;

/**
 * Z.ai's Anthropic endpoint rejects an enabled thinking block that has no
 * budget_tokens (HTTP 400 "missing field budget_tokens") or one below the
 * lowest level budget. A valid explicit budget is kept. A missing or too-small
 * one comes from the local level map: the effort already on the wire, else
 * medium. A derived budget is clamped to the model's thinkingRange and to
 * max_tokens minus answer room; when max_tokens cannot hold the floor, thinking
 * is dropped instead of sending an invalid request. An explicit budget that
 * does not fit max_tokens is left to the raise-then-fit step in
 * reconcileClaudeThinkingBudget. Adaptive, disabled and absent thinking are untouched.
 */
function ensureGlmAnthropicThinkingBudget(body, provider) {
  const thinking = body.thinking;
  if (!isObject(thinking) || thinking.type !== "enabled") return;
  const range = getCapabilitiesForModel(provider, body.model).thinkingRange;
  const floor = Math.max(effortToBudget("low"), range?.min ?? 0);
  const explicit = Number(thinking.budget_tokens);
  if (Number.isFinite(explicit) && explicit >= floor) return;
  if (Number.isFinite(explicit) && explicit > 0) {
    thinking.budget_tokens = floor;
    return;
  }
  const effort = String(body.reasoning_effort ?? "").toLowerCase();
  let budget = effortToBudget(EFFORT_LEVELS.includes(effort) ? effort : "medium");
  if (range?.max != null && budget > range.max) budget = range.max;
  const maxTokens = Number(body.max_tokens);
  if (Number.isFinite(maxTokens) && maxTokens > 0) {
    budget = Math.min(budget, Math.floor(maxTokens) - GLM_THINKING_RESPONSE_ROOM);
  }
  if (budget < floor) {
    delete body.thinking;
    return;
  }
  body.thinking = { ...thinking, budget_tokens: budget };
}

/**
 * Keep Anthropic's strict token contract valid after unified thinking has
 * applied a budget. Shared by translated requests and native Claude
 * passthrough so neither path can send `budget_tokens >= max_tokens`.
 */
export function reconcileClaudeThinkingBudget(body, provider = "claude", customMaxOutput = null) {
  if (!body || !isObject(body)) return body;
  const glmAnthropic = GLM_ANTHROPIC_PROVIDERS.has(provider);
  if (!body.max_tokens && !glmAnthropic) return body;

  // Custom-model maxOutput overrides the static catalog ceiling; the thinking
  // budget is then fitted inside the already-clamped cap.
  const ceiling = (Number.isFinite(customMaxOutput) && customMaxOutput > 0 ? customMaxOutput : null) ?? (
  getCapabilitiesForModel(provider, body.model).maxOutput || DEFAULT_MAX_TOKENS);
  if (body.max_tokens > ceiling) body.max_tokens = ceiling;
  if (glmAnthropic) ensureGlmAnthropicThinkingBudget(body, provider);
  if (!body.max_tokens) return body;

  if (
  body.thinking?.type === "enabled" &&
  body.thinking.budget_tokens &&
  body.thinking.budget_tokens >= body.max_tokens)
  {
    body.max_tokens = Math.min(body.thinking.budget_tokens + 1024, ceiling);
    if (body.thinking.budget_tokens >= body.max_tokens) {
      // Anthropic requires budget_tokens strictly below max_tokens. The 1024
      // floor assumes a roomy ceiling; a small custom maxOutput may not fit
      // it, so fall back to leaving at least 1 output token, and disable
      // thinking entirely when even that can't fit.
      const fitted = Math.min(Math.max(1024, body.max_tokens - 1024), body.max_tokens - 1);
      if (fitted >= 1) {
        body.thinking.budget_tokens = fitted;
      } else {
        delete body.thinking;
      }
    }
  }

  return body;
}
const CLAUDE_SERVER_TOOL_USE_ID = /^srvtoolu_[a-zA-Z0-9_]+$/;

// Anthropic server_tool_use only; ordinary tool_use IDs must never use this predicate.
function hasForeignClaudeServerToolId(block) {
  return block?.type === CLAUDE_BLOCK.SERVER_TOOL_USE &&
  (!isString(block.id) || !CLAUDE_SERVER_TOOL_USE_ID.test(block.id));
}

function serverToolIdKey(id) {
  if (id === null) return "null";
  return isObject(id) ? "object" : `${runtimeTypeName(id)}:${String(id)}`;
}

// Anthropic accepts only "auto" and "none" while thinking is on; these two
// prefill the assistant turn and are rejected.
const FORCED_TOOL_CHOICE_TYPES = new Set(["any", "tool"]);

/**
 * Drop a forced tool choice that Anthropic rejects while thinking is on:
 *
 *   tool_choice: type "tool" and "any" are not supported for this model.
 *
 * A forced choice prefills the assistant turn, which cannot coexist with the
 * thinking/tool-use response format; only "auto" and "none" are accepted.
 *
 * Two ways a request qualifies, and the second is the one that bit us:
 *
 * 1. The body asks for thinking — "enabled" (explicit budget) or "adaptive"
 *    (effort-driven). MUST be evaluated after thinking is finalized, since an
 *    adaptive request downgraded to "enabled" still conflicts.
 *
 * 2. The MODEL always thinks. Fable 5.1 is `thinkingCanDisable: false`, so the
 *    server reasons regardless of what the body says — a request with no
 *    `thinking` field at all is still refused. Checking only the body misses
 *    every OpenAI-format client, because translation emits no thinking key.
 *
 * "auto" is weaker than "any" — the model may answer without calling a tool —
 * but it is the documented substitute, and a soft tool call beats a hard 400.
 * For a model that cannot stop thinking there is no other option.
 * `disable_parallel_tool_use` is preserved so a caller that asked for a single
 * tool call still gets at most one.
 */
export function enforceClaudeToolChoiceThinking(body, model = "", provider = "claude") {
  if (!body || !isObject(body)) return body;
  if (!FORCED_TOOL_CHOICE_TYPES.has(body.tool_choice?.type)) return body;

  const requested = body.thinking?.type;
  const bodyThinks = requested === "enabled" || requested === "adaptive";
  const modelAlwaysThinks = model
    ? getCapabilitiesForModel(provider, model).thinkingCanDisable === false
    : false;
  if (!bodyThinks && !modelAlwaysThinks) return body;

  const { type: _forced, name: _name, ...rest } = body.tool_choice;
  body.tool_choice = { ...rest, type: "auto" };
  return body;
}

// Console API keys answer Claude Code's identity system text with a misleading
// 400 "credit balance is too low" (the identity is subscription-only). Native
// passthrough forwards Claude Code / Claude Desktop (Cowork) bodies untouched, and
// they lead the system prompt with these blocks, so drop them for API-key targets.
const CLAUDE_CODE_IDENTITY = /^(You are Claude Code|You are a Claude agent, built on Anthropic's Claude Agent SDK|x-anthropic-billing-header:)/;

export function dropClaudeCodeIdentitySystem(body) {
  if (!body || !isObject(body) || !body.system) return body;
  const isIdentity = (t) => isString(t) && CLAUDE_CODE_IDENTITY.test(t.trim());
  if (isString(body.system)) {
    const rest = body.system.split("\n").filter((line) => !isIdentity(line)).join("\n").trim();
    if (rest) body.system = rest; else delete body.system;
  } else if (Array.isArray(body.system)) {
    const blocks = [];
    for (const block of body.system) {
      if (!isIdentity(block?.text)) {
        blocks.push(block);
        continue;
      }
      // A client may send the identity line and its own instructions in one block: drop only the
      // leading identity line(s) and keep the rest.
      const lines = block.text.split("\n");
      let start = 0;
      while (start < lines.length && (isIdentity(lines[start]) || lines[start].trim() === "")) start += 1;
      const rest = lines.slice(start).join("\n").trim();
      if (rest) blocks.push({ ...block, text: rest });
    }
    body.system = blocks;
    if (body.system.length === 0) delete body.system;
  }
  return body;
}

// Normalize a native Claude passthrough body to match Anthropic Messages API spec.
// Newer Cowork/Claude Code clients emit beta-only shapes that OAuth endpoints reject:
// 1. thinking.type "adaptive" → unsupported on older/unversioned Haiku
// 2. output_config.effort → unsupported on older/unversioned Haiku
// 3. role "system" and "developer" messages → only top-level system is allowed
// 4. server_tool_use blocks carrying foreign IDs → rejected outright
// 5. forced tool_choice while thinking is on → rejected by every thinking model
export function normalizeClaudePassthrough(body, model = "", provider = "claude", customMaxOutput = null, options = null) {
  if (!body || !isObject(body)) return body;

  // 1. Downgrade adaptive thinking for models that don't support it
  if (body.thinking?.type === "adaptive" && isLegacyHaikuModel(model)) {
    body.thinking = { type: "enabled", budget_tokens: 10000 };
  }

  // 2. Strip effort param for models that don't support it (keep other output_config fields)
  // Copy-on-write: output_config is shared with the other targets of a combo (the per-target body
  // copy is shallow), so deleting in place would also remove the client's effort from the next one.
  if (isLegacyHaikuModel(model) && body.output_config?.effort != null) {
    const { effort: _effort, ...rest } = body.output_config;
    if (Object.keys(rest).length === 0) delete body.output_config;
    else body.output_config = rest;
  }

  // 2b. Forced tool choice conflicts with thinking — either the body's, or a
  // model that always thinks. Runs after the adaptive downgrade above so it
  // sees the thinking state actually being sent.
  enforceClaudeToolChoiceThinking(body, model, provider);

  // Normalize non-standard single-block content before system folding and all
  // block-oriented validation so no meaningful turn is discarded.
  const originalLastRole = options?.clientLastRole ?? (Array.isArray(body.messages) ? body.messages[body.messages.length - 1]?.role : undefined);
  if (Array.isArray(body.messages)) {
    body.messages = removeNamelessToolHistory(body.messages);
  }

  if (Array.isArray(body.messages)) {
    const messages = [];
    const buffered = [];
    const foldSystemTurns = options?.foldSystemTurns === true;
    for (const msg of body.messages) {
      if (isInstructionRole(msg.role)) {
        const blocks = Array.isArray(msg.content) ?
        msg.content :
        isString(msg.content) && msg.content ?
        [{ type: CLAUDE_BLOCK.TEXT, text: msg.content }] :
        [];
        if (!foldSystemTurns) {
          messages.push(msg);
          continue;
        }
        buffered.push(...blocks.filter((block) => USER_SYSTEM_FOLDABLE_BLOCKS.has(block?.type)));
        liftOutputConfig(body, msg);
        continue;
      }
      if (foldSystemTurns && buffered.length && msg.role === ROLE.USER) {
        const existing = Array.isArray(msg.content) ?
        msg.content :
        isString(msg.content) && msg.content ?
        [{ type: CLAUDE_BLOCK.TEXT, text: msg.content }] :
        [];
        msg.content = [...existing, ...buffered];
        buffered.length = 0;
      }
      messages.push(msg);
    }
    if (!foldSystemTurns) {
      for (const message of messages) {
        if (isInstructionRole(message.role)) liftOutputConfig(body, message);
      }
      const hoisted = messages.
      filter((m) => isInstructionRole(m.role)).
      flatMap((m) => Array.isArray(m.content) ?
      m.content :
      isString(m.content) && m.content ?
      [{ type: CLAUDE_BLOCK.TEXT, text: m.content }] :
      []).
      filter((block) => HOISTABLE_SYSTEM_BLOCKS.has(block?.type));
      body.messages = messages.filter((m) => !isInstructionRole(m.role));
      if (hoisted.length) {
        const existing = Array.isArray(body.system) ?
        body.system :
        isString(body.system) && body.system ?
        [{ type: CLAUDE_BLOCK.TEXT, text: body.system }] :
        [];
        body.system = [...existing, ...hoisted];
      }
    } else {
      // Never fold trailing system content backward into a completed user turn.
      // Its cache marker still states the client's TTL (1h wins), so that alone
      // moves to the last user turn for anchorClaudeCache to read.
      const markers = buffered.map((block) => validCacheMarker(block?.cache_control)).filter(Boolean);
      const marker = markers.find((entry) => entry.ttl === "1h") ?? markers.at(-1);
      const lastUser = marker ? messages.findLast((m) => m.role === ROLE.USER && (Array.isArray(m.content) || isString(m.content) && m.content)) : null;
      if (lastUser) {
        const content = isString(lastUser.content) ? [{ type: CLAUDE_BLOCK.TEXT, text: lastUser.content }] : lastUser.content;
        const tail = content.at(-1);
        if (tail && !tail.cache_control) lastUser.content = [...content.slice(0, -1), { ...tail, cache_control: marker }];
      }
      body.messages = messages;
    }
  }
  normalizeClaudeServerToolModels(body.tools);

  // 3. Drop thinking blocks whose signature is not Claude's (combo mixes models,
  // so foreign signatures leak into history and Anthropic rejects them). Drop
  // foreign server-tool references in the same pass and preserve their results
  // below as ordinary text.
  // Fable/Mythos also reject unsigned/default-placeholder history and never get
  // synthetic placeholders.
  // Claude's prior reasoning stays with Claude targets: passthrough also serves
  // Claude-format providers running other models (decolua/9router#5129).
  const dropsClaudeThinking = Boolean(model) && !isClaudeModel(model) &&
  provider !== "ollama" && provider !== "ollama-local" &&
  !PROVIDERS[provider]?.quirks?.preserveNativeClaudeThinking;
  const thinkingEnabled = body.thinking?.type === "enabled";
  const removedServerToolIds = new Set();
  const emptiedByServerToolFilter = new Set();
  const emptiedByBlankThinking = new Set();
  if (Array.isArray(body.messages)) {
    for (const msg of body.messages) {
      if (msg.role !== ROLE.ASSISTANT || !Array.isArray(msg.content)) continue;
      let hasToolUse = false;
      let hasKeptThinking = false;
      let removedServerTool = false;
      let removedBlankThinking = false;
      const kept = [];
      for (const block of msg.content) {
        // Opaque redacted data has no readable-thinking signature to validate.
        if (block.type === CLAUDE_BLOCK.REDACTED_THINKING && (provider === "claude" || provider?.startsWith("anthropic-compatible"))) {
          hasKeptThinking = true;
          kept.push(block);
          continue;
        }
        // Anthropic rejects a thinking block with no visible text (400 "each thinking block must
        // contain non-whitespace thinking"), even with a valid signature, and a replayed one
        // would 400 every later turn. Redacted blocks carry `data`, not text, and are exempt.
        if (block.type === CLAUDE_BLOCK.THINKING && !String(block.thinking ?? "").trim()) {
          removedBlankThinking = true;
          continue;
        }
        if (block.type === CLAUDE_BLOCK.THINKING && dropsClaudeThinking &&
        block.signature !== DEFAULT_THINKING_CLAUDE_SIGNATURE && isValidClaudeSignature(block.signature)) {
          // Shares the cleanup below: a turn left empty by this removal is dropped.
          removedBlankThinking = true;
          continue;
        }
        if (block.type === CLAUDE_BLOCK.THINKING || block.type === CLAUDE_BLOCK.REDACTED_THINKING) {
          const isAdaptiveModel = isAdaptiveThinkingModel(model);
          const isPlaceholder = block.signature === DEFAULT_THINKING_CLAUDE_SIGNATURE;
          const valid = isValidClaudeSignature(block.signature) && !isPlaceholder;
          if (isAdaptiveModel) {
            if (valid) {
              hasKeptThinking = true;
              kept.push(block);
            }
          } else if (provider !== "claude" || isValidClaudeSignature(block.signature)) {
            hasKeptThinking = true;
            kept.push(block);
          }
          continue;
        }
        if (hasForeignClaudeServerToolId(block)) {
          removedServerToolIds.add(serverToolIdKey(block.id));
          removedServerTool = true;
          continue;
        }
        if (block.type === CLAUDE_BLOCK.TOOL_USE) hasToolUse = true;
        kept.push(block);
      }
      msg.content = kept;
      if (removedServerTool && kept.length === 0) emptiedByServerToolFilter.add(msg);
      if (removedBlankThinking && kept.length === 0) emptiedByBlankThinking.add(msg);
      if (thinkingEnabled && !hasKeptThinking && hasToolUse && !isAdaptiveThinkingModel(model)) {
        msg.content.unshift(buildThinkingPlaceholder("claude"));
      }
    }

    // A mid-history turn that held only blank thinking would otherwise go out as `content: []`
    // (Anthropic 400s on empty content); drop it like the translated path does.
    if (emptiedByBlankThinking.size > 0) {
      body.messages = body.messages.filter((msg) => !emptiedByBlankThinking.has(msg));
    }

    if (removedServerToolIds.size > 0) {
      for (const msg of body.messages) {
        if (!Array.isArray(msg.content)) continue;
        msg.content = msg.content.map((block) =>
        (block?.type === CLAUDE_BLOCK.TOOL_RESULT || block?.type === CLAUDE_BLOCK.WEB_SEARCH_TOOL_RESULT) &&
        removedServerToolIds.has(serverToolIdKey(block.tool_use_id)) ?
        demoteUnpairedToolResult(block) :
        block
        );
      }
      body.messages = body.messages.filter((msg) => !emptiedByServerToolFilter.has(msg));
    }

    // After the filters above: removing a block can leave thinking last.
    if (enforcesTrailingThinkingRule(provider)) body.messages = dropTrailingHistoricalThinking(body.messages);
  }

  reconcileClaudeThinkingBudget(body, provider, customMaxOutput);
  // The passthrough path does not run prepareClaudeRequest's empty-message filter.
  // Drop only a trailing empty user turn before restoring client intent; leave
  // nonempty and tool-result turns untouched.
  if (body.messages?.at(-1)?.role === ROLE.USER && !hasValidContent(body.messages.at(-1))) {
    body.messages.pop();
  }
  body.messages = ensureTrailingUserTurn(body.messages, originalLastRole);
  applyAssistantPrefillPolicy(body, options?.rawHeaders);
  return body;
}

// Cleanup passes delete emptied messages, so an emptied trailing user turn can
// leave the previous assistant turn last (Anthropic: "does not support assistant
// message prefill"). Restore a user turn only when the client did not itself end
// on assistant; real prefill (client's last role assistant) is left alone.
const TRAILING_USER_PLACEHOLDER = "Continue.";

export function ensureTrailingUserTurn(messages, originalLastRole) {
  if (!Array.isArray(messages) || originalLastRole !== ROLE.USER) return messages;
  const last = messages[messages.length - 1];
  if (last?.role !== ROLE.ASSISTANT) return messages;
  // Leave trailing tool_use / empty assistants to applyAssistantPrefillPolicy:
  // it synthesizes tool results, drops empty turns, and preserves opaque turns.
  const c = last.content;
  if (!hasValidContent(last) || (Array.isArray(c) && c.some((b) => b?.type === CLAUDE_BLOCK.TOOL_USE))) return messages;
  return [...messages, { role: ROLE.USER, content: [{ type: CLAUDE_BLOCK.TEXT, text: TRAILING_USER_PLACEHOLDER }] }];
}

// Prepare request for Claude format endpoints
// - Cleanup cache_control
// - Filter empty messages
// - Add thinking block for Anthropic endpoint (provider === "claude")
// - Fix tool_use/tool_result ordering
// - Apply cloaking (billing header + fake user ID) for OAuth tokens
export function prepareClaudeRequest(body, provider = null, apiKey = null, connectionId = null, rawHeaders = null, sessionId = null, customMaxOutput = null, clientLastRole = null, preserveResponseCache = false, { messageCacheTtl } = {}) {
  // Anthropic API keys reject the subscription-only Claude Code identity.
  // Remove only leading identity blocks or lines, preserving user instructions.
  if (provider === "anthropic" && body.system) {
    const isIdentity = (text) => isString(text) && /^(You are Claude Code|You are a Claude agent, built on Anthropic's Claude Agent SDK|x-anthropic-billing-header:)/.test(text.trim());
    if (isString(body.system)) {
      const lines = body.system.split("\n");
      while (lines.length && isIdentity(lines[0])) lines.shift();
      if (lines.length) body.system = lines.join("\n"); else delete body.system;
    } else if (Array.isArray(body.system)) {
      body.system = [...body.system];
      while (body.system.length && isIdentity(body.system[0]?.text)) body.system.shift();
      if (!body.system.length) delete body.system;
    }
  }
  const dropsClaudeCacheControl = PROVIDERS[provider]?.quirks?.dropClaudeCacheControl ||
  provider === "ollama" ||
  provider === "ollama-local";
  const allowCacheControl = !dropsClaudeCacheControl;
  // Most MiniMax Claude-compatible models reject Anthropic output_config, but
  // M3.1 accepts its native effort and JSON schema format.
  const preserveOutputConfig = PROVIDERS[provider]?.quirks?.preserveOutputConfigModels?.includes(body.model);
  if (PROVIDERS[provider]?.quirks?.dropOutputConfig && !preserveOutputConfig) {
    delete body.output_config;
  }

  reconcileClaudeThinkingBudget(body, provider, customMaxOutput);

  // 1. System: remove all cache_control, add only to last block with ttl 1h
  if (body.system && Array.isArray(body.system)) {
    body.system = body.system.map((block, i) => {
      const { cache_control, ...rest } = block;
      if (allowCacheControl && i === body.system.length - 1) {
        return { ...rest, cache_control: { type: "ephemeral", ttl: "1h" } };
      }
      return rest;
    });
  }

  // 2. Messages: process in optimized passes
  if (body.messages && Array.isArray(body.messages)) {
    const clientRole = clientLastRole ?? body.messages.at(-1)?.role;
    body.messages = removeNamelessToolHistory(body.messages.map(ownContentBlocks));
    // Before pass 1 so a hoisted marker obeys the same message-marker policy as any other.
    if (normalizesToolResultCacheMarkers(provider)) hoistToolResultCacheMarkers(body);
    // Preserved client markers keep their own order, so a 1h breakpoint is not
    // added behind them: Anthropic rejects 1h after 5m.
    const messageCacheControl = preserveResponseCache && resolveClaudeCacheTtl(messageCacheTtl) !== "1h" ? CACHE_CONTROL_5M : conversationCacheControl(body.messages, messageCacheTtl);
    const len = body.messages.length;
    const originalLastRole = clientRole;
    let filtered = [];

    // Pass 1: remove cache_control + filter empty messages
    for (let i = 0; i < len; i++) {
      const msg = body.messages[i];
      normalizeMessageContent(msg);

      // Remove cache_control from content blocks
      if (!preserveResponseCache && Array.isArray(msg.content)) {
        for (const block of msg.content) {
          delete block.cache_control;
        }
      }

      // Keep final assistant even if empty, otherwise check valid content
      const isFinalAssistant = i === len - 1 && msg.role === ROLE.ASSISTANT;
      if (isFinalAssistant || hasValidContent(msg)) {
        filtered.push(msg);
      }
    }

    // Pass 1.5: Fix tool_use/tool_result ordering
    // Each tool_use must have tool_result in the NEXT message (not same message with other content)
    filtered = fixToolUseOrdering(filtered);
    if (enforcesTrailingThinkingRule(provider)) filtered = dropTrailingHistoricalThinking(filtered);

    body.messages = filtered;
    body.messages = ensureTrailingUserTurn(body.messages, originalLastRole);
    applyAssistantPrefillPolicy(body, rawHeaders);
    filtered = body.messages;

    // Check if thinking is enabled AND last message is from user
    const lastMessage = filtered[filtered.length - 1];
    const lastMessageIsUser = lastMessage?.role === ROLE.USER;
    const isGoDeepSeek = provider === "opencode-go" &&
      /^deepseek-/i.test(String(body.model || "").split("/").at(-1));
    const isDeepSeek = provider === "deepseek" || isGoDeepSeek;
    const thinkingEnabled = lastMessageIsUser &&
      (body.thinking?.type === "enabled" || (isDeepSeek && body.thinking?.type === "adaptive"));

    // Pass 2 (reverse): add cache_control to last assistant + handle thinking for Anthropic
    let lastAssistantProcessed = false;
    for (let i = filtered.length - 1; i >= 0; i--) {
      const msg = filtered[i];

      if (msg.role === ROLE.ASSISTANT && Array.isArray(msg.content)) {
        // Every Claude-wire provider: a thinking block with no visible text is rejected upstream
        // (400 "each thinking block must contain non-whitespace thinking"). Redacted blocks carry
        // `data` and are exempt. A turn left empty is dropped rather than padded.
        msg.content = msg.content.filter((block) => !(block?.type === CLAUDE_BLOCK.THINKING && !String(block.thinking ?? "").trim()));
        if (msg.content.length === 0) {
          filtered.splice(i, 1);
          mergeAdjacentUserTurns(filtered, i - 1);
          continue;
        }
        // Add cache_control to last non-thinking block of first (from end) assistant with content
        // thinking/redacted_thinking blocks do not support cache_control
        if (allowCacheControl && !lastAssistantProcessed && msg.content.length > 0) {
          for (let j = msg.content.length - 1; j >= 0; j--) {
            const block = msg.content[j];
            if (block.type !== CLAUDE_BLOCK.THINKING && block.type !== CLAUDE_BLOCK.REDACTED_THINKING) {
              block.cache_control = { ...messageCacheControl };
              break;
            }
          }
          lastAssistantProcessed = true;
        }

        // Handle thinking blocks for Anthropic-compatible endpoints.
        if (handlesThinkingBlocks(provider) || isGoDeepSeek) {
          let hasToolUse = false;
          let hasKeptThinking = false;

          // Readable thinking only: Claude preserves valid signatures and drops invalid blocks.
          // anthropic-compatible replaces readable signatures with the default fallback.
          // DeepSeek: keep existing thinking as-is; add an unsigned placeholder only if missing.
          const isClaudeNative = provider === "claude";
          const preservesNativeThinkingBlocks = provider === "ollama" || provider === "ollama-local";
          const isAdaptiveModel = isAdaptiveThinkingModel(body.model);
          const kept = [];
          for (const block of msg.content) {
            // Preserve opaque data verbatim, including empty data, without inventing a signature.
            if (block.type === CLAUDE_BLOCK.REDACTED_THINKING && (isClaudeNative || provider?.startsWith("anthropic-compatible"))) {
              hasKeptThinking = true;
              kept.push(block);
              continue;
            }
            const isThinking = block.type === CLAUDE_BLOCK.THINKING || block.type === CLAUDE_BLOCK.REDACTED_THINKING;
            if (isThinking) {
              if (preservesNativeThinkingBlocks) {
                hasKeptThinking = true;
                kept.push(block);
              } else if (isClaudeNative) {
                if (isAdaptiveModel) {
                  if (isValidClaudeSignature(block.signature) && block.signature !== DEFAULT_THINKING_CLAUDE_SIGNATURE) {
                    hasKeptThinking = true;
                    kept.push(block);
                  }
                } else if (isValidClaudeSignature(block.signature)) {
                  hasKeptThinking = true;
                  kept.push(block);
                }
              } else if (isDeepSeek) {
                hasKeptThinking = true;
                kept.push(block);
              } else {
                block.signature = DEFAULT_THINKING_CLAUDE_SIGNATURE;
                hasKeptThinking = true;
                kept.push(block);
              }
              continue;
            }
            if (block.type === CLAUDE_BLOCK.TOOL_USE) hasToolUse = true;
            kept.push(block);
          }
          msg.content = kept;

          // Add thinking block if thinking enabled + has tool_use but no thinking
          if (thinkingEnabled && !hasKeptThinking && hasToolUse && !isAdaptiveModel) {
            msg.content.unshift(buildThinkingPlaceholder(isDeepSeek ? "deepseek" : provider));
          }
        }
      }
    }
  }

  // Preserve complete native tool definitions for Anthropic and Anthropic-
  // compatible routes. This includes server tools and client toolsets; gateway
  // only forwards them, never executes their calls.
  if (body.tools && Array.isArray(body.tools)) {
    const supportedToolTypes = PROVIDERS[provider]?.quirks?.claudeSupportedToolTypes;
    const hasToolTypeWhitelist = Array.isArray(supportedToolTypes);
    const nativeClaudeRoute = provider === "claude" || provider === "anthropic" || provider?.startsWith("anthropic-compatible");
    if (!nativeClaudeRoute) {
      body.tools = body.tools.
      filter((tool) => {
        const type = tool?.type;
        if (!type || type === "function") return true;
        return hasToolTypeWhitelist && supportedToolTypes.includes(type);
      }).
      map((tool) => {
        if (tool.function) {
          return {
            name: tool.function.name,
            description: tool.function.description,
            input_schema: toClaudeInputSchema(tool.function.parameters, undefined, tool.function.name),
            ...(tool.function.strict !== undefined && { strict: tool.function.strict })
          };
        }
        if (hasToolTypeWhitelist && tool.type) return tool;
        const { type, ...rest } = tool;
        return rest;
      });
    }

    const lastCacheable = lastCacheableToolIndex(body.tools);
    body.tools = body.tools.map((tool, i) => {
      const { cache_control, ...rest } = withFlatInputSchema(tool);
      if (allowCacheControl && i === lastCacheable) {
        return { ...rest, cache_control: { type: "ephemeral", ttl: "1h" } };
      }
      return rest;
    });

    // Remove tools array and tool_choice if empty after filtering
    if (body.tools.length === 0) {
      delete body.tools;
      delete body.tool_choice;
    }
  }

  // Apply cloaking for OAuth tokens (billing header + fake user ID)
  // session_id in user_id must match X-Claude-Code-Session-Id for fingerprint consistency
  if ((provider === "claude" || provider?.startsWith("anthropic-compatible")) && apiKey) {
    const sid = sessionId || resolveSessionId({ headers: rawHeaders, body, connectionId, scope: "claude" });
    // The connection id outlives a token refresh, so the synthetic identity does too.
    body = applyCloaking(body, apiKey, sid, connectionId);
  }

  if (preserveResponseCache) capCacheControlBlocks(body);
  if (allowCacheControl) {
    raiseConversationCacheTtl(body, messageCacheTtl);
    enforceCacheTtlOrder(body);
  }
  return body;
}
