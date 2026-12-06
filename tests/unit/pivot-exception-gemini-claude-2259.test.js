// #2259 pivot exception: settle the `gemini:claude` direct response route
// against the OpenAI Chat hub path.
//
// The conformance doc listed this pair with "No recorded reason". The diff
// below is measured, not assumed: the same Gemini chunk is translated twice,
// once through the registered direct route and once through the hub
// (gemini:openai -> openai:claude), and the resulting Claude SSE is compared
// field by field.
//
// The decisive difference is the Gemini thought signature. The direct route
// keeps the upstream call id as the client-visible tool_use id and stores the
// signature under that id, so the next Claude->Gemini request replays
// `thoughtSignature` on the `functionCall` part. The hub path re-encodes the
// id as `agsig1_...` and stores the signature in the session-scoped store, so
// the request leg's keyed lookup misses and the signature is dropped.
//
// Gemini 3+ rejects a `functionCall` part without its signature (see the note
// in open-sse/executors/antigravity.js), so the direct route earns its
// exception. The route therefore stays registered and the doc row now carries
// that concrete reason.
import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import "../translator/registerAll.js";
import { FORMATS } from "../../open-sse/translator/formats.js";
import { initState, translateRequest, translateResponse } from "../../open-sse/translator/index.js";
import { responseRegistry } from "../../open-sse/translator/registry.js";

const DOC_PATH = new URL("../../internal/docs/v5-protocol-conformance.md", import.meta.url);
const SIGNATURE = "EhAKDmNhY2hlZC1zaWduYXR1cmU=";
const NAMESPACE = "conn-pivot-2259";

function makeState() {
  return {
    ...initState(FORMATS.CLAUDE, {}),
    provider: "gemini",
    model: "gemini-2.5-pro",
    requestedModel: "gemini-2.5-pro",
    signatureNamespace: NAMESPACE,
    sessionId: "sess-pivot-2259",
    toolNameMap: null,
    clientTools: null,
    providerBody: null,
  };
}

// A Gemini chunk with one signature-bearing functionCall.
const SIGNED_CHUNK = {
  candidates: [{
    content: { parts: [
      { functionCall: { id: "call_raw_1", name: "Read", args: { file_path: "/tmp/x" } }, thoughtSignature: SIGNATURE },
    ] },
    finishReason: "STOP",
  }],
  modelVersion: "gemini-2.5-pro",
  responseId: "resp-pivot-2259",
};

const toolUseId = (events) =>
  events.find((event) => event.type === "content_block_start" && event.content_block?.type === "tool_use")?.content_block?.id;

// The direct route, exactly as registered.
function translateDirect(chunk) {
  return translateResponse(FORMATS.GEMINI, FORMATS.CLAUDE, chunk, makeState()) ?? [];
}

// The OpenAI Chat hub path: the same chunk with the direct registration
// removed, so translateResponse pivots gemini -> openai -> claude.
function translateViaHub(chunk) {
  const registered = responseRegistry.get("gemini:claude");
  responseRegistry.delete("gemini:claude");
  try {
    return translateResponse(FORMATS.GEMINI, FORMATS.CLAUDE, chunk, makeState()) ?? [];
  } finally {
    responseRegistry.set("gemini:claude", registered);
  }
}

// The Claude client sends the tool_use id back on the next turn; the request
// leg must resolve the signature from it.
function replayOnNextTurn(toolUse) {
  const body = translateRequest(
    FORMATS.CLAUDE,
    FORMATS.GEMINI,
    "gemini-2.5-pro",
    {
      messages: [
        { role: "assistant", content: [{ type: "tool_use", id: toolUse, name: "Read", input: { file_path: "/tmp/x" } }] },
        { role: "user", content: [{ type: "tool_result", tool_use_id: toolUse, content: "ok" }] },
      ],
    },
    true,
    { _signatureNamespace: NAMESPACE },
    "gemini",
  );
  return body.contents.flatMap((content) => content.parts).find((part) => part.functionCall);
}

describe("#2259 pivot exception: gemini:claude", () => {
  it("stays registered as a direct route", () => {
    expect(responseRegistry.get("gemini:claude")).toBeTypeOf("function");
  });

  it("gives the gemini:claude pivot-exception row a recorded reason naming the lost field", async () => {
    const doc = await readFile(DOC_PATH, "utf8");
    const table = doc.split("### Pivot exceptions")[1]?.split("\n## ")[0];
    expect(table).toBeDefined();

    const row = table.split("\n").find((line) => /^\| Response \| `gemini:claude` \|/.test(line));
    expect(row).toBeDefined();
    const reason = row.split("|").map((cell) => cell.trim())[4];
    expect(reason).not.toContain("No recorded reason");
    expect(reason.length).toBeGreaterThan(0);
    // The reason must name the field the hub path loses, not just assert that
    // a difference exists.
    expect(reason).toContain("thoughtSignature");
    expect(reason).toContain("gemini-to-openai.js");
  });

  it("replays the Gemini thought signature on the next turn; the hub path drops it", () => {
    const directEvents = translateDirect(SIGNED_CHUNK);
    const hubEvents = translateViaHub(SIGNED_CHUNK);

    const directId = toolUseId(directEvents);
    const hubId = toolUseId(hubEvents);
    expect(directId).toBe("call_raw_1");
    expect(hubId).toMatch(/^agsig1_/);
    expect(hubId).not.toBe(directId);

    const directReplay = replayOnNextTurn(directId);
    expect(directReplay.thoughtSignature).toBe(SIGNATURE);
    expect(directReplay.functionCall.id).toBe("call_raw_1");

    const hubReplay = replayOnNextTurn(hubId);
    // The hub path loses the signature and leaks the transport id upstream.
    expect(hubReplay.thoughtSignature).toBeUndefined();
    expect(hubReplay.functionCall.id).toBe(hubId);
  });

  it("keeps the upstream responseId as the message id; the hub path replaces short ids", () => {
    // openai-to-claude.js drops an upstream id shorter than eight characters and
    // substitutes a generated one, so the difference only shows on a short id.
    const shortIdChunk = { ...SIGNED_CHUNK, responseId: "r-1" };
    const directId = translateDirect(shortIdChunk).find((event) => event.type === "message_start")?.message?.id;
    const hubId = translateViaHub(shortIdChunk).find((event) => event.type === "message_start")?.message?.id;
    expect(directId).toBe("r-1");
    expect(hubId).toMatch(/^msg_/);
    expect(hubId).not.toBe("r-1");
  });

  it("reports usage input_tokens gross, while the hub path reports it net of cache reads", () => {
    const usage = {
      promptTokenCount: 100,
      candidatesTokenCount: 20,
      thoughtsTokenCount: 5,
      totalTokenCount: 125,
      cachedContentTokenCount: 40,
    };
    const chunk = { ...SIGNED_CHUNK, usageMetadata: usage };
    const directUsage = translateDirect(chunk).find((event) => event.type === "message_delta")?.usage;
    const hubUsage = translateViaHub(chunk).find((event) => event.type === "message_delta")?.usage;

    expect(directUsage.input_tokens).toBe(100);
    expect(hubUsage.input_tokens).toBe(60);
    expect(directUsage.cache_read_input_tokens).toBe(40);
    expect(hubUsage.cache_read_input_tokens).toBe(40);
  });

  it("counts thinking tokens into output_tokens, while the hub path reports them separately", () => {
    // Gemini reported totals that do not agree with its own candidates count:
    // 10 prompt + 5 candidates + 2 thoughts against a total of 15.
    const chunk = {
      ...SIGNED_CHUNK,
      usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, thoughtsTokenCount: 2, totalTokenCount: 15 },
    };
    const directUsage = translateDirect(chunk).find((event) => event.type === "message_delta")?.usage;
    const hubUsage = translateViaHub(chunk).find((event) => event.type === "message_delta")?.usage;

    expect(directUsage.output_tokens).toBe(7);
    expect(directUsage.reasoning_tokens).toBeUndefined();
    expect(hubUsage.output_tokens).toBe(5);
    expect(hubUsage.reasoning_tokens).toBe(2);
  });
});
