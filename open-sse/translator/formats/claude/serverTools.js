/**
 * Claude server-tool concern: Anthropic-owned `server_tool_use` identity and
 * nested server-tool model routing.
 *
 * Owns:
 * - `hasForeignClaudeServerToolId`: true only for `server_tool_use` blocks whose
 *   id is not an Anthropic `srvtoolu_*` id. Ordinary `tool_use` ids never match.
 * - `serverToolIdKey`: type-tagged key so removed ids of different runtime types
 *   (number 1 vs string "1") never collide when their results are demoted.
 * - `normalizeClaudeServerToolModels`: strips routing-only `cc/` / `claude/`
 *   prefixes from nested tool models in place; every other tool field is kept.
 *
 * Callers: the `claude.js` facade (passthrough) and `./history.js` (content validity).
 */
import { CLAUDE_BLOCK } from "../../schema/index.js";
import { isObject, isString, runtimeTypeName } from "../../../../src/shared/utils/typeChecks.js";

const CLAUDE_SERVER_TOOL_USE_ID = /^srvtoolu_[a-zA-Z0-9_]+$/;

// Anthropic server_tool_use only; ordinary tool_use IDs must never use this predicate.
export function hasForeignClaudeServerToolId(block) {
  return block?.type === CLAUDE_BLOCK.SERVER_TOOL_USE &&
  (!isString(block.id) || !CLAUDE_SERVER_TOOL_USE_ID.test(block.id));
}

export function serverToolIdKey(id) {
  if (id === null) return "null";
  return isObject(id) ? "object" : `${runtimeTypeName(id)}:${String(id)}`;
}

const CLAUDE_PROVIDER_MODEL_PREFIXES = ["cc/", "claude/"];

/**
 * Strip routing-only Claude provider prefixes from nested server-tool models
 * while preserving every other tool field for Anthropic dispatch.
 */
export function normalizeClaudeServerToolModels(tools) {
  if (!Array.isArray(tools)) return;

  for (const tool of tools) {
    if (!tool || !isObject(tool) || !isString(tool.model)) continue;
    const prefix = CLAUDE_PROVIDER_MODEL_PREFIXES.find((candidate) => tool.model.startsWith(candidate));
    if (prefix) tool.model = tool.model.slice(prefix.length);
  }
}
