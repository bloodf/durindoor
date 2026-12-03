/**
 * Claude prompt-cache concern: breakpoint anchoring, TTL selection, the
 * four-breakpoint cap and Anthropic's 1h-before-5m prefix order.
 *
 * Owns:
 * - TTL selection: `conversationCacheControl` reads the client's newest message
 *   marker, so callers must read it BEFORE stripping markers; an operator 1h wins,
 *   otherwise an explicit client 1h is kept.
 * - `hoistToolResultCacheMarkers`: nested tool_result markers move to the parent
 *   (first-party Anthropic targets only, see `normalizesToolResultCacheMarkers`).
 * - `capCacheControlBlocks`: system/tool head anchors first, then newest markers, max 4.
 * - `enforceCacheTtlOrder`: raises 5m markers that precede the newest 1h marker.
 * - `anchorClaudeCache`: the passthrough re-anchor pipeline (mutates `body` in
 *   place and returns the same reference).
 *
 * Every marker written is a fresh copy, so no two blocks share a marker object.
 * Thinking/redacted_thinking blocks and defer_loading tools never carry a marker.
 */
import { ROLE, CLAUDE_BLOCK } from "../../schema/index.js";
import { resolveClaudeCacheTtl } from "../../../config/runtimeConfig.js";
import { isObject, isString } from "../../../../src/shared/utils/typeChecks.js";
import { normalizeMessageContent } from "./history.js";

export const CACHE_CONTROL_5M = { type: "ephemeral" };
export const CACHE_CONTROL_1H = { type: "ephemeral", ttl: "1h" };

export function lastCacheableToolIndex(tools) {
  for (let i = tools.length - 1; i >= 0; i--) {
    if (tools[i]?.defer_loading !== true) return i;
  }
  return -1;
}

// Claude Code asks for a 1h TTL on its message breakpoints. Re-anchoring drops the
// client's markers, so the TTL of the client's last message marker carries over: a 5m
// tail expires during a pause and the whole conversation is cache-written again.
// Read before markers are stripped.
export function clientMessageCacheControl(messages) {
  const tail = Array.isArray(messages) ?
  messages.flatMap((msg) => [msg?.content].flat()).findLast((block) => block?.cache_control) :
  null;
  return tail?.cache_control.ttl === "1h" ? CACHE_CONTROL_1H : CACHE_CONTROL_5M;
}

// Keep explicit client 1h markers when the operator selects the default 5m.
export function conversationCacheControl(messages, ttl) {
  return resolveClaudeCacheTtl(ttl) === "1h" ? CACHE_CONTROL_1H : clientMessageCacheControl(messages);
}

export function raiseConversationCacheTtl(body, ttl) {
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
export function markLastCacheableBlock(msg, cacheControl) {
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

// Anthropic rejects cache_control nested inside tool_result.content[]; the
// breakpoint belongs on the tool_result block. Only the first-party Anthropic
// targets are verified to enforce this, so compatible Claude-wire providers
// keep their existing bodies.
const TOOL_RESULT_CACHE_MARKER_TARGETS = new Set(["claude", "anthropic"]);

export function normalizesToolResultCacheMarkers(provider) {
  return TOOL_RESULT_CACHE_MARKER_TARGETS.has(provider);
}

export function validCacheMarker(value) {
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
export function countCacheControlBlocks(body) {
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
export function capCacheControlBlocks(body) {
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
export function enforceCacheTtlOrder(body) {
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
