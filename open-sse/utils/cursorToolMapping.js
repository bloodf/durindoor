/**
 * OpenCode / OpenAI-compatible tool name mapping for Cursor native tools.
 *
 * Cursor expects native tool names (shell, ls, read, write, grep).
 * OpenCode sends OpenAI-style names (bash, list, glob, read, write, grep).
 */
import { isObject, isRecord, isString } from "../../src/shared/utils/typeChecks.js";

const OPENAI_TO_CURSOR = {
  bash: "shell",
  shell: "shell",
  run_terminal_cmd: "shell",
  execute_command: "shell",
  list: "ls",
  glob: "grep",
  read: "read",
  write: "write",
  grep: "grep",
  edit: "write",
  search: "grep"
};

const CURSOR_TO_OPENAI = {
  shell: "bash",
  run_terminal_cmd: "bash",
  run_terminal_command: "bash",
  run_terminal_command_v2: "bash",
  execute_command: "bash",
  ls: "list",
  list_dir: "list",
  list_dir_v2: "list",
  read: "read",
  read_file: "read",
  read_file_v2: "read",
  write: "write",
  edit_file: "write",
  edit_file_v2: "write",
  grep: "grep",
  ripgrep_search: "grep",
  ripgrep_raw_search: "grep",
  glob_file_search: "glob"
};

function normalizeName(name) {
  return isString(name) ? name.trim() : "";
}

export function toCursorToolName(name) {
  const raw = normalizeName(name);
  if (!raw) return "tool";
  const mapped = OPENAI_TO_CURSOR[raw.toLowerCase()];
  return mapped || raw;
}

export function fromCursorToolName(name) {
  const raw = normalizeName(name);
  if (!raw) return "tool";
  const mapped = CURSOR_TO_OPENAI[raw.toLowerCase()];
  return mapped || raw;
}

export function toCursorToolArgs(toolName, rawArgs) {
  const args = isString(rawArgs) ? rawArgs : JSON.stringify(rawArgs || {});
  const cursorName = toCursorToolName(toolName).toLowerCase();

  if (cursorName !== "shell") return args;

  try {
    const parsed = JSON.parse(args);
    if (parsed && isObject(parsed) && !parsed.command) {
      if (isString(parsed.cmd)) {
        parsed.command = parsed.cmd;
      } else if (isString(parsed.script)) {
        parsed.command = parsed.script;
      }
    }
    return JSON.stringify(parsed);
  } catch {
    return args;
  }
}

export function fromCursorToolArgs(toolName, rawArgs) {
  const openAiName = fromCursorToolName(toolName).toLowerCase();
  const args = isString(rawArgs) ? rawArgs : JSON.stringify(rawArgs || {});

  if (openAiName !== "bash") return args;

  try {
    const parsed = JSON.parse(args);
    if (parsed && isObject(parsed) && !parsed.command) {
      if (isString(parsed.cmd)) {
        parsed.command = parsed.cmd;
      }
    }
    return JSON.stringify(parsed);
  } catch {
    return args;
  }
}

export function isOpenCodeUserAgent(userAgent) {
  return /opencode/i.test(userAgent || "");
}

export function shouldForceAgentMode(userAgent) {
  const ua = userAgent || "";
  return (
    ua.includes("claude-cli") ||
    ua.includes("claude-code") ||
    ua.includes("Claude Code") ||
    isOpenCodeUserAgent(ua));

}

/**
 * Map OpenAI-style tool definitions to Cursor native ClientSideToolV2 enum ids.
 * Enum values verified against cursor-api proto (RUN_TERMINAL_COMMAND_V2=15,
 * EDIT_FILE_V2=38, LIST_DIR_V2=39, READ_FILE_V2=40, RIPGREP_RAW_SEARCH=41,
 * GLOB_FILE_SEARCH=42).
 *
 * Note: arbitrary non-native tools (custom MCP server tools) are a separate,
 * pre-existing limitation of the Cursor route and are not enabled here.
 */
export function getSupportedToolEnumsFromOpenAiTools(tools = []) {
  const defaultSet = [
  15, // RUN_TERMINAL_COMMAND_V2
  40, // READ_FILE_V2
  38, // EDIT_FILE_V2
  39, // LIST_DIR_V2
  41, // RIPGREP_RAW_SEARCH
  42 // GLOB_FILE_SEARCH
  ];

  if (!Array.isArray(tools) || tools.length === 0) {
    return defaultSet;
  }

  const mapping = {
    bash: 15,
    shell: 15,
    run_terminal_cmd: 15,
    execute_command: 15,
    read: 40,
    write: 38,
    edit: 38,
    list: 39,
    ls: 39,
    grep: 41,
    glob: 42
  };

  const enums = new Set();
  for (const tool of tools) {
    const name = String(tool?.function?.name || tool?.name || "").toLowerCase();
    const enumVal = mapping[name];
    if (enumVal) enums.add(enumVal);
  }

  return enums.size > 0 ? [...enums] : defaultSet;
}

// Cursor native tool-call framing markers. Both the singular and the plural
// spelling are accepted, with any extra marker text allowed around the name.
const NATIVE_TOOL_CALL_MARKER = "<\\|[^|]*tool_calls?_(?:begin|end)[^|]*\\|>";
const NATIVE_TOOL_CALL_NAME = /^[A-Za-z0-9_-]+/;

/**
 * Cursor native tool-call framing contract.
 *
 * Cursor's text fallback for tool calls is only honoured inside an explicit
 * frame. A frame opens with a begin marker and closes with the matching end
 * marker:
 *
 *   <|tool_call_begin|>run_terminal_cmd{"command":"ls"}<|tool_call_end|>
 *   <|tool_calls_begin|>run_terminal_cmd{"command":"ls"}<|tool_calls_end|>
 *
 * Inside a frame the first token is the tool name and the arguments must
 * start with a JSON object. The name is mapped to its OpenAI spelling and the
 * arguments keep their parsed shape.
 *
 * Text outside a frame is never a tool call. Prose that merely mentions a
 * tool name next to a JSON object stays prose, so the caller can return it as
 * the assistant's answer instead of running it. A frame that is never closed
 * still yields at most one call, because the opening marker is explicit on
 * its own.
 *
 * The only caller is the buffered legacy Cursor chat fallback
 * (`CursorExecutor.transformProtobufToJSON`), which uses this when the
 * protobuf frames carried no tool call of their own. The AgentService and
 * SSE paths never infer tool calls from text.
 */
export function parseNativeToolCallsFromText(text) {
  if (!isString(text)) return [];

  const results = [];
  const seen = new Set();

  for (const frame of readNativeToolCallFrames(text)) {
    const call = readFramedNativeToolCall(frame);
    if (!call) continue;

    const openAiName = fromCursorToolName(call.name);
    const args = fromCursorToolArgs(call.name, call.raw);
    const key = `${openAiName}:${args}`;
    if (seen.has(key)) continue;
    seen.add(key);

    results.push({
      id: `cursor-native-${results.length + 1}`,
      type: "function",
      function: {
        name: openAiName,
        arguments: args
      }
    });
  }

  return results;
}

/**
 * Split the marked frames out of the text. Each frame is the text between a
 * begin marker and the end marker that closes it; a begin marker that is not
 * closed owns the text up to the next marker.
 *
 * @param {string} text
 * @returns {string[]}
 */
function readNativeToolCallFrames(text) {
  const markerPattern = new RegExp(NATIVE_TOOL_CALL_MARKER, "gi");
  const markers = [];
  let markerMatch;
  while ((markerMatch = markerPattern.exec(text)) !== null) {
    markers.push({
      index: markerMatch.index,
      length: markerMatch[0].length,
      opens: markerMatch[0].toLowerCase().includes("_begin")
    });
  }

  const frames = [];
  let index = 0;
  while (index < markers.length) {
    const opener = markers[index];
    if (!opener.opens) {
      index += 1;
      continue;
    }

    const next = markers[index + 1];
    const bodyEnd = next ? next.index : text.length;
    frames.push(text.slice(opener.index + opener.length, bodyEnd));
    // A closing marker ends the frame; another opener starts the next one.
    index = next && !next.opens ? index + 2 : index + 1;
  }

  return frames;
}

/**
 * Read the tool name and the raw JSON arguments from one marked frame.
 *
 * @param {string} frame
 * @returns {{ name: string, raw: string } | null}
 */
function readFramedNativeToolCall(frame) {
  const body = frame.trimStart();
  const nameMatch = NATIVE_TOOL_CALL_NAME.exec(body);
  if (!nameMatch) return null;

  const name = nameMatch[0];
  const args = body.slice(name.length).trimStart();
  if (!args.startsWith("{")) return null;

  const raw = readJsonObjectText(args);
  if (!raw) return null;

  return { name, raw };
}

/**
 * Read the balanced JSON object at the start of the text. Returns null when
 * the text does not hold one complete JSON object.
 *
 * @param {string} text
 * @returns {string | null}
 */
function readJsonObjectText(text) {
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];

    if (inString) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === "\"") inString = false;
      continue;
    }

    if (char === "\"") inString = true;
    else if (char === "{") depth += 1;
    else if (char === "}") {
      depth -= 1;
      if (depth === 0) {
        const raw = text.slice(0, index + 1);
        try {
          const parsed = JSON.parse(raw);
          return isRecord(parsed) ? raw : null;
        } catch {
          return null;
        }
      }
    }
  }

  return null;
}