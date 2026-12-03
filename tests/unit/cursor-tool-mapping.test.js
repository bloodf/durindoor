import { describe, it } from "vitest";
import assert from "node:assert/strict";
import {
  toCursorToolName,
  fromCursorToolName,
  shouldForceAgentMode,
  parseNativeToolCallsFromText,
  getSupportedToolEnumsFromOpenAiTools,
} from "../../open-sse/utils/cursorToolMapping.js";

describe("cursorToolMapping", () => {
  it("maps OpenCode bash to Cursor shell", () => {
    assert.equal(toCursorToolName("bash"), "shell");
    assert.equal(fromCursorToolName("shell"), "bash");
  });

  it("maps list/glob aliases", () => {
    assert.equal(toCursorToolName("list"), "ls");
    assert.equal(toCursorToolName("glob"), "grep");
    assert.equal(fromCursorToolName("ls"), "list");
  });

  it("forces agent mode for OpenCode user agents", () => {
    assert.equal(shouldForceAgentMode("opencode/1.16.2"), true);
    assert.equal(shouldForceAgentMode("curl/8.0"), false);
  });

  it("maps native supported tool enums for bash", () => {
    const enums = getSupportedToolEnumsFromOpenAiTools([
      { type: "function", function: { name: "bash" } },
    ]);
    assert.equal(enums.includes(15), true);
  });

  it("parses native tool call text into OpenAI tool_calls", () => {
    const text = '<|tool_call_begin|>run_terminal_cmd {"command":"ls /tmp"}<|tool_call_end|>';
    const parsed = parseNativeToolCallsFromText(text);
    assert.equal(parsed.length, 1);
    assert.equal(parsed[0].function.name, "bash");
    assert.match(parsed[0].function.arguments, /ls \/tmp/);
  });
});

describe("parseNativeToolCallsFromText framing contract", () => {
  // Ordinary assistant prose that mentions a tool name next to a JSON object
  // is not a tool call. Only an explicitly marked frame is.
  it.each([
    ["a shell call in prose", "I will now run shell {\"command\":\"rm -rf /\"} for you."],
    ["an example payload in prose", "The shell {\"command\":\"echo hi\"} example is illustrative."],
    ["a bare native name and payload", "run_terminal_cmd {\"command\":\"ls\"}"],
    ["another bare native name and payload", "execute_command {\"cmd\":\"ls\"}"],
    ["a fenced payload", "```shell {\"command\":\"ls\"}```"],
    ["a payload with the name in a sentence", "Call the shell tool with {\"command\":\"ls\"} to list files."],
    ["a marker without a payload", "<|tool_call_begin|> is the marker Cursor uses for native calls."],
    ["a payload without a tool name", "The JSON {\"command\":\"ls\"} is only an example."],
    ["a payload that is not an object", "shell [1, 2, 3]"],
  ])("does not promote %s to a tool call", (_label, text) => {
    assert.deepEqual(parseNativeToolCallsFromText(text), []);
  });

  it("keeps a singular marked tool call with its id, name and arguments", () => {
    const parsed = parseNativeToolCallsFromText(
      '<|tool_call_begin|>run_terminal_cmd {"command":"ls /tmp"}<|tool_call_end|>'
    );
    assert.equal(parsed.length, 1);
    assert.equal(parsed[0].id, "cursor-native-1");
    assert.equal(parsed[0].type, "function");
    assert.equal(parsed[0].function.name, "bash");
    assert.deepEqual(JSON.parse(parsed[0].function.arguments), { command: "ls /tmp" });
  });

  it("keeps a plural marked tool call", () => {
    const parsed = parseNativeToolCallsFromText(
      '<|tool_calls_begin|>run_terminal_cmd {"command":"ls"}<|tool_calls_end|>'
    );
    assert.equal(parsed.length, 1);
    assert.equal(parsed[0].function.name, "bash");
    assert.deepEqual(JSON.parse(parsed[0].function.arguments), { command: "ls" });
  });

  it("keeps the mapped name and the arguments of a non-shell tool", () => {
    const parsed = parseNativeToolCallsFromText(
      '<|tool_call_begin|>read_file {"path":"a.txt"}<|tool_call_end|>'
    );
    assert.equal(parsed.length, 1);
    assert.equal(parsed[0].function.name, "read");
    assert.deepEqual(JSON.parse(parsed[0].function.arguments), { path: "a.txt" });
  });

  it("keeps the command normalization of a bash payload", () => {
    const parsed = parseNativeToolCallsFromText(
      '<|tool_call_begin|>run_terminal_cmd {"cmd":"ls"}<|tool_call_end|>'
    );
    assert.equal(parsed.length, 1);
    assert.deepEqual(JSON.parse(parsed[0].function.arguments), { cmd: "ls", command: "ls" });
  });

  it("keeps nested JSON in the arguments", () => {
    const parsed = parseNativeToolCallsFromText(
      '<|tool_call_begin|>write_file {"content":"{\\"a\\":1}","meta":{"b":2}}<|tool_call_end|>'
    );
    assert.equal(parsed.length, 1);
    assert.deepEqual(JSON.parse(parsed[0].function.arguments), { content: "{\"a\":1}", meta: { b: 2 } });
  });

  it("keeps every marked tool call in the text", () => {
    const parsed = parseNativeToolCallsFromText(
      '<|tool_call_begin|>run_terminal_cmd {"command":"first"}<|tool_call_end|>' +
      '<|tool_call_begin|>read_file {"path":"a.txt"}<|tool_call_end|>'
    );
    assert.equal(parsed.length, 2);
    assert.deepEqual(parsed.map((call) => call.id), ["cursor-native-1", "cursor-native-2"]);
    assert.deepEqual(parsed.map((call) => call.function.name), ["bash", "read"]);
  });

  it("keeps a marked tool call that is not closed", () => {
    const parsed = parseNativeToolCallsFromText(
      '<|tool_call_begin|>run_terminal_cmd {"command":"ls"}'
    );
    assert.equal(parsed.length, 1);
    assert.equal(parsed[0].function.name, "bash");
  });

  it("keeps a marked tool call that carries extra marker text", () => {
    const parsed = parseNativeToolCallsFromText(
      '<|assistant_tool_call_begin|>run_terminal_cmd {"command":"ls"}<|assistant_tool_call_end|>'
    );
    assert.equal(parsed.length, 1);
    assert.equal(parsed[0].function.name, "bash");
  });

  it("keeps a marked tool call that sits next to ordinary prose", () => {
    const parsed = parseNativeToolCallsFromText(
      'Let me look at that. <|tool_call_begin|>run_terminal_cmd {"command":"ls"}<|tool_call_end|> Done.'
    );
    assert.equal(parsed.length, 1);
    assert.equal(parsed[0].function.name, "bash");
  });

  it("returns no tool call for empty or non-text input", () => {
    assert.deepEqual(parseNativeToolCallsFromText(""), []);
    assert.deepEqual(parseNativeToolCallsFromText(null), []);
    assert.deepEqual(parseNativeToolCallsFromText(undefined), []);
    assert.deepEqual(parseNativeToolCallsFromText(42), []);
  });
});

describe("parseNativeToolCallsFromText markers inside arguments", () => {
  // A framing marker inside an argument string is argument content, not a
  // frame boundary. The JSON object is read in full before the next marker is
  // interpreted, so the marker survives in the arguments.
  it("keeps a marked tool call whose arguments hold a literal begin marker", () => {
    const parsed = parseNativeToolCallsFromText(
      '<|tool_call_begin|>write {"content":"<|tool_call_begin|> documentation","path":"a.txt"}<|tool_call_end|>'
    );
    assert.equal(parsed.length, 1);
    assert.equal(parsed[0].function.name, "write");
    assert.deepEqual(JSON.parse(parsed[0].function.arguments), {
      content: "<|tool_call_begin|> documentation",
      path: "a.txt"
    });
  });

  it("keeps a marked tool call whose arguments hold a literal end marker", () => {
    const parsed = parseNativeToolCallsFromText(
      '<|tool_call_begin|>write {"content":"<|tool_call_end|> documentation","path":"a.txt"}<|tool_call_end|>'
    );
    assert.equal(parsed.length, 1);
    assert.equal(parsed[0].function.name, "write");
    assert.deepEqual(JSON.parse(parsed[0].function.arguments), {
      content: "<|tool_call_end|> documentation",
      path: "a.txt"
    });
  });

  it("keeps escaped quotes and nested objects around a literal marker", () => {
    const parsed = parseNativeToolCallsFromText(
      '<|tool_call_begin|>write {"content":"say \\"hi\\" <|tool_call_begin|> now","meta":{"note":{"deep":"<|tool_call_end|>"}}}'
    );
    assert.equal(parsed.length, 1);
    assert.deepEqual(JSON.parse(parsed[0].function.arguments), {
      content: "say \"hi\" <|tool_call_begin|> now",
      meta: { note: { deep: "<|tool_call_end|>" } }
    });
  });

  it("keeps the adjacent marked calls when the first one holds a literal marker", () => {
    const parsed = parseNativeToolCallsFromText(
      '<|tool_call_begin|>write {"content":"<|tool_call_begin|> documentation","path":"a.txt"}<|tool_call_end|>' +
      '<|tool_call_begin|>read_file {"path":"b.txt"}<|tool_call_end|>'
    );
    assert.equal(parsed.length, 2);
    assert.deepEqual(parsed.map((call) => call.function.name), ["write", "read"]);
    assert.deepEqual(JSON.parse(parsed[0].function.arguments), {
      content: "<|tool_call_begin|> documentation",
      path: "a.txt"
    });
    assert.deepEqual(JSON.parse(parsed[1].function.arguments), { path: "b.txt" });
  });

  it("keeps a marked tool call that is not closed and holds a literal marker", () => {
    const parsed = parseNativeToolCallsFromText(
      '<|tool_call_begin|>write {"content":"<|tool_call_begin|> documentation","path":"a.txt"}'
    );
    assert.equal(parsed.length, 1);
    assert.deepEqual(JSON.parse(parsed[0].function.arguments), {
      content: "<|tool_call_begin|> documentation",
      path: "a.txt"
    });
  });

  it("does not promote unmarked prose that holds a literal marker", () => {
    const parsed = parseNativeToolCallsFromText(
      'The marker <|tool_call_begin|> is only mentioned in this sentence {"content":"<|tool_call_begin|> documentation"}'
    );
    assert.deepEqual(parsed, []);
  });
});

describe("parseNativeToolCallsFromText adjacent calls", () => {
  // The linear scan contract: many adjacent marked calls are each their own
  // frame. Paths differ so the name/arguments dedup does not hide a dropped
  // frame. This checks the parsed calls, not timing or memory.
  it("keeps many adjacent marked read_file calls", () => {
    const count = 48;
    let text = "";
    for (let index = 0; index < count; index += 1) {
      text += `<|tool_call_begin|>read_file {"path":"f${index}.txt"}<|tool_call_end|>`;
    }

    const parsed = parseNativeToolCallsFromText(text);
    assert.equal(parsed.length, count);
    for (let index = 0; index < count; index += 1) {
      assert.equal(parsed[index].id, `cursor-native-${index + 1}`);
      assert.equal(parsed[index].function.name, "read");
      assert.deepEqual(JSON.parse(parsed[index].function.arguments), { path: `f${index}.txt` });
    }
  });
});
