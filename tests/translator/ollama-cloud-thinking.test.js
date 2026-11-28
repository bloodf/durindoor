import { describe, expect, it } from "vitest";
import "./registerAll.js";
import { translateRequest } from "../../open-sse/translator/index.js";
import { FORMATS } from "../../open-sse/translator/formats.js";
import { openaiToOllamaRequest } from "../../open-sse/translator/request/openai-to-ollama.js";

const request = (reasoning_effort) => ({
  model: "gpt-oss-120b",
  messages: [{ role: "user", content: "hi" }],
  reasoning_effort,
});

const translate = (targetFormat, provider, reasoning_effort) => translateRequest(
  FORMATS.OPENAI,
  targetFormat,
  "gpt-oss-120b",
  request(reasoning_effort),
  false,
  null,
  provider,
);

describe("Ollama Cloud reasoning effort", () => {
  it("clamps GPT-OSS xhigh to Ollama's supported high effort", () => {
    expect(translate(FORMATS.OLLAMA, "ollama", "xhigh").think).toBe("high");
  });

  it("emits Ollama Cloud high effort as think", () => {
    const out = translate(FORMATS.OLLAMA, "ollama", "high");
    expect(out.think).toBe("high");
    expect(out.reasoning_effort).toBeUndefined();
  });

  it("forwards a pre-normalized think level during OpenAI translation", () => {
    expect(openaiToOllamaRequest("gpt-oss-120b", {
      messages: [{ role: "user", content: "hi" }],
      think: "high",
    }, false).think).toBe("high");
  });

  it("preserves xhigh for other OpenAI providers", () => {
    expect(translate(FORMATS.OPENAI, "openai", "xhigh").reasoning_effort).toBe("xhigh");
  });
});

/**
 * #2751 — Ollama carries image payloads in `message.images[]`, not in the
 * message text. A user turn that holds only an image normalizes to empty text
 * and is not an empty message: dropping it loses the whole image turn.
 */
describe("Ollama image-only turns (#2751)", () => {
  const image = "iVBORw0KGgo=";
  const dataUri = `data:image/png;base64,${image}`;

  it("keeps a user turn that carries only an image", () => {
    const out = openaiToOllamaRequest("gpt-oss-120b", {
      messages: [{ role: "user", content: [{ type: "image_url", image_url: { url: dataUri } }] }],
    }, false);

    expect(out.messages).toEqual([{ role: "user", content: "", images: [image] }]);
  });

  it("keeps text and images together", () => {
    const out = openaiToOllamaRequest("gpt-oss-120b", {
      messages: [{
        role: "user",
        content: [
          { type: "text", text: "look" },
          { type: "image_url", image_url: { url: dataUri } },
        ],
      }],
    }, false);

    expect(out.messages).toEqual([{ role: "user", content: "look", images: [image] }]);
  });

  it("still drops a truly empty message", () => {
    const out = openaiToOllamaRequest("gpt-oss-120b", {
      messages: [
        { role: "user", content: [] },
        { role: "user", content: [{ type: "text", text: "" }] },
      ],
    }, false);

    expect(out.messages).toEqual([]);
  });

  it("keeps an image-only turn through the registered route", () => {
    const out = translateRequest(
      FORMATS.OPENAI,
      FORMATS.OLLAMA,
      "gpt-oss-120b",
      { messages: [{ role: "user", content: [{ type: "image_url", image_url: { url: dataUri } }] }] },
      false,
      null,
      "ollama",
    );

    expect(out.messages).toEqual([{ role: "user", content: "", images: [image] }]);
  });
});
