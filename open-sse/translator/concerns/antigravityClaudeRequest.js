import { openaiToClaudeRequest, CLAUDE_OAUTH_TOOL_PREFIX } from "../request/openai-to-claude.js";
import { applyAssistantPrefillPolicy } from "./assistantPrefillPolicy.js";
import { CLAUDE_BLOCK } from "../schema/index.js";

// OpenAI -> Claude format for Antigravity (without system prompt modifications)
export function openaiToClaudeRequestForAntigravity(model, body, stream) {
  const result = openaiToClaudeRequest(model, body, stream);

  // Strip prefix from tool names for Antigravity (doesn't use Claude OAuth)
  if (result.tools && Array.isArray(result.tools)) {
    result.tools = result.tools.map((tool) => {
      if (tool.name && tool.name.startsWith(CLAUDE_OAUTH_TOOL_PREFIX)) {
        return {
          ...tool,
          name: tool.name.slice(CLAUDE_OAUTH_TOOL_PREFIX.length)
        };
      }
      return tool;
    });
  }

  // Strip prefix from tool_use in messages
  if (result.messages && Array.isArray(result.messages)) {
    result.messages = result.messages.map((msg) => {
      if (!msg.content || !Array.isArray(msg.content)) {
        return msg;
      }

      const updatedContent = msg.content.map((block) => {
        if (block.type === CLAUDE_BLOCK.TOOL_USE && block.name && block.name.startsWith(CLAUDE_OAUTH_TOOL_PREFIX)) {
          return {
            ...block,
            name: block.name.slice(CLAUDE_OAUTH_TOOL_PREFIX.length)
          };
        }
        return block;
      });

      return { ...msg, content: updatedContent };
    });
  }

  // Vertex AI (used by Antigravity) rejects conversations ending with an assistant
  // message ("This model does not support assistant message prefill"). Repair the
  // tail like other Claude targets so partial text and tool calls survive (9router #3936).
  applyAssistantPrefillPolicy(result);

  return result;
}
