import { describe, expect, it } from "vitest";
import { getExecutor } from "../../open-sse/executors/index.js";

describe("OmniRoute a10488825667eb847e83113d6eecf9bdc01863ed CodeBuddy CLI identity", () => {
  it.each(["oauth", "mixed", "apikey"])("preserves the regional client identity for %s credentials", async (mode) => {
    const identities = {};
    for (const provider of ["codebuddy-intl", "codebuddy-cn"]) {
      await getExecutor(provider).execute({
        model: "test", body: { messages: [] }, stream: true,
        credentials: mode === "apikey" ? { apiKey: "synthetic-key" }
          : { accessToken: "synthetic-oauth", ...(mode === "mixed" ? { apiKey: "ignored-key" } : {}) },
        directFetch: async (_url, init) => {
          identities[provider] = init.headers;
          return new Response("denied", { status: 401 });
        },
        requestPolicy: { maxTransportAttempts: 1 },
      });
    }
    if (mode !== "apikey") {
      expect(identities["codebuddy-intl"]).toMatchObject({
        "User-Agent": "CLI/2.175.0 CodeBuddy/2.175.0",
        "X-IDE-Type": "CLI", "X-IDE-Name": "CLI", "X-IDE-Version": "2.175.0",
      });
      expect(identities["codebuddy-cn"]["X-IDE-Version"]).toBeUndefined();
      for (const headers of Object.values(identities)) {
        expect(headers.Authorization).toBe("Bearer synthetic-oauth");
        expect(headers["X-API-Key"]).toBeUndefined();
      }
      return;
    }
    expect(identities["codebuddy-intl"]).toMatchObject({
      "User-Agent": "WorkBuddy/5.9.3 workbuddy-ai/5.9.3 CLI/2.165.0",
      "X-IDE-Type": "WorkBuddy", "X-IDE-Name": "WorkBuddy", "X-IDE-Version": "5.9.3",
    });
    expect(identities["codebuddy-cn"]["X-IDE-Version"]).toBe("5.9.3");
  });
});
