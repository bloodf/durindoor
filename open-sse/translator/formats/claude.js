/**
 * Claude format facade: the stable import surface for Claude-wire request
 * preparation and ordered orchestration of the owned concerns below.
 *
 * - `./claude/cache.js`        cache anchoring, TTL selection, four-breakpoint cap, TTL order
 * - `./claude/history.js`      nameless-tool removal, content validity, tool ordering,
 *                              trailing thinking/user-turn repair
 * - `./claude/thinking.js`     thinking budget reconciliation, placeholders, tool_choice vs thinking
 * - `./claude/serverTools.js`  Anthropic server_tool_use identity and nested tool models
 *
 * `prepareClaudeRequest` and `normalizeClaudePassthrough` stay here so their pass
 * sequencing is read in one place; the public exports below are unchanged.
 */
import { DEFAULT_THINKING_CLAUDE_SIGNATURE } from "../../config/defaultThinkingSignature.js";
import { ROLE, CLAUDE_BLOCK } from "../schema/index.js";
import { adjustMaxTokens } from "./maxTokens.js";
import { applyCloaking } from "../../utils/claudeCloaking.js";
import { resolveSessionId } from "../../utils/sessionManager.js";
import { isValidClaudeSignature } from "../../utils/claudeSignature.js";
import { isClaudeModel } from "../../providers/models/helpers.js";
import { isLegacyHaikuModel } from "../../providers/capabilities.js";
import { resolveClaudeCacheTtl } from "../../config/runtimeConfig.js";
import { isObject, isRecord, isString } from "../../utils/typeChecks.js";
import { applyAssistantPrefillPolicy } from "../concerns/assistantPrefillPolicy.js";
import { getClaudeProviderQuirks } from "../concerns/claudeProviderQuirks.js";
import { flattenRootCombinators, toClaudeInputSchema } from "../concerns/claudeInputSchema.js";
import {
  CACHE_CONTROL_5M,
  capCacheControlBlocks,
  conversationCacheControl,
  enforceCacheTtlOrder,
  hoistToolResultCacheMarkers,
  lastCacheableToolIndex,
  normalizesToolResultCacheMarkers,
  raiseConversationCacheTtl,
  validCacheMarker
} from "./claude/cache.js";
import {
  demoteUnpairedToolResult,
  dropTrailingHistoricalThinking,
  enforcesTrailingThinkingRule,
  ensureTrailingUserTurn,
  fixToolUseOrdering,
  hasValidContent,
  mergeAdjacentUserTurns,
  normalizeMessageContent,
  ownContentBlocks,
  removeNamelessToolHistory
} from "./claude/history.js";
import {
  buildThinkingPlaceholder,
  enforceClaudeToolChoiceThinking,
  handlesThinkingBlocks,
  isAdaptiveThinkingModel,
  reconcileClaudeThinkingBudget
} from "./claude/thinking.js";
import { hasForeignClaudeServerToolId, normalizeClaudeServerToolModels, serverToolIdKey } from "./claude/serverTools.js";

// Public surface kept stable for existing importers of formats/claude.js.
export { anchorClaudeCache, hoistToolResultCacheMarkers, normalizesToolResultCacheMarkers } from "./claude/cache.js";
export { ensureTrailingUserTurn, fixToolUseOrdering, hasValidContent, removeNamelessOpenAIToolHistory } from "./claude/history.js";
export { enforceClaudeToolChoiceThinking, reconcileClaudeThinkingBudget } from "./claude/thinking.js";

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
/**
 * A lifted instruction turn leaves messages[], so its `output_config` moves to
 * the top-level parameter. An explicit top-level value wins.
 */
function liftOutputConfig(body, message) {
  if (body.output_config == null && isRecord(message.output_config)) {
    body.output_config = message.output_config;
  }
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
  !getClaudeProviderQuirks(provider).preserveNativeClaudeThinking;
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
  const providerQuirks = getClaudeProviderQuirks(provider);
  const dropsClaudeCacheControl = providerQuirks.dropClaudeCacheControl ||
  provider === "ollama" ||
  provider === "ollama-local";
  const allowCacheControl = !dropsClaudeCacheControl;
  // Most MiniMax Claude-compatible models reject Anthropic output_config, but
  // M3.1 accepts its native effort and JSON schema format.
  const preserveOutputConfig = providerQuirks.preserveOutputConfigModels?.includes(body.model);
  if (providerQuirks.dropOutputConfig && !preserveOutputConfig) {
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
    const supportedToolTypes = providerQuirks.claudeSupportedToolTypes;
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
