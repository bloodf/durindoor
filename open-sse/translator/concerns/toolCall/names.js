import { createHash } from "node:crypto";
import { normalizeClaudeToolName } from "../../../services/claudeCodeToolRemapper.js";
import { CLAUDE_BLOCK, ROLE } from "../../schema/index.js";
import { isObject, isString } from "../../../../src/shared/utils/typeChecks.js";

/**
 * Tool-name alias layer.
 *
 * Owns the request-side rewrite of tool names to upstream-safe aliases
 * (OpenAI `^[a-zA-Z0-9_-]{1,64}$`, Gemini function-declaration names) and the
 * response-side restoration of those aliases back to the client's original
 * names. Every alias map produced here is alias -> original; maps from
 * successive rewrites are chained with `composeToolNameMaps`.
 *
 * Invariants kept by this module:
 * - Allocation is deterministic (SHA-256 suffix) and independent of traversal
 *   order; already-valid names reserve their identity before any hash alias is
 *   minted, so a generated alias never steals a real tool's name.
 * - Request bodies are rewritten in place (callers rely on that), response
 *   restoration mutates call names in place except the Claude
 *   `content_block` passthrough, which is replaced with a copy.
 * - Claude passthrough blocks always receive canonical PascalCase through
 *   `normalizeClaudeToolName`, even when no alias map exists.
 */

/**
 * Create a request-scoped, deterministic tool-name aliaser.
 *
 * Reusing `alias` returns the same outbound name for each original name,
 * regardless of whether declarations, forced choice, or history are visited
 * first.
 *
 * @param {object} options - Aliasing constraints.
 * @param {RegExp} options.invalidCharacters - Characters replaced with `_`.
 * @param {RegExp|null} [options.validLeadingCharacter=null] - Required first-character pattern.
 * @param {number} [options.maxLength=64] - Maximum outbound-name length.
 * @param {number} [options.hashLength=12] - Deterministic SHA-256 suffix length.
 * @param {string|null} [options.fallbackName=null] - Name returned for empty input.
 * @param {Set<string>|null} [options.reservedNames=null] - Complete original namespace, when known before allocation.
 * @returns {{alias: (name: unknown) => unknown, aliases: Map<string,string>, memo: Map<string,string>}} Alias function, changed alias-to-original map, and complete original-to-outbound memo.
 */
export function createToolNameAliaser({ invalidCharacters, validLeadingCharacter = null, maxLength = 64, hashLength = 12, fallbackName = null, reservedNames = null }) {
  const aliases = new Map();
  const memo = new Map();
  const assigned = new Map();
  const alias = (name) => {
    if (!name) return fallbackName ?? name;
    if (!isString(name)) return name;
    if (memo.has(name)) return memo.get(name);

    let safe = name.replace(invalidCharacters, "_");
    if (validLeadingCharacter && !validLeadingCharacter.test(safe)) safe = `_${safe}`;
    const changed = safe !== name || safe.length > maxLength;
    let shortened = changed ?
    `${safe.slice(0, maxLength - hashLength - 1)}_${createHash("sha256").update(name).digest("hex").slice(0, hashLength)}` :
    safe;
    // A caller can supply an already-valid name equal to another tool's hash
    // alias. OpenAI callers reserve the complete original namespace first.
    let attempt = 0;
    while (reservedNames && shortened !== name &&
      (reservedNames.has(shortened) || assigned.has(shortened) && assigned.get(shortened) !== name)) {
      attempt += 1;
      shortened = `${safe.slice(0, maxLength - hashLength - 1)}_${createHash("sha256").update(`${name}\0${attempt}`).digest("hex").slice(0, hashLength)}`;
    }

    if (shortened !== name) aliases.set(shortened, name);
    memo.set(name, shortened);
    assigned.set(shortened, name);
    return shortened;
  };
  return { alias, aliases, memo };
}

/**
 * Build one request-scoped Gemini alias function. Every declaration, forced
 * choice, and historical call/response must use this same function; its
 * 80-bit SHA-256 suffix keeps normalized or truncated names collision-safe.
 */
export function createGeminiToolNameAliaser(maxLength = 64) {
  return createToolNameAliaser({
    invalidCharacters: /[^a-zA-Z0-9_.:-]/g,
    validLeadingCharacter: /^[a-zA-Z_]/,
    maxLength,
    hashLength: 20,
    fallbackName: "_unknown"
  });
}

/**
 * Normalize function/tool names to the OpenAI naming constraint
 * (`^[a-zA-Z0-9_-]{1,64}$`). Unsupported characters become underscores and
 * overlong names are truncated with a deterministic hash suffix so two names
 * sharing a prefix cannot collide. Reserve every original name before alias
 * allocation so a generated alias cannot steal an already-valid identity.
 *
 * Covers OpenAI tool definitions (`tool.function.name`), Claude/raw
 * definitions (`tool.name`), explicit tool choice, and every name carried in
 * conversation history.
 *
 * Ported from decolua/9router#3116.
 *
 * @param {object} body - Request body to normalize in place.
 * @param {number} [maxLength=64] - Maximum outbound-name length.
 * @returns {Map<string,string>} alias → original name, for the response path.
 */
export function normalizeOpenAIToolNames(body, maxLength = 64) {
  if (!body || !isObject(body)) return new Map();
  const references = [];
  const remember = (object, key) => {
    const name = object?.[key];
    if (isString(name)) references.push({ object, key, name });
  };

  if (Array.isArray(body.tools)) {
    for (const tool of body.tools) {
      remember(tool?.function, "name");
      remember(tool, "name");
    }
  }

  if (body.tool_choice) {
    const choice = body.tool_choice;
    // allowed_tools lists names too: Responses `tools[]`, Chat `allowed_tools.tools[]`.
    const allowed = [
      ...(Array.isArray(choice.tools) ? choice.tools : []),
      ...(Array.isArray(choice.allowed_tools?.tools) ? choice.allowed_tools.tools : [])];
    for (const entry of [choice, ...allowed]) {
      remember(entry?.function, "name");
      remember(entry, "name");
    }
  }

  if (Array.isArray(body.messages)) {
    for (const message of body.messages) {
      if (!message || !isObject(message)) continue;
      if (Array.isArray(message.tool_calls)) {
        for (const call of message.tool_calls) {
          remember(call?.function, "name");
        }
      }
      if (Array.isArray(message.content)) {
        for (const block of message.content) {
          if (block?.type === CLAUDE_BLOCK.TOOL_USE) remember(block, "name");
        }
      }
      if (message.role === ROLE.TOOL) remember(message, "name");
    }
  }

  const reservedNames = new Set(references.map(({ name }) => name));
  const { alias, aliases } = createToolNameAliaser({ invalidCharacters: /[^a-zA-Z0-9_-]/g, maxLength, reservedNames });
  // Stable allocation is independent of declaration/history traversal order.
  for (const name of [...reservedNames].sort()) alias(name);
  for (const { object, key, name } of references) object[key] = alias(name);
  return aliases;
}

/**
 * Chain two alias maps (alias -> original) produced by successive rewrites.
 * `outer` aliases names `inner` already rewrote, so each outer entry resolves
 * through `inner` and one lookup always yields the client's original name.
 */
export function composeToolNameMaps(inner, outer) {
  const composed = new Map(inner || []);
  for (const [alias, name] of outer || []) composed.set(alias, inner?.get(name) ?? name);
  return composed;
}

/** Restore request-side tool aliases on a buffered Gemini-family body (native or `{ response }` envelope). */
export function restoreGeminiToolNames(body, aliases) {
  if (!(aliases instanceof Map) || !aliases.size) return false;
  let changed = false;
  const candidates = body?.candidates || body?.response?.candidates;
  for (const candidate of candidates || []) {
    for (const part of candidate?.content?.parts || []) {
      const call = part?.functionCall;
      if (call && aliases.has(call.name)) {
        call.name = aliases.get(call.name);
        changed = true;
      }
    }
  }
  return changed;
}

/** Restore request-side tool aliases on a buffered Claude Messages body. */
export function restoreClaudeToolNames(body, aliases) {
  if (!(aliases instanceof Map) || !aliases.size || !Array.isArray(body?.content)) return false;
  let changed = false;
  for (const block of body.content) {
    if (block?.type === "tool_use" && aliases.has(block.name)) {
      block.name = aliases.get(block.name);
      changed = true;
    }
  }
  return changed;
}

/**
 * Restore aliases on Responses shapes: a stream item, the arguments-done event,
 * and the output list of a buffered body or terminal event.
 */
function restoreResponsesCallNames(body, aliases) {
  if (!(aliases instanceof Map) || !aliases.size || !body) return false;
  let changed = false;
  const calls = [body.item, ...(Array.isArray(body.output) ? body.output : []),
    ...(Array.isArray(body.response?.output) ? body.response.output : [])];
  if (body.type === "response.function_call_arguments.done") calls.push(body);
  for (const call of calls) {
    if (call && aliases.has(call.name)) {
      call.name = aliases.get(call.name);
      changed = true;
    }
  }
  return changed;
}

/**
 * Restore original tool names from the aliases {@link normalizeOpenAIToolNames}
 * produced, so the client never sees the upstream-safe rewrite.
 *
 * For Claude Messages tool_use blocks (`content_block_start` events) the
 * upstream may emit lowercase tool names (`read`, `bash`, ...); Claude Code
 * expects PascalCase (`Read`, `Bash`, ...). When `aliases` is not a Map (or
 * is empty) we still apply the built-in case normalization so the client
 * always receives the canonical casing. When `aliases` is a Map it takes
 * priority: the alias lookup handles decloaking, and any leftover lowercase
 * names without a known alias get bumped through `normalizeClaudeToolName`
 * for consistency with the response translators.
 */
export function restoreOpenAIToolNames(body, aliases) {
  let changed = restoreResponsesCallNames(body, aliases);
  const restoreCalls = (calls) => {
    if (!Array.isArray(calls)) return;
    for (const call of calls) {
      const name = call?.function?.name;
      if (name && aliases instanceof Map && aliases.size && aliases.has(name)) {
        call.function.name = aliases.get(name);
        changed = true;
      }
    }
  };

  if (Array.isArray(body?.choices)) {
    for (const choice of body.choices) {
      restoreCalls(choice?.delta?.tool_calls);
      restoreCalls(choice?.message?.tool_calls);
    }
  }

  // Normalize Claude tool_use block names emitted as lowercase. Covers the
  // passthrough path where the upstream Anthropic-compatible provider sends
  // `read` / `bash` / etc. instead of `Read` / `Bash`.
  const block = body?.content_block;
  if (block && isObject(block) && block.type === "tool_use" && isString(block.name)) {
    const normalized = normalizeClaudeToolName(block.name, aliases instanceof Map ? aliases : null);
    if (normalized !== block.name) {
      body.content_block = { ...block, name: normalized };
      changed = true;
    }
  }

  return changed;
}
