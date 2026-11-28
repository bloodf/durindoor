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
const NATIVE_TOOL_CALL_NAME = /[A-Za-z0-9_-]+/y;
const NATIVE_TOOL_CALL_SPACE = /\s*/y;
const NO_MARKERS = [];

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
 * The frame ends where its JSON object ends. A framing marker that appears
 * inside that object, inside a string value, is argument content and not a
 * boundary: the object is read in full before the next marker is interpreted,
 * so a literal marker in an argument string is preserved instead of
 * truncating the call.
 *
 * Linear scan contract. Markers are collected once into a shared list. Each
 * frame scans only its own JSON object, in the original text, from that
 * object's absolute offset. The list is not copied, and the tail of the text
 * is not copied for the scan. A cursor into the list starts at the first
 * marker after the opener and only moves forward. The next frame starts at
 * the next opening marker at or after this object's end. Adjacent marked
 * calls therefore do work proportional to the text length and the marker
 * count. A marker outside a JSON string still ends that object, so a
 * malformed frame stops at its next marker and a later marked call can be
 * read.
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
 * Read the framing markers in the text, in order.
 *
 * @param {string} text
 * @returns {{ index: number, length: number, opens: boolean }[]}
 */
function readNativeToolCallMarkers(text) {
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

  return markers;
}

/**
 * Split the marked frames out of the text. Each frame is the text between a
 * begin marker and the end of the JSON object that holds its arguments; the
 * next begin marker after that point opens the next frame.
 *
 * The marker cursor only moves forward. See the linear scan contract above.
 *
 * @param {string} text
 * @returns {string[]}
 */
function readNativeToolCallFrames(text) {
  const markers = readNativeToolCallMarkers(text);
  const frames = [];
  let index = 0;

  while (index < markers.length) {
    const opener = markers[index];
    if (!opener.opens) {
      index += 1;
      continue;
    }

    const markerIndex = index + 1;
    const bodyStart = opener.index + opener.length;
    const extent = readFrameBodyEnd(text, bodyStart, markers, markerIndex);
    frames.push(text.slice(bodyStart, extent.end));

    index = readNextOpeningMarker(markers, extent.end, extent.nextMarker);
  }

  return frames;
}

/**
 * Find the next opening marker that starts at or after the given position.
 *
 * @param {{ index: number, opens: boolean }[]} markers
 * @param {number} position
 * @param {number} from
 * @returns {number} the marker index, or the marker count when there is none
 */
function readNextOpeningMarker(markers, position, from) {
  for (let index = from; index < markers.length; index += 1) {
    const marker = markers[index];
    if (marker.index < position) continue;
    if (marker.opens) return index;
  }

  return markers.length;
}

/**
 * Read where the body of a frame ends, and where the marker cursor resumes.
 *
 * The body is the tool name followed by a JSON object, and it ends where that
 * object ends. The shared marker list is the boundary set for that read: a
 * marker outside the JSON strings ends the object, a marker inside a string
 * value is argument content and does not. The scan starts at the object's
 * absolute offset and does not copy the marker list or the text after the
 * object.
 *
 * When the object cannot be read, the body ends at the first marker after
 * the opener (or the end of the text). The cursor stays on that marker so a
 * later opening marker can still start a frame.
 *
 * @param {string} text
 * @param {number} bodyStart
 * @param {{ index: number }[]} markers
 * @param {number} markerIndex the first marker after the opening marker
 * @returns {{ end: number, nextMarker: number }}
 */
function readFrameBodyEnd(text, bodyStart, markers, markerIndex) {
  const fallback = {
    end: markerIndex < markers.length ? markers[markerIndex].index : text.length,
    nextMarker: markerIndex
  };

  const nameStart = skipToolCallSpace(text, bodyStart);
  const name = readToolName(text, nameStart);
  if (!name) return fallback;

  const argsStart = skipToolCallSpace(text, nameStart + name.length);
  if (text[argsStart] !== "{") return fallback;

  const scanned = readJsonObjectText(text, argsStart, markers, markerIndex);
  if (!scanned) return fallback;

  return { end: scanned.end, nextMarker: scanned.nextMarker };
}

/**
 * Read the tool name at the given position.
 *
 * @param {string} text
 * @param {number} start
 * @returns {string}
 */
function readToolName(text, start) {
  NATIVE_TOOL_CALL_NAME.lastIndex = start;
  const match = NATIVE_TOOL_CALL_NAME.exec(text);
  return match ? match[0] : "";
}

/**
 * Skip the whitespace at the given position.
 *
 * @param {string} text
 * @param {number} start
 * @returns {number}
 */
function skipToolCallSpace(text, start) {
  NATIVE_TOOL_CALL_SPACE.lastIndex = start;
  const match = NATIVE_TOOL_CALL_SPACE.exec(text);
  return start + match[0].length;
}

/**
 * Read the tool name and the raw JSON arguments from one marked frame.
 *
 * @param {string} frame
 * @returns {{ name: string, raw: string } | null}
 */
function readFramedNativeToolCall(frame) {
  const body = frame.trimStart();
  const name = readToolName(body, 0);
  if (!name) return null;

  const args = body.slice(name.length).trimStart();
  if (!args.startsWith("{")) return null;

  const scanned = readJsonObjectText(args);
  if (!scanned) return null;

  return { name, raw: scanned.raw };
}

/**
 * Read the balanced JSON object that starts at `start` in `text`. Returns
 * null when that offset does not hold one complete JSON object.
 *
 * `markers` is the shared framing-marker list. `markerIndex` is the first
 * marker that may fall inside this object, and the returned `nextMarker`
 * is the first marker at or after the object's end. The cursor only moves
 * forward. A marker that is not inside a JSON string ends the object, so
 * the arguments are incomplete. A marker inside a string value is argument
 * content and does not end the object. Characters after the object are not
 * read.
 *
 * The frame parser calls this on an already bounded frame with no markers.
 *
 * @param {string} text
 * @param {number} [start] absolute offset of the opening brace
 * @param {{ index: number }[] | null} [markers]
 * @param {number} [markerIndex]
 * @returns {{ raw: string, end: number, nextMarker: number } | null}
 */
function readJsonObjectText(text, start = 0, markers = null, markerIndex = 0) {
  const markerList = markers || NO_MARKERS;
  let cursor = markerIndex;
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let index = start; index < text.length; index += 1) {
    while (cursor < markerList.length && markerList[cursor].index < index) {
      cursor += 1;
    }
    if (!inString && cursor < markerList.length && markerList[cursor].index === index) {
      return null;
    }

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
        const end = index + 1;
        let nextMarker = cursor;
        while (nextMarker < markerList.length && markerList[nextMarker].index < end) {
          nextMarker += 1;
        }
        const raw = text.slice(start, end);
        try {
          const parsed = JSON.parse(raw);
          return isRecord(parsed) ? { raw, end, nextMarker } : null;
        } catch {
          return null;
        }
      }
    }
  }

  return null;
}