/**
 * Claude history/order concern: message-shape and turn-order normalization
 * shared by `prepareClaudeRequest` and `normalizeClaudePassthrough`.
 *
 * Owns:
 * - nameless tool-call removal (Claude and OpenAI shapes) with FIFO id pairing,
 * - per-message ownership copies for combo-shared bodies (`ownContentBlocks`),
 * - single-block content wrapping (`normalizeMessageContent`, in place),
 * - adjacent-user merging with tool_result-first ordering,
 * - trailing historical thinking trimming (Anthropic wire only; the latest
 *   assistant turn stays byte-exact),
 * - content validity (`hasValidContent`), tool_use/tool_result ordering and
 *   unpaired-result demotion to text (`fixToolUseOrdering`, `demoteUnpairedToolResult`),
 * - trailing user turn restoration (`ensureTrailingUserTurn`).
 *
 * Does not own cache markers (`./cache.js`) or thinking signatures (`./thinking.js`);
 * a demoted tool_result carries its own cache_control reference over unchanged.
 */
import { ROLE, CLAUDE_BLOCK } from "../../schema/index.js";
import { isObject, isRecord, isString } from "../../../../src/shared/utils/typeChecks.js";
import { hasForeignClaudeServerToolId } from "./serverTools.js";

/** Remove nameless assistant calls and their corresponding results in encounter order.
 * Other blocks, including custom content and valid calls sharing an ID, survive.
 */
export function removeNamelessToolHistory(messages) {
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

/**
 * Own each message and its content blocks. A combo shares them with its other
 * targets, and the cache-marker and thinking passes write into blocks. Nested
 * values are not copied: those passes replace them.
 */
export function ownContentBlocks(message) {
  const copyBlock = (block) => isRecord(block) ? { ...block } : block;
  if (!isRecord(message)) return message;
  const { content } = message;
  if (Array.isArray(content)) return { ...message, content: content.map(copyBlock) };
  return { ...message, content: copyBlock(content) };
}

/** Wrap a client-supplied single content block without changing its data. */
export function normalizeMessageContent(msg) {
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
export function mergeAdjacentUserTurns(messages, index) {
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

// Anthropic's own wire. Other Claude-format hosts set their own thinking-history rules.
export function enforcesTrailingThinkingRule(provider) {
  return provider === "claude" || provider === "anthropic" || Boolean(provider?.startsWith("anthropic-compatible"));
}

export function isThinkingBlock(block) {
  return block?.type === CLAUDE_BLOCK.THINKING || block?.type === CLAUDE_BLOCK.REDACTED_THINKING;
}

/**
 * Anthropic answers 400 "The final block in an assistant message cannot be `thinking`".
 * A past turn like that fails every later request, so trim its trailing thinking and
 * drop it when nothing is left. The latest assistant turn must stay byte-exact.
 */
export function dropTrailingHistoricalThinking(messages) {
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

export function demoteUnpairedToolResult(block) {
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
