import { CLAUDE_BLOCK, ROLE } from "../../schema/index.js";
import { isObject, isString } from "../../../../src/shared/utils/typeChecks.js";
import { getToolCallIds } from "./ids.js";

/**
 * Tool-result pairing repair layer.
 *
 * Owns the call -> result direction: hoisting displaced real results back into
 * their assistant turn's result run, re-pairing results by ID (most recent
 * unanswered call wins, so reused IDs keep their own results), dropping extra
 * duplicates, and synthesizing `EMPTY_TOOL_RESULT_TEXT` for unanswered calls.
 *
 * Invariants kept by this module:
 * - Pairing is by ID, never by position; orphans (results with no live call)
 *   are left in place for the orphan layer.
 * - `is_error`, `cache_control` and non-text result content survive moves.
 * - Synthetic results follow the contiguous real-result run of their turn.
 * - `body.messages` is replaced with a new array; caller message objects are
 *   never mutated, and an already-paired tool message keeps its reference.
 */

/**
 * The established empty compatibility result for a tool call whose output never
 * arrived. It states that no result was received instead of pretending the tool
 * ran, so a repaired history never implies a tool execution that did not
 * happen. Shared by the Chat-shaped synthesis below and the Responses-shaped
 * counterpart in `request/openai-responses.js`.
 */
export const EMPTY_TOOL_RESULT_TEXT = "[No response received]";

function syntheticToolResult(id, isClaudeFormat) {
  return isClaudeFormat ?
  {
    role: ROLE.USER,
    content: [{
      type: CLAUDE_BLOCK.TOOL_RESULT,
      tool_use_id: id,
      content: EMPTY_TOOL_RESULT_TEXT
    }]
  } :
  {
    role: ROLE.TOOL,
    tool_call_id: id,
    content: EMPTY_TOOL_RESULT_TEXT
  };
}

function openaiResultForId(id, sourceMsg) {
  // Keep the original tool message object when it already matches — callers
  // assert translateRequest does not rewrite an already-paired body.
  if (sourceMsg?.role === ROLE.TOOL && sourceMsg.tool_call_id === id) return sourceMsg;
  const out = {
    role: ROLE.TOOL,
    tool_call_id: id,
    content: sourceMsg.content
  };
  if ("is_error" in sourceMsg) out.is_error = sourceMsg.is_error;
  if (isString(sourceMsg.name) && sourceMsg.name) out.name = sourceMsg.name;
  return out;
}

function claudeResultForId(id, block) {
  const toolResult = {
    type: CLAUDE_BLOCK.TOOL_RESULT,
    tool_use_id: id,
    content: block.content
  };
  if ("is_error" in block) toolResult.is_error = block.is_error;
  return {
    role: ROLE.USER,
    content: [toolResult]
  };
}

function hasAssistantBetween(messages, fromExclusive, toExclusive) {
  for (let i = fromExclusive + 1; i < toExclusive; i++) {
    if (messages[i]?.role === ROLE.ASSISTANT) return true;
  }
  return false;
}

const isToolResultBlock = (block) => isObject(block) && block.type === CLAUDE_BLOCK.TOOL_RESULT;

function isResultCarrier(msg) {
  if (!msg || !isObject(msg)) return false;
  if (msg.role === ROLE.TOOL) return true;
  return msg.role === ROLE.USER && Array.isArray(msg.content) && msg.content.some(isToolResultBlock);
}

/**
 * Take the real results for still-open call ids out of `msg`. Returns the
 * carrier to hoist (null when nothing matches) and the message left behind
 * (null when the whole message moved). Blocks move intact, so is_error,
 * cache_control and non-text content survive; text and unrelated blocks of a
 * mixed Claude carrier stay where the client put them.
 */
function takeOpenResults(msg, openIds) {
  if (!isObject(msg)) return null;
  if (msg.role === ROLE.TOOL) {
    if (!msg.tool_call_id || !openIds.has(msg.tool_call_id)) return null;
    openIds.delete(msg.tool_call_id);
    return { hoisted: msg, rest: null };
  }
  if (msg.role !== ROLE.USER || !Array.isArray(msg.content)) return null;
  const taken = [];
  const kept = [];
  for (const block of msg.content) {
    if (isToolResultBlock(block) && openIds.has(block.tool_use_id)) {
      openIds.delete(block.tool_use_id);
      taken.push(block);
    } else {
      kept.push(block);
    }
  }
  if (taken.length === 0) return null;
  if (kept.length === 0) return { hoisted: msg, rest: null };
  return { hoisted: { ...msg, content: taken }, rest: { ...msg, content: kept } };
}

/**
 * Hoist a real tool result that a client displaced past a non-tool message
 * back into its assistant turn's result run:
 * [assistant(c1,c2), tool(c1), user, tool(c2)] -> [assistant, tool(c1), tool(c2), user].
 * Strict upstreams reject the displaced shape, and the pair fixer would
 * otherwise add a placeholder that duplicates the real id.
 *
 * Only a result whose id is still unanswered in that assistant turn moves,
 * the scan stops at the next assistant message, and nothing is invented:
 * unanswered calls are left for fixMissingToolResponses, duplicate and
 * unrelated results stay where they were. Replaces body.messages with a new
 * array and never mutates the caller's message objects.
 */
export function repairDisplacedToolResults(body) {
  if (!body?.messages || !Array.isArray(body.messages)) return body;
  let messages = body.messages;

  for (let i = 0; i < messages.length; i++) {
    const ids = getToolCallIds(messages[i]);
    if (ids.length === 0) continue;
    const openIds = new Set(ids);

    let runEnd = i + 1;
    for (; runEnd < messages.length && isResultCarrier(messages[runEnd]); runEnd++) {
      for (const id of getResultIds(messages[runEnd])) openIds.delete(id);
    }

    const hoisted = [];
    const removals = new Map(); // index -> replacement message or null
    for (let j = runEnd; j < messages.length && openIds.size > 0; j++) {
      if (messages[j]?.role === ROLE.ASSISTANT) break;
      const taken = takeOpenResults(messages[j], openIds);
      if (!taken) continue;
      hoisted.push(taken.hoisted);
      removals.set(j, taken.rest);
    }
    if (hoisted.length === 0) continue;

    const rebuilt = messages.slice(0, runEnd);
    rebuilt.push(...hoisted);
    for (let j = runEnd; j < messages.length; j++) {
      if (!removals.has(j)) rebuilt.push(messages[j]);
      else if (removals.get(j)) rebuilt.push(removals.get(j));
    }
    body.messages = rebuilt;
    messages = rebuilt;
  }
  return body;
}

function getResultIds(msg) {
  if (msg.role === ROLE.TOOL) return msg.tool_call_id ? [msg.tool_call_id] : [];
  return msg.content.filter(isToolResultBlock).map((block) => block.tool_use_id);
}

/**
 * Pair tool results to assistant turns by call id (not position).
 *
 * Each real result is assigned to the most recent unanswered call with the
 * same id (so a reused id across turns keeps its own result). A result that
 * arrives after a later assistant turn is relocated next to its owning turn;
 * results that already sit after their turn (no intervening assistant) stay
 * put, so leftover non-tool_result blocks and orphan carriers keep their
 * original message positions. Extra results with no unanswered call are
 * dropped with a log line. Unanswered calls get a synthetic
 * "[No response received]". Refs #1335.
 */
export function fixMissingToolResponses(body) {
  if (!body.messages || !Array.isArray(body.messages)) return body;

  const isClaudeFormat = Boolean(body.system) || body.messages.some((message) =>
  Array.isArray(message?.content) &&
  message.content.some((block) => block?.type === CLAUDE_BLOCK.TOOL_USE || block?.type === CLAUDE_BLOCK.TOOL_RESULT)
  );

  const allLiveIds = new Set();
  for (const message of body.messages) {
    for (const id of getToolCallIds(message)) allLiveIds.add(id);
  }

  // Streaming assignment via Map<id, turn stack>: O(messages + results).
  const turns = [];
  /** @type {Map<string, object[]>} */
  const unansweredById = new Map();
  // sourceMsgIndex → list of { blockIndex|null, id } for live results claimed from that message
  const relocatedFrom = new Map();

  const openTurn = (messageIndex, toolCallIds) => {
    const turn = {
      messageIndex,
      toolCallIds,
      answered: new Set(),
      // Results that must move next to this turn (an assistant intervened).
      relocate: []
    };
    turns.push(turn);
    for (const id of toolCallIds) {
      const stack = unansweredById.get(id);
      if (stack) stack.push(turn);
      else unansweredById.set(id, [turn]);
    }
    return turn;
  };

  const assignResult = (id, resultMsg, sourceMsgIndex, blockIndex) => {
    const stack = unansweredById.get(id);
    if (!stack || stack.length === 0) return false;
    const turn = stack.pop();
    turn.answered.add(id);
    const needsRelocate = hasAssistantBetween(body.messages, turn.messageIndex, sourceMsgIndex);
    if (needsRelocate) {
      turn.relocate.push(resultMsg);
      const list = relocatedFrom.get(sourceMsgIndex) || [];
      list.push({ blockIndex, id });
      relocatedFrom.set(sourceMsgIndex, list);
    }
    return true;
  };

  for (let index = 0; index < body.messages.length; index++) {
    const msg = body.messages[index];
    if (!msg || !isObject(msg)) continue;

    const toolCallIds = getToolCallIds(msg);
    if (toolCallIds.length > 0) openTurn(index, toolCallIds);

    if (msg.role === ROLE.TOOL) {
      if (!msg.tool_call_id) continue; // kept in place during rebuild
      const id = msg.tool_call_id;
      if (!allLiveIds.has(id)) continue; // orphan: kept in place during rebuild
      const resultMsg = isClaudeFormat ?
      claudeResultForId(id, { content: msg.content, is_error: msg.is_error }) :
      openaiResultForId(id, msg);
      if (!assignResult(id, resultMsg, index, null)) {
        console.warn(`[Translator] Dropped extra tool result for call_id=${id} (no unanswered call)`);
        const list = relocatedFrom.get(index) || [];
        list.push({ blockIndex: null, id, dropped: true });
        relocatedFrom.set(index, list);
      }
      continue;
    }

    if (msg.role === ROLE.USER && Array.isArray(msg.content) &&
    msg.content.some((block) => isObject(block) && block.type === CLAUDE_BLOCK.TOOL_RESULT)) {
      for (let blockIndex = 0; blockIndex < msg.content.length; blockIndex++) {
        const block = msg.content[blockIndex];
        if (!isObject(block) || block.type !== CLAUDE_BLOCK.TOOL_RESULT) continue;
        const id = block.tool_use_id;
        if (!allLiveIds.has(id)) continue; // orphan block: kept in place
        if (!assignResult(id, claudeResultForId(id, block), index, blockIndex)) {
          console.warn(`[Translator] Dropped extra tool_result for tool_use_id=${id} (no unanswered call)`);
          const list = relocatedFrom.get(index) || [];
          list.push({ blockIndex, id, dropped: true });
          relocatedFrom.set(index, list);
        }
      }
    }
  }

  const turnsByMessageIndex = new Map(turns.map((turn) => [turn.messageIndex, turn]));
  const newMessages = [];
  // Synthetics wait until the contiguous tool-result run after a turn ends, so
  // in-place (non-relocated) real results still precede any placeholder.
  let pendingSyntheticTurn = null;

  const flushPendingSynthetics = () => {
    if (!pendingSyntheticTurn) return;
    for (const id of pendingSyntheticTurn.toolCallIds) {
      if (pendingSyntheticTurn.answered.has(id)) continue;
      newMessages.push(syntheticToolResult(id, isClaudeFormat));
      pendingSyntheticTurn.answered.add(id);
    }
    pendingSyntheticTurn = null;
  };

  const isContiguousResultCarrier = (message) => {
    if (!message || !isObject(message)) return false;
    if (message.role === ROLE.TOOL) return true;
    if (message.role === ROLE.USER && Array.isArray(message.content)) {
      return message.content.some((block) => isObject(block) && block.type === CLAUDE_BLOCK.TOOL_RESULT);
    }
    return false;
  };

  for (let index = 0; index < body.messages.length; index++) {
    const msg = body.messages[index];
    if (!msg || !isObject(msg)) {
      flushPendingSynthetics();
      newMessages.push(msg);
      continue;
    }

    if (!isContiguousResultCarrier(msg)) flushPendingSynthetics();

    // OpenAI tool message: keep orphans and id-less tools in place; skip live
    // results that relocated (or were dropped as extras); keep non-relocated.
    if (msg.role === ROLE.TOOL) {
      if (!msg.tool_call_id) {
        newMessages.push(msg);
        continue;
      }
      const id = msg.tool_call_id;
      if (!allLiveIds.has(id)) {
        newMessages.push(msg);
        continue;
      }
      const claims = relocatedFrom.get(index);
      if (claims?.some((claim) => claim.id === id && (claim.dropped || claim.blockIndex === null))) {
        // Relocated or dropped — do not re-emit here.
        continue;
      }
      newMessages.push(msg);
      continue;
    }

    // Claude tool_result carrier: strip relocated/dropped live results; keep
    // leftovers (text etc., including cache_control) and orphan tool_results
    // at this original position.
    if (msg.role === ROLE.USER && Array.isArray(msg.content) &&
    msg.content.some((block) => isObject(block) && block.type === CLAUDE_BLOCK.TOOL_RESULT)) {
      const claims = relocatedFrom.get(index) || [];
      const removed = new Set(claims.map((claim) => claim.blockIndex).filter((i) => i !== null && i !== undefined));
      const keptBlocks = [];
      for (let blockIndex = 0; blockIndex < msg.content.length; blockIndex++) {
        const block = msg.content[blockIndex];
        if (!isObject(block)) continue;
        if (block.type === CLAUDE_BLOCK.TOOL_RESULT) {
          if (removed.has(blockIndex)) continue;
        }
        keptBlocks.push(block);
      }
      if (keptBlocks.length > 0) {
        if (keptBlocks.length === msg.content.length) newMessages.push(msg);
        else newMessages.push({ ...msg, content: keptBlocks });
      }
      continue;
    }

    newMessages.push(msg);

    const turn = turnsByMessageIndex.get(index);
    if (!turn) continue;

    for (const resultMsg of turn.relocate) newMessages.push(resultMsg);
    pendingSyntheticTurn = turn;
  }

  flushPendingSynthetics();

  body.messages = newMessages;
  return body;
}
