/** Target-wire shape checks append ordered errors without normalizing or stripping.
 * The facade owns root checks, leak detection and target dispatch. */
import { ROLE, GEMINI_ROLE, OPENAI_BLOCK, CLAUDE_BLOCK } from "../schema/index.js";
import { isNumber, isObject, isString } from "../../../src/shared/utils/typeChecks.js";

const OPENAI_ROLES = new Set([
ROLE.USER,
ROLE.ASSISTANT,
ROLE.TOOL,
ROLE.SYSTEM,
ROLE.DEVELOPER]
);
const CLAUDE_ROLES = new Set([ROLE.USER, ROLE.ASSISTANT]);
const GEMINI_ROLES = new Set([GEMINI_ROLE.USER, GEMINI_ROLE.MODEL]);
const CLAUDE_BLOCK_TYPES = new Set([
...Object.values(CLAUDE_BLOCK),
// Extended Claude-compatible blocks emitted by some clients / tool systems.
"mcp_tool_use",
"mcp_tool_result",
"search_result",
"code_execution_tool_result"]
);
const OPENAI_CONTENT_TYPES = new Set([
OPENAI_BLOCK.TEXT,
OPENAI_BLOCK.IMAGE_URL,
OPENAI_BLOCK.IMAGE,
OPENAI_BLOCK.INPUT_AUDIO,
OPENAI_BLOCK.AUDIO_URL,
OPENAI_BLOCK.FILE,
"video_url",
"video",
"input_video"]
);

function pushError(errors, path, message) {
  errors.push({ path, message });
}

export function validateKiro(body, errors) {
  const state = body.conversationState;
  if (!state || !isObject(state) || Array.isArray(state)) {
    pushError(errors, "conversationState", "Kiro conversationState object is required");
    return;
  }

  if (!isString(state.conversationId) || !state.conversationId.trim()) {
    pushError(errors, "conversationState.conversationId", "Kiro conversationId string is required");
  }
  const input = state.currentMessage?.userInputMessage;
  if (!input || !isObject(input) || Array.isArray(input)) {
    pushError(
      errors,
      "conversationState.currentMessage.userInputMessage",
      "Kiro current userInputMessage object is required"
    );
  } else {
    if (!isString(input.modelId) || !input.modelId.trim()) {
      pushError(
        errors,
        "conversationState.currentMessage.userInputMessage.modelId",
        "Kiro modelId string is required"
      );
    }
    if (!isString(input.content)) {
      pushError(
        errors,
        "conversationState.currentMessage.userInputMessage.content",
        "Kiro content must be a string"
      );
    }
  }

  if (!Array.isArray(state.history)) {
    pushError(errors, "conversationState.history", "Kiro history must be an array");
  } else {
    state.history.forEach((item, index) => {
      if (!item || !isObject(item) || Array.isArray(item)) {
        pushError(errors, `conversationState.history[${index}]`, "Kiro history item must be an object");
      }
    });
  }
}

// ---- Format-specific validators -------------------------------------------------

export function validateOpenAI(body, errors) {
  if (
  body.model === null ||
  body.model === undefined ||
  !isString(body.model) && !isObject(body.model))
  {
    pushError(errors, "model", "model is required for openai target");
  }
  if (!Array.isArray(body.messages) || body.messages.length === 0) {
    pushError(
      errors,
      "messages",
      "messages[] is required and must be non-empty for openai target"
    );
    return;
  }
  body.messages.forEach((msg, i) => {
    const p = `messages[${i}]`;
    if (!msg || !isObject(msg)) {
      pushError(errors, p, "message must be an object");
      return;
    }
    const m = msg;
    if (!isString(m.role) || m.role.length === 0 || !OPENAI_ROLES.has(m.role)) {
      pushError(
        errors,
        `${p}.role`,
        `role must be one of ${[...OPENAI_ROLES].join("|")}`
      );
    }
    if (m.role === ROLE.ASSISTANT) {
      // Assistant must have content or tool_calls.
      const hasContent =
      m.content !== undefined &&
      !(isString(m.content) && m.content === "");
      const hasToolCalls =
      Array.isArray(m.tool_calls) && m.tool_calls.length > 0;
      if (!hasContent && !hasToolCalls) {
        pushError(
          errors,
          `${p}.content`,
          "assistant message must have content or tool_calls"
        );
      }
    } else if (m.role === ROLE.TOOL) {
      if (m.tool_call_id === null || m.tool_call_id === undefined || !isString(m.tool_call_id)) {
        pushError(
          errors,
          `${p}.tool_call_id`,
          "tool message requires string tool_call_id"
        );
      }
    } else {
      if (m.content === undefined) {
        pushError(
          errors,
          `${p}.content`,
          `${m.role} message requires content`
        );
      }
    }
    // Array content block type check
    if (Array.isArray(m.content)) {
      m.content.forEach((block, j) => {
        if (!block || !isObject(block)) return;
        const b = block;
        if (b.type && !OPENAI_CONTENT_TYPES.has(b.type)) {
          pushError(
            errors,
            `${p}.content[${j}].type`,
            `unsupported openai content type "${b.type}"`
          );
        }
      });
    }
  });
  if (Array.isArray(body.tools)) {
    body.tools.forEach((tool, i) => {
      const p = `tools[${i}]`;
      if (!tool || !isObject(tool)) {
        pushError(errors, p, "tool must be an object");
        return;
      }
      const t = tool;
      if (t.type === OPENAI_BLOCK.FUNCTION) {
        if (!t.function || !isObject(t.function)) {
          pushError(
            errors,
            `${p}.function`,
            "function tool requires .function object"
          );
        } else {
          const fn = t.function;
          if (!isString(fn.name) || fn.name.length === 0) {
            pushError(
              errors,
              `${p}.function.name`,
              "function tool requires .function.name string"
            );
          }
          // parameters must be a plain object (JSON Schema) — null/undefined allowed
          if (
          fn.parameters != null && !isObject(
            fn.parameters))
          {
            pushError(
              errors,
              `${p}.function.parameters`,
              "function tool .function.parameters must be an object"
            );
          }
        }
      }
    });
  }
}

export function validateClaude(body, errors) {
  if (
  body.model === null ||
  body.model === undefined ||
  !isString(body.model) && !isObject(body.model))
  {
    pushError(errors, "model", "model is required for claude target");
  }
  // max_tokens is mandatory for Anthropic Messages API.
  if (
  body.max_tokens === null ||
  body.max_tokens === undefined ||
  !isNumber(body.max_tokens) && !isString(body.max_tokens))
  {
    pushError(errors, "max_tokens", "max_tokens is required for claude target");
  }
  if (!Array.isArray(body.messages) || body.messages.length === 0) {
    pushError(
      errors,
      "messages",
      "messages[] is required and must be non-empty for claude target"
    );
  } else {
    body.messages.forEach((msg, i) => {
      const p = `messages[${i}]`;
      if (!msg || !isObject(msg)) {
        pushError(errors, p, "message must be an object");
        return;
      }
      const m = msg;
      if (!isString(m.role) || m.role.length === 0 || !CLAUDE_ROLES.has(m.role)) {
        pushError(
          errors,
          `${p}.role`,
          `role must be one of ${[...CLAUDE_ROLES].join("|")}`
        );
      }
      // content can be a string or an array of blocks
      if (Array.isArray(m.content)) {
        m.content.forEach((block, j) => {
          if (!block || !isObject(block)) return;
          const b = block;
          if (b.type && !CLAUDE_BLOCK_TYPES.has(b.type)) {
            pushError(
              errors,
              `${p}.content[${j}].type`,
              `unsupported claude content type "${b.type}"`
            );
          }
        });
      }
    });
  }
  // system: string OR array of {type:"text", text:string}
  if (body.system != null) {
    if (!isString(body.system) && !Array.isArray(body.system)) {
      pushError(
        errors,
        "system",
        "system must be string or array of text blocks"
      );
    } else if (Array.isArray(body.system)) {
      body.system.forEach((block, i) => {
        if (
        !block || !isObject(
          block) ||
        block.type && block.type !== "text")
        {
          pushError(
            errors,
            `system[${i}]`,
            'system block must be {type:"text", text:string}'
          );
        }
      });
    }
  }
  if (Array.isArray(body.tools)) {
    body.tools.forEach((tool, i) => {
      const p = `tools[${i}]`;
      if (!tool || !isObject(tool)) {
        pushError(errors, p, "tool must be an object");
        return;
      }
      const t = tool;
      if (!isString(t.name) || t.name.length === 0) {
        pushError(errors, `${p}.name`, "claude tool requires .name string");
      }
      if (t.input_schema != null && !isObject(t.input_schema)) {
        pushError(
          errors,
          `${p}.input_schema`,
          "input_schema must be an object"
        );
      }
    });
  }
}

export function validateGemini(body, errors) {
  if (
  body.model === null ||
  body.model === undefined ||
  !isString(body.model) && !isObject(body.model))
  {
    pushError(errors, "model", "model is required for gemini/vertex target");
  }
  // Cloud Code envelopes (Gemini-CLI / Antigravity) nest the actual Gemini
  // payload under body.request, while model stays at the top level. Resolve
  // the payload root for contents/parts validation without mutating body.
  const root =
  body.request && isObject(body.request) ?
  body.request :
  body;
  const contentsPath = root === body.request ? "request.contents" : "contents";
  if (!Array.isArray(root.contents) || root.contents.length === 0) {
    pushError(
      errors,
      contentsPath,
      "contents[] is required and must be non-empty for gemini/vertex target"
    );
    return;
  }
  root.contents.forEach((msg, i) => {
    const p = `${contentsPath}[${i}]`;
    if (!msg || !isObject(msg)) {
      pushError(errors, p, "content must be an object");
      return;
    }
    const m = msg;
    if (!isString(m.role) || m.role.length === 0 || !GEMINI_ROLES.has(m.role)) {
      pushError(
        errors,
        `${p}.role`,
        `role must be one of ${[...GEMINI_ROLES].join("|")}`
      );
    }
    if (!Array.isArray(m.parts) || m.parts.length === 0) {
      pushError(
        errors,
        `${p}.parts`,
        "gemini content requires non-empty parts[]"
      );
    }
  });
}

export function validateOpenAIResponses(body, errors) {
  if (
  body.model === null ||
  body.model === undefined ||
  !isString(body.model) && !isObject(body.model))
  {
    pushError(errors, "model", "model is required for openai-responses target");
  }
  const hasInput = isString(body.input) || Array.isArray(body.input) && body.input.length > 0;
  const hasMessages = Array.isArray(body.messages) && body.messages.length > 0;
  if (!hasInput && !hasMessages) {
    pushError(
      errors,
      "input",
      "openai-responses target requires input text, input[] or messages[]"
    );
  }
  if (body.tools != null) {
    if (!Array.isArray(body.tools)) {
      pushError(errors, "tools", "tools must be an array");
    } else {
      body.tools.forEach((tool, i) => {
        const p = `tools[${i}]`;
        if (!tool || !isObject(tool)) {
          pushError(errors, p, "tool must be an object");
          return;
        }
        const t = tool;
        // Responses API uses a FLATTENED function tool shape:
        //   { type: "function", name, description, parameters, strict }
        // (not the Chat Completions nested { type: "function", function: {...} }).
        // The request translator emits the flattened shape, so validate for a
        // resolvable name. Tolerate a nested .function.name so no upstream path regresses.
        if (t.type === OPENAI_BLOCK.FUNCTION) {
          const name =
          isString(t.name) && t.name ||
          t.function && isString(t.function.name) && t.function.name ||
          "";
          if (name.trim() === "") {
            pushError(
              errors,
              `${p}.name`,
              "function tool requires a non-empty .name (Responses API flattened function tool shape)"
            );
          }
        }
      });
    }
  }
}

const COMMANDCODE_ROLES = new Set([ROLE.USER, ROLE.ASSISTANT, ROLE.TOOL]);

// CommandCode wraps the chat under { memory, config, params }: model and
// messages live in params, and every message carries an array of AI SDK blocks.
export function validateCommandCode(body, errors) {
  const params = body.params;
  if (!params || !isObject(params)) {
    pushError(errors, "params", "params object is required for commandcode target");
    return;
  }
  if (!isString(params.model) || params.model === "") {
    pushError(errors, "params.model", "params.model is required for commandcode target");
  }
  if (!Array.isArray(params.messages) || params.messages.length === 0) {
    pushError(errors, "params.messages", "params.messages[] is required and must be non-empty for commandcode target");
    return;
  }
  params.messages.forEach((msg, i) => {
    const p = `params.messages[${i}]`;
    if (!msg || !isObject(msg)) {
      pushError(errors, p, "message must be an object");
      return;
    }
    if (!COMMANDCODE_ROLES.has(msg.role)) {
      pushError(errors, `${p}.role`, `role must be one of ${[...COMMANDCODE_ROLES].join("|")}`);
    }
    if (!Array.isArray(msg.content)) {
      pushError(errors, `${p}.content`, "content must be an array of blocks");
    }
  });
}

