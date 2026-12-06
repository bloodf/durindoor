import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

// The concern owns the provider-registry dependency, so the registry is stubbed
// here: the fixture provider stands in for a registry entry that declares
// `dropClaudeCacheControl` (no shipped provider declares that quirk today, so
// the real registry cannot supply one). Every other provider keeps its real
// definition.
vi.mock("../../open-sse/providers/index.js", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    PROVIDERS: {
      ...actual.PROVIDERS,
      "quirk-fixture-provider": { quirks: { dropClaudeCacheControl: true } },
    },
  };
});

import { getClaudeProviderQuirks } from "../../open-sse/translator/concerns/claudeProviderQuirks.js";
import { prepareClaudeRequest } from "../../open-sse/translator/formats/claude.js";

const claudeSource = readFileSync(new URL("../../open-sse/translator/formats/claude.js", import.meta.url), "utf8");

const claudeBody = () => ({
  model: "claude-sonnet-4-5",
  max_tokens: 1024,
  system: [{ type: "text", text: "sys" }],
  messages: [{ role: "user", content: [{ type: "text", text: "hi" }] }],
});

describe("#2259: provider quirk reads funnel through one concern", () => {
  it("returns the registry quirks for a provider that declares dropClaudeCacheControl", () => {
    const quirks = getClaudeProviderQuirks("quirk-fixture-provider");
    expect(quirks).toEqual({ dropClaudeCacheControl: true });
    expect(quirks.dropClaudeCacheControl).toBe(true);
  });

  it("returns an empty quirks object for an unknown provider id", () => {
    const quirks = getClaudeProviderQuirks("provider-id-that-does-not-exist");
    expect(quirks).toEqual({});
    expect(quirks.dropClaudeCacheControl).toBeUndefined();
  });

  it("reads the quirks of a shipped provider from the same registry", () => {
    expect(getClaudeProviderQuirks("minimax")).toEqual({
      dropOutputConfig: true,
      preserveOutputConfigModels: ["MiniMax-M3.1-Flash", "MiniMax-M3.1-Flash-Preview"],
      requireClaudeToolType: true,
      ensureThinkingSignature: true,
    });
  });

  it("no longer imports the provider registry from the claude format facade", () => {
    expect(claudeSource).not.toMatch(/from\s+["'][^"']*providers\/index\.js["']/);
    expect(claudeSource).not.toMatch(/\bPROVIDERS\b/);
    expect(claudeSource).toMatch(/from\s+["'][^"']*concerns\/claudeProviderQuirks\.js["']/);
  });

  it("applies the funnel's quirks to the prepared Claude request", () => {
    const dropped = prepareClaudeRequest(claudeBody(), "quirk-fixture-provider");
    expect(dropped.system[0].cache_control).toBeUndefined();

    const kept = prepareClaudeRequest(claudeBody(), "claude");
    expect(kept.system[0].cache_control).toEqual({ type: "ephemeral", ttl: "1h" });
  });
});
