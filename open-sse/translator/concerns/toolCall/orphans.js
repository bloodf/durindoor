import { CLAUDE_BLOCK } from "../../schema/index.js";
import { isObject, isString } from "../../../../src/shared/utils/typeChecks.js";

/**
 * Orphaned tool-result layer.
 *
 * Owns the result -> call direction: results whose call is no longer in the
 * request. `stripOrphanedToolResults` deletes them across Chat, Claude,
 * Responses and Gemini envelopes; `salvageOrphanedToolResults` folds their
 * text into user text (`[Tool result: ...]` / `[Tool error: ...]`) so content
 * and failure state are not lost. Image-only orphans are dropped, and empty
 * user turns / Gemini turns are removed rather than emitted empty.
 *
 * Both mutate the body in place (same contract as the pairing layer's
 * callers expect); salvage is fail-open and merges only string-content
 * consecutive user messages, cloning on merge.
 */

/**
 * Strip orphaned tool results — results that reference a tool call no longer
 * present in the same request. Client-side history truncation/summarisation can
 * remove an assistant turn that contained tool_calls while leaving the
 * corresponding tool result in the history; strict upstream APIs then reject
 * the whole request with a 400 before the model ever executes.
 *
 * Handles all four wire formats used by 9router:
 *   - OpenAI Chat Completions : messages[role=tool].tool_call_id
 *   - Anthropic Messages      : messages[role=user].content[type=tool_result].tool_use_id
 *   - OpenAI Responses API    : input[type=function_call_output].call_id
 *   - Gemini / Antigravity    : contents[].parts[].functionResponse.id|name
 *
 * Mutates body in-place (same pattern as fixMissingToolResponses).
 * Returns the number of orphaned items removed (0 = nothing changed).
 */
export function stripOrphanedToolResults(body) {
  let stripped = 0;

  // ── 1. OpenAI Chat Completions + Anthropic Messages (share body.messages) ──
  if (Array.isArray(body.messages)) {
    // Collect every live tool-call id from the full message list.
    const liveIds = new Set();
    for (const msg of body.messages) {
      // OpenAI assistant turn: tool_calls[].id
      if (msg.role === "assistant" && Array.isArray(msg.tool_calls)) {
        for (const tc of msg.tool_calls) {
          if (tc.id) liveIds.add(tc.id);
        }
      }
      // Anthropic assistant turn: content[type=tool_use].id
      if (Array.isArray(msg.content)) {
        for (const block of msg.content) {
          if (block.type === "tool_use" && block.id) liveIds.add(block.id);
        }
      }
    }

    // Remove orphaned role:"tool" messages (OpenAI).
    const beforeMsgs = body.messages.length;
    body.messages = body.messages.filter((msg) => {
      if (msg.role === "tool" && msg.tool_call_id) {
        return liveIds.has(msg.tool_call_id);
      }
      return true;
    });
    stripped += beforeMsgs - body.messages.length;

    // Remove orphaned tool_result content blocks from user messages (Anthropic).
    for (const msg of body.messages) {
      if (msg.role === "user" && Array.isArray(msg.content)) {
        const beforeBlocks = msg.content.length;
        msg.content = msg.content.filter((block) => {
          if (block.type === "tool_result" && block.tool_use_id) {
            return liveIds.has(block.tool_use_id);
          }
          return true;
        });
        stripped += beforeBlocks - msg.content.length;
      }
    }
    // Drop user messages whose content array became empty after stripping
    // orphaned tool_result blocks — strict APIs (Anthropic) reject empty content.
    const beforeDrop = body.messages.length;
    body.messages = body.messages.filter((msg) => {
      if (msg.role === "user" && Array.isArray(msg.content) && msg.content.length === 0) {
        return false;
      }
      return true;
    });
    stripped += beforeDrop - body.messages.length;
  }

  // ── 2. OpenAI Responses API: input[] ──────────────────────────────────────
  if (Array.isArray(body.input)) {
    const liveIds = new Set();
    for (const item of body.input) {
      if (item.type === "function_call" && item.call_id) liveIds.add(item.call_id);
    }
    if (liveIds.size > 0 || body.input.some((i) => i.type === "function_call_output")) {
      const before = body.input.length;
      body.input = body.input.filter((item) => {
        if (item.type === "function_call_output" && item.call_id) {
          return liveIds.has(item.call_id);
        }
        return true;
      });
      stripped += before - body.input.length;
    }
  }

  // ── 3. Gemini / Antigravity: contents[] ───────────────────────────────────
  if (Array.isArray(body.contents)) {
    const liveIds = new Set();
    for (const turn of body.contents) {
      if (!Array.isArray(turn.parts)) continue;
      for (const part of turn.parts) {
        if (!part.functionCall) continue;
        // Register id and name: a client may echo the id on the call but send
        // the response with only a name (or vice versa).
        if (part.functionCall.id) liveIds.add(part.functionCall.id);
        if (part.functionCall.name) liveIds.add(part.functionCall.name);
      }
    }
    if (liveIds.size > 0 || body.contents.some((t) => Array.isArray(t.parts) && t.parts.some((p) => p.functionResponse))) {
      for (const turn of body.contents) {
        if (!Array.isArray(turn.parts)) continue;
        const before = turn.parts.length;
        turn.parts = turn.parts.filter((part) => {
          if (!part.functionResponse) return true;
          const { id, name } = part.functionResponse;
          return id || name ? liveIds.has(id) || liveIds.has(name) : true;
        });
        stripped += before - turn.parts.length;
      }
    }
  }

  return stripped;
}

// Extract text content from a tool_result block (Claude-shaped) or tool message (OpenAI-shaped).
// Returns "" when there is no text (e.g. image-only tool_result).
function extractToolResultText(content) {
  if (isString(content)) return content.trim();
  if (!Array.isArray(content)) return "";
  return content.
  filter((block) => block?.type === "text" && isString(block.text)).
  map((block) => block.text).
  join("\n").
  trim();
}

// Merge consecutive same-role user messages so downstream translators that don't
// merge (notably openai-to-gemini) don't emit adjacent user turns after salvage
// (Gemini rejects consecutive user turns with 400 INVALID_ARGUMENT).
// Only merges string-content user messages; array-content messages are left as-is
// (they may carry structured blocks like tool_result that shouldn't be concatenated).
// Clone-on-merge: concatenating replaces the last entry with a new object instead
// of mutating in place, preserving the caller's original message reference.
function mergeConsecutiveUserMessages(messages) {
  const merged = [];
  for (const msg of messages) {
    const last = merged[merged.length - 1];
    if (last && last.role === "user" && msg.role === "user" && isString(
      last.content) && isString(msg.content)) {
      merged[merged.length - 1] = { ...last, content: `${last.content}\n${msg.content}` };
    } else {
      merged.push(msg);
    }
  }
  return merged;
}

/**
 * Salvage orphaned tool results — results that reference a tool call no longer
 * present in the same request. Mirrors fixMissingToolResponses on the result
 * side: that helper ensures every call has a result; this one ensures every
 * result has a call.
 *
 * Unlike stripOrphanedToolResults (which deletes orphans), this folds the
 * orphan's text content into a user-text block: `[Tool result: <text>]`.
 * OpenAI/Claude results with literal `is_error: true` use `[Tool error: <text>]`
 * so the failure survives after the structured result and its flag are removed.
 * Non-lossy across all formats and preserves Kiro's
 * reconcileOrphanedToolResults salvage semantics (orphan text is kept as user
 * text rather than dropped). Image-only results (no text) are still dropped.
 *
 * Handles three wire envelopes:
 *   - OpenAI messages[]     : orphaned role:"tool"           -> user text
 *   - Anthropic messages[]  : orphaned tool_result block     -> text block
 *   - Gemini/Antigravity contents[]: orphaned functionResponse -> text part
 *
 * Responses API function_call_output is handled separately in
 * openai-responses.js (stripOrphanedToolOutputs): Responses items have no text
 * representation to salvage — they are structural call/output pairs, not
 * content blocks.
 *
 * After salvaging messages[], consecutive same-role user messages are merged so
 * downstream translators that don't merge (notably openai-to-gemini) don't emit
 * adjacent user turns that trigger Gemini 400 INVALID_ARGUMENT.
 *
 * Fail-open: any error returns the body unchanged.
 *
 * @param {object} body request body (mutated in place; messages[]/contents[])
 * @returns {object} the same body reference
 */
export function salvageOrphanedToolResults(body) {
  if (!body || !isObject(body)) return body;

  try {
    let changed = false;

    // ── OpenAI/Claude messages[] ───────────────────────────────────────────
    if (Array.isArray(body.messages)) {
      const knownCallIds = new Set();
      for (const msg of body.messages) {
        // Only assistant turns carry tool calls — collecting from other roles
        // causes false positives (a user message with tool_use would mask orphans).
        if (msg.role !== "assistant") continue;
        if (Array.isArray(msg.tool_calls)) {
          for (const tc of msg.tool_calls) {
            if (isString(tc?.id)) knownCallIds.add(tc.id);
          }
        }
        if (Array.isArray(msg.content)) {
          for (const block of msg.content) {
            if ((block?.type === CLAUDE_BLOCK.TOOL_USE || block?.type === CLAUDE_BLOCK.SERVER_TOOL_USE) && isString(block.id)) {
              knownCallIds.add(block.id);
            }
          }
        }
      }

      const salvagedMessages = [];
      for (const msg of body.messages) {
        // OpenAI shape: orphaned role:"tool" message -> salvage to user text
        if (msg.role === "tool" && msg.tool_call_id) {
          if (knownCallIds.has(msg.tool_call_id)) {
            salvagedMessages.push(msg);
          } else {
            const text = extractToolResultText(msg.content);
            const label = msg.is_error === true ? "error" : "result";
            if (text) salvagedMessages.push({ role: "user", content: `[Tool ${label}: ${text}]` });
            changed = true;
          }
          continue;
        }

        // Claude shape: orphaned tool_result block in user content -> salvage text
        if (Array.isArray(msg.content)) {
          let orphanCount = 0;
          const rebuiltContent = [];
          for (const block of msg.content) {
            if (block?.type !== CLAUDE_BLOCK.TOOL_RESULT) {
              rebuiltContent.push(block);
              continue;
            }
            if (isString(block.tool_use_id) && knownCallIds.has(block.tool_use_id)) {
              rebuiltContent.push(block);
              continue;
            }
            orphanCount++;
            const text = extractToolResultText(block.content);
            const label = block.is_error === true ? "error" : "result";
            if (text) rebuiltContent.push({ type: "text", text: `[Tool ${label}: ${text}]` });
          }
          if (orphanCount > 0) {
            changed = true;
            if (rebuiltContent.length === 0) continue; // all blocks image-only orphans
            msg.content = rebuiltContent;
          }
        }

        salvagedMessages.push(msg);
      }

      if (changed) body.messages = mergeConsecutiveUserMessages(salvagedMessages);
    }

    // ── Gemini/Antigravity contents[] ──────────────────────────────────────
    if (Array.isArray(body.contents)) {
      const knownFnIds = new Set();
      for (const turn of body.contents) {
        // Only model turns carry functionCall — a malformed user turn with
        // functionCall would otherwise mask real orphans.
        if (turn.role !== "model") continue;
        if (!Array.isArray(turn.parts)) continue;
        for (const part of turn.parts) {
          if (part?.functionCall) {
            if (part.functionCall.id) knownFnIds.add(part.functionCall.id);
            if (part.functionCall.name) knownFnIds.add(part.functionCall.name);
          }
        }
      }

      // Only salvage when at least one functionCall exists to match against.
      // Gemini-family clients legitimately send functionResponse turns without
      // the originating functionCall after trimming local history; with no call
      // set, every response would look orphaned and be dropped. Preserving them
      // here keeps that standalone tool output visible (matches the previous
      // per-format skip for gemini/gemini-cli/antigravity/vertex).
      if (knownFnIds.size > 0 && body.contents.some((t) => Array.isArray(t.parts) && t.parts.some((p) => p.functionResponse))) {
        const salvagedContents = [];
        for (const turn of body.contents) {
          if (!Array.isArray(turn.parts) || !turn.parts.some((p) => p.functionResponse)) {
            salvagedContents.push(turn);
            continue;
          }
          let orphanCount = 0;
          const rebuiltParts = [];
          for (const part of turn.parts) {
            if (!part.functionResponse) {
              rebuiltParts.push(part);
              continue;
            }
            const { id, name } = part.functionResponse;
            if (knownFnIds.has(id) || knownFnIds.has(name)) {
              rebuiltParts.push(part);
              continue;
            }
            orphanCount++;
            const resp = part.functionResponse.response;
            const raw = resp?.result ?? resp;
            const text = isString(raw) ? raw.trim() : raw ? JSON.stringify(raw).trim() : "";
            if (text) rebuiltParts.push({ text: `[Tool result: ${text}]` });
          }
          if (orphanCount > 0) {
            changed = true;
            // Drop the turn entirely if all parts were image-only orphans —
            // Gemini rejects turns with empty parts[] (400 INVALID_ARGUMENT).
            if (rebuiltParts.length === 0) continue;
            turn.parts = rebuiltParts;
          }
          salvagedContents.push(turn);
        }
        if (changed) body.contents = salvagedContents;
      }
    }

    return body;
  } catch {
    return body;
  }
}
