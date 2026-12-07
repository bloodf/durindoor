import { describe, expect, it } from "vitest";
import commandcode from "../../open-sse/providers/registry/commandcode.js";
import { PROVIDER_MODELS } from "../../open-sse/config/providerModels.js";

describe("Command Code GLM-5.4 discovery (9Router #5951)", () => {
  it("exposes the exact upstream model in both the registry and public model source", () => {
    for (const models of [commandcode.models, PROVIDER_MODELS.commandcode]) {
      expect(models.filter(({ id }) => id === "zai-org/GLM-5.4")).toEqual([
        { id: "zai-org/GLM-5.4", name: "GLM 5.4" },
      ]);
    }
  });

  it("preserves existing GLM models and live model passthrough", () => {
    expect(commandcode.models.map(({ id }) => id)).toEqual(expect.arrayContaining([
      "zai-org/GLM-5.2", "zai-org/GLM-5.2-Fast", "zai-org/GLM-5.1", "zai-org/GLM-5",
    ]));
    expect(commandcode.passthroughModels).toBe(true);
  });
});
