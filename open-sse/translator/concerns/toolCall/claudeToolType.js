import { FORMATS } from "../../formats.js";

/**
 * Claude tool `type` discriminator layer.
 *
 * Owns provider quirks for the Claude-format `type: "custom"` field: opt-in
 * defaulting for gateways that require it (MiniMax `requireClaudeToolType`),
 * and operator-listed stripping for endpoints that reject it. Returns new
 * arrays; tools that need no change keep their reference.
 */

/**
 * Set `type: "custom"` on every Claude-format tool entry that omits one. The
 * Claude tool schema accepts a `type` field and strict gateways (e.g., MiniMax)
 * reject legacy payloads that omit it with HTTP 400.
 *
 * @param {Array<object>} tools - Tool definitions from a Claude-format body.
 * @returns {Array<object>} Tools with `type: "custom"` filled in where missing.
 */
export function defaultClaudeToolType(tools) {
  return tools.map(tool => tool?.type ? tool : { ...tool, type: "custom" });
}

/**
 * Whether the operator listed this provider id as one whose Anthropic-compatible
 * endpoint rejects `type: "custom"` with HTTP 400 "unknown variant `custom`"
 * (OmniRoute #20335). Read per call; unset lists nothing.
 *
 * @param {string} provider - Provider id, including a compatible node's full id.
 * @param {Record<string, string|undefined>} [env]
 * @returns {boolean}
 */
export function rejectsClaudeCustomToolType(provider, env = process.env) {
  return String(env.DURINDOOR_CLAUDE_TOOL_TYPE_REJECTING_PROVIDERS ?? "").
  split(",").some((id) => id.trim() !== "" && id.trim() === provider);
}

/**
 * Drop only the `type: "custom"` discriminator; typed server tools keep theirs.
 *
 * @param {Array<object>} tools - Tool definitions from a Claude-format body.
 * @returns {Array<object>} Tools without the custom discriminator.
 */
export function stripClaudeCustomToolType(tools) {
  return tools.map((tool) => {
    if (tool?.type !== "custom") return tool;
    const { type: _type, ...rest } = tool;
    return rest;
  });
}

/**
 * Whether Claude-format tools need explicit `type` defaulting before dispatch.
 *
 * Only gateways that declare the `requireClaudeToolType` quirk (MiniMax,
 * MiniMax-CN) reject typeless tools. Applying the default globally breaks
 * Claude-format endpoints that only accept the legacy typeless tool shape —
 * DeepSeek's Anthropic-compatible endpoint answers HTTP 400
 * "unknown variant `custom`" and every Claude Code request routed there fails
 * (#3905).
 *
 * Contract for `quirks.requireClaudeToolType`:
 *   - Truthy   → this helper returns `true`; `defaultClaudeToolType` runs and
 *               fills in `type: "custom"` for typeless tools.
 *   - Falsy /  → this helper returns `false`; the body keeps whatever the
 *     absent     upstream client sent (legacy typeless shape stays intact for
 *               endpoints that only accept it).
 *
 * This is the scoped replacement for the prior unconditional behavior
 * (any Claude-format body received `type: "custom"` regardless of provider).
 *
 * @param {string} provider - Provider id used to look up `PROVIDERS`.
 * @param {string} finalFormat - Resolved upstream format (compared against `FORMATS.CLAUDE`).
 * @param {Array<object>} tools - Tool definitions carried by the request body.
 * @param {object} PROVIDERS - Provider registry map (id → provider definition).
 * @returns {boolean} `true` when the provider explicitly opts in via the quirk.
 */
export function shouldDefaultClaudeToolType(provider, finalFormat, tools, PROVIDERS) {
  return (
    finalFormat === FORMATS.CLAUDE
    && Array.isArray(tools)
    && PROVIDERS?.[provider]?.quirks?.requireClaudeToolType === true
  );
}
