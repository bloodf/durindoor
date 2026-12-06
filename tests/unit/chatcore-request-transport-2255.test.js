// tests/unit/chatcore-request-transport-2255.test.js
// Transport-resolution helpers live in open-sse/handlers/chatCore/requestTransport.js
// and are re-exported from chatCore.js so existing import paths keep working (#2255).
import { describe, expect, it } from "vitest";
import { FORMATS } from "../../open-sse/translator/formats.js";
import { getTargetFormat } from "../../open-sse/services/provider.js";
import * as chatCore from "../../open-sse/handlers/chatCore.js";
import * as requestTransport from "../../open-sse/handlers/chatCore/requestTransport.js";

describe("chatCore request transport helpers (#2255)", () => {
  it("re-exports the same functions from the new module on both import paths", () => {
    expect(chatCore.resolveRequestTransport).toBe(requestTransport.resolveRequestTransport);
    expect(chatCore.resolveKiroTranslationModel).toBe(requestTransport.resolveKiroTranslationModel);
  });

  it("returns the canonical suffixed id for a Kiro target", () => {
    expect(
      requestTransport.resolveKiroTranslationModel(FORMATS.KIRO, "kr", "gpt-5.6-sol-thinking", "gpt-5.6-sol"),
    ).toBe("gpt-5.6-sol-thinking");
  });

  it("forces an opencode muse model onto the Responses transport", () => {
    const transport = requestTransport.resolveRequestTransport({
      provider: "opencode",
      alias: "oc",
      model: "muse-spark-1.2",
      sourceFormat: FORMATS.CLAUDE,
      credentials: { apiKey: "test" },
    });
    expect(transport.targetFormat).toBe(FORMATS.OPENAI_RESPONSES);
  });

  it("falls back to the provider default format when there are no credentials", () => {
    const transport = requestTransport.resolveRequestTransport({
      provider: "openai",
      alias: "openai",
      model: "gpt-4o",
      sourceFormat: FORMATS.CLAUDE,
      credentials: null,
    });
    expect(transport.runtimeTransport).toBeNull();
    expect(transport.targetFormat).toBe(getTargetFormat("openai", null));
    expect(transport.targetFormat).toBe(FORMATS.OPENAI);
  });
});
