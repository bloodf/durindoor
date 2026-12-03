// Tool call helper functions for translator.
//
// Stable facade. Every public name below keeps its original import path; the
// implementation lives in owned layers under ./toolCall/:
//
//   names.js          tool-name aliasing (request) and alias restoration (response)
//   schema.js         provider-boundary tool-schema sanitation (OpenRouter patterns)
//   ids.js            call-ID shape, deterministic IDs, encounter-order result
//                     matching, argument coercion, streamed slots, NVIDIA IDs
//   pairing.js        call -> result repair: displaced hoist, ID pairing, synthetics
//   orphans.js        result -> call repair: strip or salvage orphaned results
//   claudeToolType.js Claude `type: "custom"` provider quirks
//
// The request-path order is owned by the callers (translator/index.js,
// handlers/chatCore.js), not by this facade. Both entry sequences run
// ensureToolCallIds before the pairing layer, because pairing matches by ID and
// an ID-less result must first be bound, in encounter order, to its turn's
// oldest unclaimed call. The order of pairing and orphan salvage differs:
// translator/index.js repairs displaced results and fills missing ones before
// it salvages orphans (salvage is skipped for Gemini-family sources), while
// handlers/chatCore.js salvages orphans before it fills missing responses.
// normalizeOpenAIToolNames runs last on OpenAI-bound bodies; its alias map is
// chained with composeToolNameMaps and reversed on the response path by the
// restore* helpers.

export {
  createToolNameAliaser,
  createGeminiToolNameAliaser,
  normalizeOpenAIToolNames,
  composeToolNameMaps,
  restoreGeminiToolNames,
  restoreClaudeToolNames,
  restoreOpenAIToolNames
} from "./toolCall/names.js";

export { normalizeOpenRouterToolSchemas } from "./toolCall/schema.js";

export {
  fallbackToolCallId,
  resolveToolCallSlot,
  generateToolCallId,
  ensureToolCallIds,
  getToolCallIds,
  hasToolResults,
  nvidiaToolCallId,
  normalizeNvidiaToolCallIds
} from "./toolCall/ids.js";

export {
  EMPTY_TOOL_RESULT_TEXT,
  repairDisplacedToolResults,
  fixMissingToolResponses
} from "./toolCall/pairing.js";

export {
  stripOrphanedToolResults,
  salvageOrphanedToolResults
} from "./toolCall/orphans.js";

export {
  defaultClaudeToolType,
  rejectsClaudeCustomToolType,
  stripClaudeCustomToolType,
  shouldDefaultClaudeToolType
} from "./toolCall/claudeToolType.js";
