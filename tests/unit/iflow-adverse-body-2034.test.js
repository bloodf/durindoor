import { afterEach, describe, expect, it, vi } from "vitest";
import { exchangeTokens } from "../../src/lib/oauth/providers.js";
import iflow from "../../open-sse/providers/registry/iflow.js";

afterEach(() => vi.unstubAllGlobals());
const redirect = "http://localhost/callback";

describe("iFlow adverse body contracts", () => {
  it.each(["token", "profile"])("cancels a rejected %s body and returns a fixed error", async (stage) => {
    let cancelled = false;
    const rejected = new Response(new ReadableStream({ cancel() { cancelled = true; } }), { status: 400 });
    const fetch = vi.fn(async (url) => {
      if (url === iflow.oauth.tokenUrl) return stage === "token" ? rejected : Response.json({ access_token: "fake-access" });
      if (url.startsWith(iflow.oauth.userInfoUrl) && stage === "profile") return rejected;
      throw new Error("Unexpected outbound request");
    });
    vi.stubGlobal("fetch", fetch);
    await expect(exchangeTokens("iflow", "fake-code", redirect)).rejects.toThrow(stage === "token" ? "iFlow token exchange failed" : "iFlow user info request failed");
    expect(cancelled).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(stage === "token" ? 1 : 2);
  });

  it.each(["token", "profile"])("does not expose malformed %s JSON content", async (stage) => {
    const fetch = vi.fn(async (url) => {
      if (url === iflow.oauth.tokenUrl && stage === "profile") return Response.json({ access_token: "fake-access" });
      if (url === iflow.oauth.tokenUrl || url.startsWith(iflow.oauth.userInfoUrl)) return new Response('fake-secret-2034 invalid JSON');
      throw new Error("Unexpected outbound request");
    });
    vi.stubGlobal("fetch", fetch);
    const error = await exchangeTokens("iflow", "fake-code", "http://localhost/callback").catch((caught) => caught);
    expect(error.message).not.toContain("fake-secret-2034");
  });

});
