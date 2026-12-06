import { describe, expect, it } from "vitest";
import { probeAssemblyAiKey } from "../../open-sse/services/assemblyai.js";
import { classifyOpenCodeGoValidation } from "../../open-sse/services/usage/opencode-go.js";

const fetcherReturning = (status) => async () => ({ ok: status >= 200 && status < 300, status });

describe("auth-failure status probes (#2291)", () => {
  it.each([401, 403])("AssemblyAI reports 'Invalid API key' for HTTP %i", async (status) => {
    await expect(probeAssemblyAiKey("key", fetcherReturning(status))).resolves.toEqual({
      valid: false,
      error: "Invalid API key",
    });
  });

  it.each([401, 403])("OpenCode Go reports 'Invalid API key' for HTTP %i", (status) => {
    expect(classifyOpenCodeGoValidation({ ok: false, status }, "")).toEqual({
      valid: false,
      error: "Invalid API key",
    });
  });

  it("OpenCode Go treats a CreditsError body as a valid key even on an auth status", () => {
    const body = JSON.stringify({ error: { type: "CreditsError" } });
    expect(classifyOpenCodeGoValidation({ ok: false, status: 403 }, body)).toEqual({ valid: true, error: null });
    expect(classifyOpenCodeGoValidation({ ok: false, status: 401 }, body)).toEqual({ valid: true, error: null });
  });

  it("AssemblyAI keeps the unavailable message for a 500", async () => {
    await expect(probeAssemblyAiKey("key", fetcherReturning(500))).resolves.toEqual({
      valid: false,
      error: "Unable to verify API key (AssemblyAI returned 500)",
    });
  });

  it("OpenCode Go keeps the unavailable message for a 500", () => {
    expect(classifyOpenCodeGoValidation({ ok: false, status: 500 }, "")).toEqual({
      valid: false,
      error: "Provider unavailable - try again later",
    });
  });
});
