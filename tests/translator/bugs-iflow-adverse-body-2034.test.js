import { afterEach, describe, expect, it, vi } from "vitest";
import { exchangeTokens } from "../../src/lib/oauth/providers.js";
import iflow from "../../open-sse/providers/registry/iflow.js";

afterEach(() => vi.unstubAllGlobals());

function oversizedJson(value) {
  const bytes = new TextEncoder().encode(JSON.stringify({ ...value, padding: "x".repeat(2 * 1024 * 1024) }));
  let cancelled = false;
  const body = new ReadableStream({
    start(controller) { controller.enqueue(bytes); },
    pull(controller) { return new Promise((resolve) => setTimeout(() => { if (!cancelled) controller.close(); resolve(); }, 20)); },
    cancel() { cancelled = true; },
  });
  return { response: new Response(body), wasCancelled: () => cancelled };
}

describe("iFlow adverse successful bodies", () => {
  it.fails.each(["token", "profile"])("bounds and disposes an oversized %s body", async (stage) => {
    const large = oversizedJson(stage === "token" ? { access_token: "fake-access" } : { success: true, data: { apiKey: "fake-key", email: "a@example.invalid" } });
    const fetch = vi.fn(async (url) => {
      if (url === iflow.oauth.tokenUrl) return stage === "token" ? large.response : Response.json({ access_token: "fake-access" });
      if (url.startsWith(iflow.oauth.userInfoUrl)) return stage === "profile" ? large.response : Response.json({ success: true, data: { apiKey: "fake-key", email: "a@example.invalid" } });
      throw new Error("Unexpected outbound request");
    });
    vi.stubGlobal("fetch", fetch);
    await expect(exchangeTokens("iflow", "fake-code", "http://localhost/callback")).rejects.toThrow();
    expect(large.wasCancelled()).toBe(true);
  });

});
