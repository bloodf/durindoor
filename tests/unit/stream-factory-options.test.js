import { describe, it, expect } from "vitest";
import { createSSETransformStreamWithLogger, createPassthroughStreamWithLogger } from "../../open-sse/utils/stream.js";
import { FORMATS } from "../../open-sse/translator/formats.js";

describe("stream factories take one options object", () => {
  it("rejects an old positional translate call", () => {
    expect(() => createSSETransformStreamWithLogger(FORMATS.OPENAI, FORMATS.CLAUDE, "openai"))
      .toThrow(new TypeError("createSSETransformStreamWithLogger expects one options object"));
    expect(() => createSSETransformStreamWithLogger(null)).toThrow(TypeError);
    expect(() => createSSETransformStreamWithLogger()).toThrow("createSSETransformStreamWithLogger expects one options object");
  });

  it("rejects an old positional passthrough call", () => {
    expect(() => createPassthroughStreamWithLogger("openai", null, null, "m"))
      .toThrow(new TypeError("createPassthroughStreamWithLogger expects one options object"));
    expect(() => createPassthroughStreamWithLogger(null)).toThrow(TypeError);
    expect(() => createPassthroughStreamWithLogger([])).toThrow("createPassthroughStreamWithLogger expects one options object");
  });

  it("still requires runtime on the translate factory", () => {
    expect(() => createSSETransformStreamWithLogger({ targetFormat: FORMATS.OPENAI, sourceFormat: FORMATS.CLAUDE, provider: "openai" }))
      .toThrow(new TypeError("stream runtime is missing: appendRequestLog"));
  });

  it("still requires runtime on the passthrough factory", () => {
    expect(() => createPassthroughStreamWithLogger({ provider: "openai", targetFormat: FORMATS.OPENAI }))
      .toThrow(new TypeError("stream runtime is missing: appendRequestLog"));
  });
});
