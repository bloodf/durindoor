// Ported from open-sse/services/provider.openaiCompatibleCredentials.test.js and
// open-sse/services/provider.openaiCompatibleType.test.js (issue #2300), which
// were colocated under open-sse/ and never ran because the vitest root is tests/.
//
// Covers openai-compatible API type runtime selection: provider-id defaults,
// the providerSpecificData.apiType override, and credential threading through
// getTargetFormat / getOpenAICompatibleType.

import { describe, it, expect } from "vitest";
import { getOpenAICompatibleType, getTargetFormat } from "../../open-sse/services/provider.js";

describe("getTargetFormat(provider, credentials) apiType override", () => {
  it("honours apiType=responses override", () => {
    const credentials = { providerSpecificData: { apiType: "responses" } };
    // Node id says chat (no "responses" substring) but apiType override forces responses.
    const target = getTargetFormat("openai-compatible-chat-abc", credentials);
    expect(target).toBe("openai-responses");
  });

  it("honours apiType=chat override", () => {
    const credentials = { providerSpecificData: { apiType: "chat" } };
    // Node id says responses (substring present) but apiType override forces chat.
    const target = getTargetFormat("openai-compatible-responses-abc", credentials);
    expect(target).toBe("openai");
  });

  it("without credentials falls back to id-based detection", () => {
    // No credentials → id-based detection (legacy path). The override only
    // fires when credentials are explicitly threaded.
    expect(getTargetFormat("openai-compatible-chat-abc")).toBe("openai");
    expect(getTargetFormat("openai-compatible-responses-abc")).toBe("openai-responses");
  });

  it("with null credentials is the same as the 1-arg form", () => {
    // Explicit null credentials must not throw or alter behavior vs. 1-arg.
    expect(getTargetFormat("openai-compatible-chat-abc", null)).toBe(
      getTargetFormat("openai-compatible-chat-abc")
    );
  });
});

describe("getOpenAICompatibleType(provider, credentials)", () => {
  it("returns the apiType override", () => {
    expect(
      getOpenAICompatibleType("openai-compatible-chat-abc", { providerSpecificData: { apiType: "responses" } })
    ).toBe("responses");
    expect(
      getOpenAICompatibleType("openai-compatible-responses-abc", { providerSpecificData: { apiType: "chat" } })
    ).toBe("chat");
  });
});

describe("openai-compatible API type runtime selection", () => {
  it("defaults to chat when provider id contains chat", () => {
    expect(getOpenAICompatibleType("openai-compatible-chat-abc")).toBe("chat");
    expect(getTargetFormat("openai-compatible-chat-abc")).toBe("openai");
  });

  it("defaults to responses when provider id contains responses", () => {
    expect(getOpenAICompatibleType("openai-compatible-responses-abc")).toBe("responses");
    expect(getTargetFormat("openai-compatible-responses-abc")).toBe("openai-responses");
  });

  it("providerSpecificData.apiType=responses overrides legacy chat id", () => {
    const credentials = { providerSpecificData: { apiType: "responses" } };
    expect(getOpenAICompatibleType("openai-compatible-chat-abc", credentials)).toBe("responses");
    expect(getTargetFormat("openai-compatible-chat-abc", credentials)).toBe("openai-responses");
  });

  it("providerSpecificData.apiType=chat overrides responses id", () => {
    const credentials = { providerSpecificData: { apiType: "chat" } };
    expect(getOpenAICompatibleType("openai-compatible-responses-abc", credentials)).toBe("chat");
    expect(getTargetFormat("openai-compatible-responses-abc", credentials)).toBe("openai");
  });

  it("invalid apiType is ignored and falls back to provider id", () => {
    const credentials = { providerSpecificData: { apiType: "completions" } };
    expect(getOpenAICompatibleType("openai-compatible-responses-abc", credentials)).toBe("responses");
    expect(getOpenAICompatibleType("openai-compatible-chat-abc", credentials)).toBe("chat");
  });

  it("non-openai-compatible provider still defaults to chat helper value", () => {
    expect(getOpenAICompatibleType("openai")).toBe("chat");
  });
});
