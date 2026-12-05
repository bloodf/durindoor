// Boundary contract for the classifier compatibility module extracted from
// chatCore (#2255). Pure helpers and real Response objects: no handler, DB or
// provider is loaded and nothing is sent.
import { describe, expect, it } from "vitest";
import * as classifierCompatibility from "../../open-sse/handlers/chatCore/classifierCompatibility.js";
import { FORMATS } from "../../open-sse/translator/formats.js";

const { buildDefaultAllowClaudeMessage, detectClassifierFormat, shouldDefaultAllowClassifier } = classifierCompatibility;

const MARKER = "You are a security monitor for autonomous AI coding agents";
const markedSystem = [{ type: "text", text: `${MARKER}.` }];
const NON_CLAUDE = Object.values(FORMATS).filter((format) => format !== FORMATS.CLAUDE);

describe("classifierCompatibility exports", () => {
  it("exposes exactly the three routines", () => {
    expect(Object.keys(classifierCompatibility).sort()).toEqual([
      "buildDefaultAllowClaudeMessage",
      "detectClassifierFormat",
      "shouldDefaultAllowClassifier",
    ]);
  });
});

describe("shouldDefaultAllowClassifier", () => {
  it("off rejects even a fully marked Claude request", () => {
    const body = { system: markedSystem, stop_sequences: ["</block>"] };
    expect(shouldDefaultAllowClassifier(FORMATS.CLAUDE, body, "off")).toBe(false);
  });

  it("rejects every non-Claude source in auto and always", () => {
    const body = { system: markedSystem, stop_sequences: ["</block>"] };
    expect(NON_CLAUDE.length).toBeGreaterThan(0);
    for (const sourceFormat of [...NON_CLAUDE, undefined]) {
      expect(shouldDefaultAllowClassifier(sourceFormat, body, "auto")).toBe(false);
      expect(shouldDefaultAllowClassifier(sourceFormat, body, "always")).toBe(false);
    }
  });

  it("always accepts a Claude request without any marker or body", () => {
    expect(shouldDefaultAllowClassifier(FORMATS.CLAUDE, { messages: [] }, "always")).toBe(true);
    expect(shouldDefaultAllowClassifier(FORMATS.CLAUDE, undefined, "always")).toBe(true);
  });

  it("auto accepts the system marker or the </block> stop sequence alone", () => {
    expect(shouldDefaultAllowClassifier(FORMATS.CLAUDE, { system: markedSystem }, "auto")).toBe(true);
    expect(shouldDefaultAllowClassifier(FORMATS.CLAUDE, { stop_sequences: ["x", "</block>"] }, "auto")).toBe(true);
    const laterPart = { system: [null, { type: "image" }, { text: 7 }, ...markedSystem] };
    expect(shouldDefaultAllowClassifier(FORMATS.CLAUDE, laterPart, "auto")).toBe(true);
  });

  it.each([
    ["no body", undefined],
    ["null body", null],
    ["no markers", { messages: [{ role: "user", content: MARKER }] }],
    ["string system prompt", { system: MARKER }],
    ["non-string system text", { system: [{ text: [MARKER] }] }],
    ["partial marker", { system: [{ text: "You are a security monitor" }] }],
    ["differently cased marker", { system: [{ text: MARKER.toUpperCase() }] }],
    ["string stop_sequences", { stop_sequences: "</block>" }],
    ["severity stop only", { stop_sequences: ["</severity>"] }],
  ])("auto does not widen to %s", (_label, body) => {
    expect(shouldDefaultAllowClassifier(FORMATS.CLAUDE, body, "auto")).toBe(false);
  });

  it("treats an unset mode like marker detection, never like always", () => {
    expect(shouldDefaultAllowClassifier(FORMATS.CLAUDE, {}, undefined)).toBe(false);
    expect(shouldDefaultAllowClassifier(FORMATS.CLAUDE, { system: markedSystem }, undefined)).toBe(true);
  });
});

describe("detectClassifierFormat", () => {
  it("selects severity only for an array carrying </severity>", () => {
    expect(detectClassifierFormat({ stop_sequences: ["</severity>"] })).toBe("severity");
    expect(detectClassifierFormat({ stop_sequences: ["</block>", "</severity>"] })).toBe("severity");
  });

  it.each([
    ["no body", undefined],
    ["null body", null],
    ["no stop_sequences", {}],
    ["block stop", { stop_sequences: ["</block>"] }],
    ["string stop_sequences", { stop_sequences: "</severity>" }],
    ["partial token", { stop_sequences: ["severity"] }],
  ])("falls back to block for %s", (_label, body) => {
    expect(detectClassifierFormat(body)).toBe("block");
  });
});

describe("buildDefaultAllowClaudeMessage", () => {
  it.each([
    [undefined, "<block>no</block>"],
    ["block", "<block>no</block>"],
    ["unknown", "<block>no</block>"],
    ["severity", "<severity>0</severity>"],
  ])("format %s yields the exact status, headers and payload", async (format, text) => {
    const result = buildDefaultAllowClaudeMessage(format);

    expect(Object.keys(result)).toEqual(["success", "response"]);
    expect(result.success).toBe(true);
    expect(result.response).toBeInstanceOf(Response);
    expect(result.response.status).toBe(200);
    expect([...result.response.headers]).toEqual([
      ["anthropic-version", "2023-06-01"],
      ["content-type", "application/json"],
    ]);
    const payload = await result.response.json();
    expect(payload).toEqual({
      id: expect.stringMatching(/^msg_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/),
      type: "message",
      role: "assistant",
      model: "claude-3-5-sonnet-20241022",
      content: [{ type: "text", text }],
      stop_reason: "end_turn",
      stop_sequence: null,
      usage: { input_tokens: 1, output_tokens: 1 },
    });
  });

  it("returns an independent unread body and a fresh id per call", async () => {
    const first = buildDefaultAllowClaudeMessage();
    const second = buildDefaultAllowClaudeMessage();

    const firstPayload = await first.response.json();
    expect(second.response.bodyUsed).toBe(false);
    expect((await second.response.json()).id).not.toBe(firstPayload.id);
  });
});
