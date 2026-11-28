import { describe, expect, it } from "vitest";
import { getExecutor } from "../../open-sse/executors/index.js";

describe("OmniRoute a10488825667eb847e83113d6eecf9bdc01863ed CodeBuddy CLI identity", () => {
  it("sends the international CLI identity for both regional API-key requests", async () => {
    const identities = {};
    for (const provider of ["codebuddy-intl", "codebuddy-cn"]) {
      await getExecutor(provider).execute({
        model: "test", body: { messages: [] }, stream: true,
        credentials: { apiKey: "synthetic-key" },
        directFetch: async (_url, init) => {
          identities[provider] = init.headers;
          return new Response("denied", { status: 401 });
        },
        requestPolicy: { maxTransportAttempts: 1 },
      });
    }
    expect(identities["codebuddy-intl"]).toMatchObject({
      "User-Agent": "WorkBuddy/5.9.3 workbuddy-ai/5.9.3 CLI/2.165.0",
      "X-IDE-Type": "WorkBuddy", "X-IDE-Name": "WorkBuddy", "X-IDE-Version": "5.9.3",
    });
    expect(identities["codebuddy-cn"]["X-IDE-Version"]).toBe("5.9.3");
  });
});
