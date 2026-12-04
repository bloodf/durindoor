/**
 * #1331 / #1089: Chat → Responses terminals (stream + non-stream JSON).
 * length / content_filter → incomplete; error → failed;
 * stop / tool_calls → completed. Stream: exactly one terminal event.
 *
 * Mirrors the reachable #1322 matrix Chat→Responses terminal rows (now on main;
 * this file's coverage matches those flipped assertions).
 */
import { describe, expect, it, vi } from "vitest";
import "./registerAll.js";
import { translateNonStreamingResponse } from "../../open-sse/handlers/chatCore/nonStreamingHandler.js";
import { initState, translateResponse } from "../../open-sse/translator/index.js";
import { FORMATS } from "../../open-sse/translator/formats.js";
import { responsesIncompleteDetailsOrOmit } from "../../open-sse/translator/concerns/finishReason.js";
import { responsesApiToOpenAICompletion } from "../../open-sse/translator/response/completionProjector.js";
import { OPENAI_BLOCK, OPENAI_FINISH, ROLE } from "../../open-sse/translator/schema/index.js";

// Exercise the owned layers together with the registered facade on the same state.
import * as responsesFacade from "../../open-sse/translator/response/openai-responses.js";
import { createEventEmitter, completedUsage } from "../../open-sse/translator/response/openai-responses/eventsUsage.js";
import { startReasoning, emitReasoningDelta, closeReasoning } from "../../open-sse/translator/response/openai-responses/itemLifecycle.js";
import { emitToolCall } from "../../open-sse/translator/response/openai-responses/toolLifecycle.js";
import { openaiResponsesToOpenAIResponse as inboundResponse } from "../../open-sse/translator/response/openai-responses/inboundEvents.js";

const CHAT = FORMATS.OPENAI;
const RESPONSES = FORMATS.OPENAI_RESPONSES;

/** Credential-like upstream text — must be redacted via sanitizeErrorMessage. (#1331) */
const CREDENTIAL_SENTINEL = "sk-test-SENTINEL-1331";
const CREDENTIAL_UPSTREAM = `upstream aborted with ${CREDENTIAL_SENTINEL}`;
const CREDENTIAL_REDACTED = "upstream aborted with [redacted]";
/** Matches `RESPONSES_FAILED_FALLBACK_MESSAGE` in finishReason.js */
const FAILED_FALLBACK_MESSAGE = "Upstream aborted the response (finish_reason error)";
const FAILED_ERROR = {
  type: "server_error",
  code: "server_error",
  message: FAILED_FALLBACK_MESSAGE,
};

const TERMINALS = new Set([
  "response.completed",
  "response.incomplete",
  "response.failed",
]);

const streamTo = (chunks) => {
  const state = initState(RESPONSES);
  return chunks.flatMap((chunk) => translateResponse(CHAT, RESPONSES, chunk, state) || []);
};

const terminalEvents = (events) =>
  events.filter((event) => TERMINALS.has(event.event) || TERMINALS.has(event.data?.type));

const terminalSequence = (events) => terminalEvents(events).map((event) => event.event);

const textChunk = (content, finish_reason, extra = {}) => ({
  id: "chat-1331",
  model: "m",
  choices: [{ index: 0, delta: { content }, finish_reason }],
  ...extra,
});

const completion = (finish_reason, message = { role: ROLE.ASSISTANT, content: "partial" }, extra = {}) => ({
  id: "chat-1331",
  model: "m",
  object: "chat.completion",
  choices: [{ index: 0, message, finish_reason }],
  usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
  ...extra,
});

const project = (finish_reason, message, extra) =>
  translateNonStreamingResponse(completion(finish_reason, message, extra), CHAT, RESPONSES);

/** Main completed Responses field set (no synthetic `error` / `incomplete_details`). */
const MAIN_COMPLETED_KEYS = ["id", "object", "created_at", "model", "status", "output", "usage"];

/** Exact failed.error shape; optional message override for sanitized upstream text. */
const assertFailedErrorExact = (error, serialized, message = FAILED_FALLBACK_MESSAGE) => {
  expect(error).toEqual({
    type: "server_error",
    code: "server_error",
    message,
  });
  expect(serialized).not.toContain(CREDENTIAL_SENTINEL);
};

describe("#1331 Chat→Responses stream termination", () => {
  it("emits Responses stream incomplete for Chat length finish", () => {
    const events = streamTo([
      textChunk("partial", OPENAI_FINISH.LENGTH),
      null,
    ]);
    expect(terminalSequence(events)).toEqual(["response.incomplete"]);
    const response = terminalEvents(events)[0].data.response;
    expect(terminalEvents(events)[0].data.type).toBe("response.incomplete");
    expect(response.status).toBe("incomplete");
    expect(response.error).toBeNull();
    expect(response.incomplete_details).toEqual({ reason: "max_output_tokens" });
  });

  it("emits Responses stream incomplete for Chat content_filter finish", () => {
    const events = streamTo([
      textChunk("blocked", OPENAI_FINISH.CONTENT_FILTER),
      null,
    ]);
    expect(terminalSequence(events)).toEqual(["response.incomplete"]);
    const response = terminalEvents(events)[0].data.response;
    expect(terminalEvents(events)[0].data.type).toBe("response.incomplete");
    expect(response.status).toBe("incomplete");
    expect(response.error).toBeNull();
    expect(response.incomplete_details).toEqual({ reason: "content_filter" });
  });

  it("emits Responses stream failed for Chat error finish", () => {
    const events = streamTo([
      textChunk("boom", OPENAI_FINISH.ERROR, {
        error: { message: CREDENTIAL_UPSTREAM },
      }),
      null,
    ]);
    expect(terminalSequence(events)).toEqual(["response.failed"]);
    const [terminal] = terminalEvents(events);
    expect(terminal.data.type).toBe("response.failed");
    expect(terminal.data.response.status).toBe("failed");
    expect(terminal.data.response).not.toHaveProperty("incomplete_details");
    assertFailedErrorExact(
      terminal.data.response.error,
      JSON.stringify(terminal.data.response),
      CREDENTIAL_REDACTED,
    );
  });

  it("emits Responses stream completed for Chat stop finish", () => {
    const events = streamTo([
      textChunk("ok", OPENAI_FINISH.STOP, {
        usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
      }),
      null,
    ]);
    expect(terminalSequence(events)).toEqual(["response.completed"]);
    const response = terminalEvents(events)[0].data.response;
    expect(terminalEvents(events)[0].data.type).toBe("response.completed");
    expect(response.status).toBe("completed");
    expect(response.error).toBeNull();
    expect(response).not.toHaveProperty("incomplete_details");
    expect(response.usage).toEqual(expect.objectContaining({
      input_tokens: 1,
      output_tokens: 1,
      total_tokens: 2,
    }));
  });

  it("emits Responses stream completed for Chat tool_calls finish", () => {
    const events = streamTo([
      {
        id: "chat-1331",
        model: "m",
        choices: [{
          index: 0,
          delta: {
            tool_calls: [{
              index: 0,
              id: "c",
              type: OPENAI_BLOCK.FUNCTION,
              function: { name: "search", arguments: "{}" },
            }],
          },
          finish_reason: OPENAI_FINISH.TOOL_CALLS,
        }],
        usage: { prompt_tokens: 2, completion_tokens: 3, total_tokens: 5 },
      },
      null,
    ]);
    expect(terminalSequence(events)).toEqual(["response.completed"]);
    const response = terminalEvents(events)[0].data.response;
    expect(response.status).toBe("completed");
    expect(response.error).toBeNull();
    expect(response).not.toHaveProperty("incomplete_details");
    expect(response.usage).toEqual(expect.objectContaining({
      input_tokens: 2,
      output_tokens: 3,
      total_tokens: 5,
    }));
  });

  it("keeps usage on incomplete when finish and usage share a chunk", () => {
    const events = streamTo([
      textChunk("partial", OPENAI_FINISH.LENGTH, {
        usage: { prompt_tokens: 4, completion_tokens: 5, total_tokens: 9 },
      }),
      null,
    ]);
    expect(terminalSequence(events)).toEqual(["response.incomplete"]);
    const response = terminalEvents(events)[0].data.response;
    expect(response.status).toBe("incomplete");
    expect(response.error).toBeNull();
    expect(response.incomplete_details).toEqual({ reason: "max_output_tokens" });
    expect(response.usage).toEqual(expect.objectContaining({
      input_tokens: 4,
      output_tokens: 5,
      total_tokens: 9,
    }));
  });
});

describe("#1331 Chat→Responses non-stream JSON termination", () => {
  it("maps non-stream length to incomplete with max_output_tokens", () => {
    const out = project(OPENAI_FINISH.LENGTH);
    expect(out.status).toBe("incomplete");
    expect(out.incomplete_details).toEqual({ reason: "max_output_tokens" });
    expect(out).not.toHaveProperty("error");
    expect(out.status).not.toBe(OPENAI_FINISH.LENGTH);
    expect(out.output[0].content[0].text).toBe("partial");
  });

  it("maps non-stream content_filter to incomplete with content_filter reason", () => {
    const out = project(OPENAI_FINISH.CONTENT_FILTER);
    expect(out.status).toBe("incomplete");
    expect(out.incomplete_details).toEqual({ reason: "content_filter" });
    expect(out).not.toHaveProperty("error");
    expect(out.status).not.toBe(OPENAI_FINISH.CONTENT_FILTER);
  });

  // Non-stream finish_reason "error" → status "failed" is unreachable from live
  // handlers (coherence 502 + #1348 SSE→JSON 502). Covered only on the stream path.

  it("maps non-stream stop and tool_calls to completed", () => {
    const stop = project(OPENAI_FINISH.STOP, { role: ROLE.ASSISTANT, content: "ok" });
    expect(stop.status).toBe("completed");
    expect(Object.keys(stop).sort()).toEqual([...MAIN_COMPLETED_KEYS].sort());
    expect(stop).not.toHaveProperty("incomplete_details");
    expect(stop).not.toHaveProperty("error");
    expect(stop.output[0].content[0].text).toBe("ok");

    const tools = project(OPENAI_FINISH.TOOL_CALLS, {
      role: ROLE.ASSISTANT,
      content: null,
      tool_calls: [{
        id: "c",
        type: OPENAI_BLOCK.FUNCTION,
        function: { name: "search", arguments: "{}" },
      }],
    });
    expect(tools.status).toBe("completed");
    expect(tools).not.toHaveProperty("incomplete_details");
    expect(tools).not.toHaveProperty("error");
    expect(tools.output.map((item) => item.type)).toEqual(["function_call"]);
    expect(tools.output[0]).toEqual(expect.objectContaining({
      type: "function_call",
      call_id: "c",
      name: "search",
      arguments: "{}",
    }));
  });
});

describe("#1331 Chat→Responses robustness (main-compatible edges)", () => {
  it("does not throw and adds no new fields for null/undefined finish_reason", () => {
    for (const finish_reason of [null, undefined]) {
      let out;
      expect(() => {
        out = project(finish_reason, { role: ROLE.ASSISTANT, content: "ok" });
      }).not.toThrow();
      expect(out.status).toBe("completed");
      expect(Object.keys(out).sort()).toEqual([...MAIN_COMPLETED_KEYS].sort());
      expect(out).not.toHaveProperty("error");
      expect(out).not.toHaveProperty("incomplete_details");
      expect(out.output[0].content[0].text).toBe("ok");
    }

    let events;
    expect(() => {
      events = streamTo([textChunk("ok", null), textChunk("!", undefined), null]);
    }).not.toThrow();
    expect(terminalSequence(events)).toEqual(["response.completed"]);
    expect(terminalEvents(events)[0].data.response.status).toBe("completed");
    expect(terminalEvents(events)[0].data.response.error).toBeNull();
    expect(terminalEvents(events)[0].data.response).not.toHaveProperty("incomplete_details");
  });

  it("tolerates null, string, and incomplete upstream error objects on the stream failed path", () => {
    // Non-stream projector never sees hub finish_reason "error" (handler 502).
    const cases = [
      { error: null, message: FAILED_FALLBACK_MESSAGE },
      { error: "plain-string-error", message: "plain-string-error" },
      { error: {}, message: FAILED_FALLBACK_MESSAGE },
      { error: { code: "x" }, message: FAILED_FALLBACK_MESSAGE },
      { error: { message: null }, message: FAILED_FALLBACK_MESSAGE },
      { error: { message: 12 }, message: FAILED_FALLBACK_MESSAGE },
    ];
    for (const { error, message } of cases) {
      let events;
      expect(() => {
        events = streamTo([textChunk("boom", OPENAI_FINISH.ERROR, { error }), null]);
      }).not.toThrow();
      expect(terminalSequence(events)).toEqual(["response.failed"]);
      const failed = terminalEvents(events)[0];
      expect(failed.data.response.status).toBe("failed");
      assertFailedErrorExact(failed.data.response.error, JSON.stringify(failed.data.response), message);
    }
  });

  it("returns no events and does not throw when there are no choices", () => {
    let events;
    expect(() => {
      const state = initState(RESPONSES);
      events = [
        ...(translateResponse(CHAT, RESPONSES, { id: "x", model: "m", choices: [] }, state) || []),
        ...(translateResponse(CHAT, RESPONSES, { id: "x", model: "m" }, state) || []),
        ...(translateResponse(CHAT, RESPONSES, { id: "x", model: "m", choices: null }, state) || []),
      ];
    }).not.toThrow();
    expect(events).toEqual([]);
    expect(terminalSequence(events)).toEqual([]);
  });

  it("tolerates primitive status (5) without inventing fields", () => {
    // Responses→Chat: main passed the numeric status through as finish_reason.
    let chat;
    expect(() => {
      chat = responsesApiToOpenAICompletion({
        id: "r-1331",
        model: "m",
        status: 5,
        output: [{
          type: "message",
          role: "assistant",
          content: [{ type: "output_text", text: "hi" }],
        }],
        usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 },
      }, "m");
    }).not.toThrow();
    expect(chat.choices[0].finish_reason).toBe(5);
    expect(chat.choices[0].message.content).toBe("hi");
    expect(chat).not.toHaveProperty("incomplete_details");

    // Chat→Responses non-stream: main used `status: finishReason` for unknown truthy values.
    let resp;
    expect(() => {
      resp = project(5, { role: ROLE.ASSISTANT, content: "ok" });
    }).not.toThrow();
    expect(resp.status).toBe(5);
    expect(Object.keys(resp).sort()).toEqual([...MAIN_COMPLETED_KEYS].sort());
    expect(resp).not.toHaveProperty("error");
    expect(resp).not.toHaveProperty("incomplete_details");
    expect(resp.output[0].content[0].text).toBe("ok");

    // Stream always uses canonical completed status (main's sendCompleted).
    let events;
    expect(() => {
      events = streamTo([textChunk("ok", 5), null]);
    }).not.toThrow();
    expect(terminalSequence(events)).toEqual(["response.completed"]);
    expect(terminalEvents(events)[0].data.response.status).toBe("completed");
    expect(terminalEvents(events)[0].data.response.error).toBeNull();
    expect(terminalEvents(events)[0].data.response).not.toHaveProperty("incomplete_details");
  });

  it("surfaces primitive error (5) without throwing or forwarding it as an object", () => {
    // Responses→Chat stream: main used `error.message || JSON.stringify(error)` → "[Error] 5".
    const state = initState(CHAT);
    let chunks;
    expect(() => {
      chunks = translateResponse(
        RESPONSES,
        CHAT,
        {
          event: "response.failed",
          data: { type: "response.failed", response: { status: "failed", error: 5 } },
        },
        state,
      );
    }).not.toThrow();
    expect(chunks).toHaveLength(1);
    expect(chunks[0].choices[0].delta.content).toBe("[Error] 5");
    expect(chunks[0].choices[0].finish_reason).toBe(OPENAI_FINISH.STOP);

    // Chat→Responses translator: primitive chunk.error is wrapped to { message: "5" }
    // (live SSE with top-level error is short-circuited in stream.js, not edited here).
    let events;
    expect(() => {
      events = streamTo([textChunk("boom", OPENAI_FINISH.ERROR, { error: 5 }), null]);
    }).not.toThrow();
    expect(terminalSequence(events)).toEqual(["response.failed"]);
    expect(terminalEvents(events)[0].data.response.status).toBe("failed");
    assertFailedErrorExact(
      terminalEvents(events)[0].data.response.error,
      JSON.stringify(terminalEvents(events)[0].data.response),
      "5",
    );
  });

  it("drops primitive incomplete_details (true) instead of forwarding it", () => {
    expect(responsesIncompleteDetailsOrOmit(true)).toBeNull();
    expect(responsesIncompleteDetailsOrOmit(5)).toBeNull();
    expect(responsesIncompleteDetailsOrOmit("max_output_tokens")).toBeNull();

    // Responses→Chat ignores the field entirely — no throw, nothing new emitted.
    let chat;
    expect(() => {
      chat = responsesApiToOpenAICompletion({
        id: "r-1331",
        model: "m",
        status: "completed",
        incomplete_details: true,
        output: [{
          type: "message",
          role: "assistant",
          content: [{ type: "output_text", text: "ok" }],
        }],
        usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 },
      }, "m");
    }).not.toThrow();
    expect(chat.choices[0].finish_reason).toBe("stop");
    expect(chat.choices[0].message.content).toBe("ok");
    expect(chat).not.toHaveProperty("incomplete_details");

    // Chat→Responses completed path never grows an incomplete_details key.
    const completed = project(OPENAI_FINISH.STOP, { role: ROLE.ASSISTANT, content: "ok" });
    expect(completed.status).toBe("completed");
    expect(Object.keys(completed).sort()).toEqual([...MAIN_COMPLETED_KEYS].sort());
    expect(completed).not.toHaveProperty("incomplete_details");
  });

  it("skips null entries in Responses output arrays without throwing", () => {
    let empty;
    expect(() => {
      empty = responsesApiToOpenAICompletion({
        id: "r-1331",
        model: "m",
        status: "completed",
        output: [null],
        usage: { input_tokens: 1, output_tokens: 0, total_tokens: 1 },
      }, "m");
    }).not.toThrow();
    expect(empty.choices[0].message.content).toBe("");
    expect(empty.choices[0].finish_reason).toBe("stop");

    let mixed;
    expect(() => {
      mixed = responsesApiToOpenAICompletion({
        id: "r-1331",
        model: "m",
        status: "completed",
        output: [
          null,
          {
            type: "message",
            role: "assistant",
            content: [null, { type: "output_text", text: "hi" }],
          },
        ],
        usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 },
      }, "m");
    }).not.toThrow();
    expect(mixed.choices[0].message.content).toBe("hi");
    expect(mixed.choices[0].finish_reason).toBe("stop");
    expect(mixed).not.toHaveProperty("incomplete_details");
  });

  it("treats empty and unknown status like main (only known statuses change behavior)", () => {
    // Responses→Chat: empty status falls through to "stop"; unknown passthrough.
    expect(
      responsesApiToOpenAICompletion({
        id: "r-1331",
        model: "m",
        status: "",
        output: [{
          type: "message",
          role: "assistant",
          content: [{ type: "output_text", text: "hi" }],
        }],
        usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 },
      }, "m").choices[0].finish_reason,
    ).toBe("stop");
    expect(
      responsesApiToOpenAICompletion({
        id: "r-1331",
        model: "m",
        status: "foo",
        output: [{
          type: "message",
          role: "assistant",
          content: [{ type: "output_text", text: "hi" }],
        }],
        usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 },
      }, "m").choices[0].finish_reason,
    ).toBe("foo");

    // Chat→Responses non-stream: falsy → completed; unknown truthy → passthrough status.
    const empty = project("", { role: ROLE.ASSISTANT, content: "ok" });
    expect(empty.status).toBe("completed");
    expect(Object.keys(empty).sort()).toEqual([...MAIN_COMPLETED_KEYS].sort());
    expect(empty).not.toHaveProperty("error");
    expect(empty).not.toHaveProperty("incomplete_details");

    const unknown = project("foo", { role: ROLE.ASSISTANT, content: "ok" });
    expect(unknown.status).toBe("foo");
    expect(Object.keys(unknown).sort()).toEqual([...MAIN_COMPLETED_KEYS].sort());
    expect(unknown).not.toHaveProperty("error");
    expect(unknown).not.toHaveProperty("incomplete_details");

    // Stream: empty/unknown never invent incomplete/failed — canonical completed only.
    for (const finish_reason of ["", "foo"]) {
      const events = streamTo([textChunk("ok", finish_reason), null]);
      expect(terminalSequence(events)).toEqual(["response.completed"]);
      expect(terminalEvents(events)[0].data.response.status).toBe("completed");
      expect(terminalEvents(events)[0].data.response.error).toBeNull();
      expect(terminalEvents(events)[0].data.response).not.toHaveProperty("incomplete_details");
    }
  });

  it("uses fallback failed.error for empty upstream error message/code shapes on stream", () => {
    const cases = [
      { error: {}, content: "[Error] {}" },
      { error: { message: "" }, content: '[Error] {"message":""}' },
      { error: { code: "" }, content: '[Error] {"code":""}' },
    ];
    for (const { error, content } of cases) {
      // Responses→Chat stream matches main: message || JSON.stringify(error).
      const state = initState(CHAT);
      const chunks = translateResponse(
        RESPONSES,
        CHAT,
        {
          event: "response.failed",
          data: { type: "response.failed", response: { status: "failed", error } },
        },
        state,
      );
      expect(chunks).toHaveLength(1);
      expect(chunks[0].choices[0].delta.content).toBe(content);
      expect(chunks[0].choices[0].finish_reason).toBe(OPENAI_FINISH.STOP);

      // Chat→Responses stream failed path never forwards empty shapes; exact fallback.
      const events = streamTo([textChunk("boom", OPENAI_FINISH.ERROR, { error }), null]);
      expect(terminalSequence(events)).toEqual(["response.failed"]);
      expect(terminalEvents(events)[0].data.response.status).toBe("failed");
      expect(terminalEvents(events)[0].data.response.error).toEqual(FAILED_ERROR);
    }
  });

  it("drops empty incomplete_details objects instead of forwarding them", () => {
    expect(responsesIncompleteDetailsOrOmit({})).toBeNull();
    expect(responsesIncompleteDetailsOrOmit({ reason: "" })).toBeNull();
    expect(responsesIncompleteDetailsOrOmit({ reason: "  " })).toBeNull();
    expect(responsesIncompleteDetailsOrOmit({ reason: "max_output_tokens" })).toEqual({
      reason: "max_output_tokens",
    });

    // Empty details on a completed Responses body are ignored (no throw / no new fields).
    const chat = responsesApiToOpenAICompletion({
      id: "r-1331",
      model: "m",
      status: "completed",
      incomplete_details: {},
      output: [{
        type: "message",
        role: "assistant",
        content: [{ type: "output_text", text: "ok" }],
      }],
      usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 },
    }, "m");
    expect(chat.choices[0].finish_reason).toBe("stop");
    expect(chat.choices[0].message.content).toBe("ok");
    expect(chat).not.toHaveProperty("incomplete_details");

    // Known incomplete still emits the exact reason object — empty shapes never do.
    const incomplete = project(OPENAI_FINISH.LENGTH);
    expect(incomplete.status).toBe("incomplete");
    expect(incomplete.incomplete_details).toEqual({ reason: "max_output_tokens" });
    expect(incomplete).not.toHaveProperty("error");
  });
});

describe("#1374 Responses→Chat [Error] delta redacts upstream text", () => {
  it.each([
    ["error", (error) => ({ type: "error", error })],
    ["response.failed", (error) => ({ type: "response.failed", response: { status: "failed", error } })],
  ])("redacts credential-like text from a %s event", (event, build) => {
    const state = initState(CHAT);
    const chunks = translateResponse(
      RESPONSES,
      CHAT,
      { event, data: build({ message: `${CREDENTIAL_UPSTREAM} and auth Bearer fixture-bearer-1374` }) },
      state,
    );
    const content = chunks[0].choices[0].delta.content;
    expect(content).not.toContain(CREDENTIAL_SENTINEL);
    expect(content).not.toContain("fixture-bearer-1374");
    expect(content).toContain("[redacted]");
    expect(content.startsWith(`[Error] ${CREDENTIAL_REDACTED}`)).toBe(true);
  });
});


describe("Responses response layer boundaries", () => {
  it("preserves facade exports and inbound function identity", () => {
    expect(Object.keys(responsesFacade).sort()).toEqual([
      "createResponsesToolNameResolver", "openaiResponsesToOpenAIResponse",
      "openaiToOpenAIResponsesResponse", "resolveResponsesToolName", "restoreResponsesToolName",
    ]);
    expect(responsesFacade.openaiResponsesToOpenAIResponse).toBe(inboundResponse);
  });

  it("shares sequence, output identity and deferred usage across item, tool and facade layers", () => {
    const state = initState(RESPONSES);
    const { events, emit } = createEventEmitter(state);
    startReasoning(state, emit, 0);
    emitReasoningDelta(state, emit, "thought");
    state.reasoningEncryptedContent = "signature";
    closeReasoning(state, emit);
    // Arguments precede the name/id and must replay after the tool announcement.
    emitToolCall(state, emit, { index: 0, function: { arguments: '{"x":1}' } });
    emitToolCall(state, emit, { index: 0, id: "call-boundary", function: { name: "lookup" } });
    const toolAdded = events.find(e => e.data.item?.call_id === "call-boundary");
    expect(events[events.indexOf(toolAdded) + 1].data.delta).toBe('{"x":1}');
    const closing = responsesFacade.openaiToOpenAIResponsesResponse(textChunk("answer", OPENAI_FINISH.TOOL_CALLS), state);
    expect(terminalEvents(closing)).toEqual([]);
    expect(state.awaitingTrailingUsage).toBe(true);
    const usage = { prompt_tokens: 3, completion_tokens: 2, total_tokens: 999 };
    const terminal = responsesFacade.openaiToOpenAIResponsesResponse({ choices: [], usage }, state);
    const all = [...events, ...closing, ...terminal];
    expect(all.map(e => e.data.sequence_number)).toEqual(all.map((_, i) => i + 1));
    const output = terminal[0].data.response.output;
    expect(output.map(item => item.type)).toEqual(["reasoning", "function_call", "message"]);
    expect(output[0].encrypted_content).toBe("signature");
    expect(output[1].arguments).toBe('{"x":1}');
    output.forEach((item, i) => expect(item).toBe(state.finalOutputItems[i]));
    expect(terminal[0].data.response.usage).toEqual(completedUsage(usage));
    expect(terminal[0].data.response.usage.total_tokens).toBe(5);
    expect(responsesFacade.openaiToOpenAIResponsesResponse(null, state)).toEqual([]);
  });

  it("flushes inbound custom input before sanitized failure using the facade's original state", () => {
    const state = initState(CHAT);
    const header = inboundResponse({ type: "response.output_item.added", output_index: 2,
      item: { id: "ctc-boundary", call_id: "call-boundary", type: "custom_tool_call", name: "patch" } }, state);
    expect(header.choices[0].delta.role).toBe(ROLE.ASSISTANT);
    const identities = state.respToolChatIndex;
    expect(responsesFacade.openaiResponsesToOpenAIResponse({ type: "response.custom_tool_call_input.delta",
      item_id: "ctc-boundary", delta: "raw patch" }, state)).toBeNull();
    const chunks = responsesFacade.openaiResponsesToOpenAIResponse({ type: "response.failed",
      response: { error: { message: CREDENTIAL_UPSTREAM } } }, state);
    expect(state.respToolChatIndex).toBe(identities);
    expect(chunks).toHaveLength(2);
    expect(chunks[0].choices[0].delta.tool_calls).toEqual([
      { index: 0, function: { arguments: JSON.stringify({ input: "raw patch" }) } },
    ]);
    expect(chunks[1].choices[0].delta.content).toContain(CREDENTIAL_REDACTED);
    expect(JSON.stringify(chunks)).not.toContain(CREDENTIAL_SENTINEL);
    expect(responsesFacade.openaiResponsesToOpenAIResponse(null, state)).toBeNull();
  });

  it("charges item and tool retained data to one stream budget", () => {
    vi.stubEnv("STREAM_MAX_RETAINED_BYTES", "10");
    try {
      const state = initState(RESPONSES);
      const { emit } = createEventEmitter(state);
      startReasoning(state, emit, 0);
      emitReasoningDelta(state, emit, "123456");
      // Name + id consumes the remaining four units; arguments must fail closed.
      emitToolCall(state, emit, { index: 0, id: "id", function: { name: "fn" } });
      expect(() => responsesFacade.openaiToOpenAIResponsesResponse({
        choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: "x" } }] } }],
      }, state)).toThrow("retained size limit");
      expect(state.funcArgsBuf[0]).toBe("");
      expect(state.reasoningBuf).toBe("123456");
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
