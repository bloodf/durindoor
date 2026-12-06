/**
 * Unit tests for the shared GigaChat token exchange (issue #2291).
 * The provider test and validate paths both call exchangeGigaChatApiKey with
 * their own fetcher; these tests drive it with a fake fetcher, no network.
 */
import { describe, it, expect } from "vitest";
import { exchangeGigaChatApiKey } from "../../src/lib/providers/gigachatToken.js";
import { PROVIDERS } from "../../open-sse/config/providers.js";

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function recordingFetcher(response) {
  const calls = [];
  const fetcher = async (url, options) => {
    calls.push({ url, options });
    return response;
  };
  return { fetcher, calls };
}

describe("exchangeGigaChatApiKey", () => {
  it("posts the Basic credential, form body with the default scope, and an RqUID", async () => {
    const { fetcher, calls } = recordingFetcher(jsonResponse({ access_token: "tok-123" }));

    const token = await exchangeGigaChatApiKey("abc==", fetcher);

    expect(token).toBe("tok-123");
    expect(calls).toHaveLength(1);
    const [{ url, options }] = calls;
    expect(url).toBe(PROVIDERS.gigachat.tokenUrl);
    expect(options.method).toBe("POST");
    expect(options.headers.Authorization).toBe("Basic abc==");
    expect(options.headers["Content-Type"]).toBe("application/x-www-form-urlencoded");
    expect(options.headers.Accept).toBe("application/json");
    expect(options.headers.RqUID).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
    expect(options.body).toBeInstanceOf(URLSearchParams);
    expect(options.body.get("scope")).toBe(PROVIDERS.gigachat.tokenScope || "GIGACHAT_API_PERS");
    expect(options.body.get("scope")).toBe("GIGACHAT_API_PERS");
  });

  it("returns null when the token endpoint answers not ok", async () => {
    const { fetcher } = recordingFetcher(jsonResponse({ access_token: "tok-123" }, 401));

    await expect(exchangeGigaChatApiKey("bad", fetcher)).resolves.toBeNull();
  });

  it("returns null when the response body is not JSON", async () => {
    const { fetcher } = recordingFetcher(new Response("<html>oops</html>", { status: 200 }));

    await expect(exchangeGigaChatApiKey("abc", fetcher)).resolves.toBeNull();
  });

  it("returns null when the JSON body carries no access_token", async () => {
    const { fetcher } = recordingFetcher(jsonResponse({ expires_at: 1 }));

    await expect(exchangeGigaChatApiKey("abc", fetcher)).resolves.toBeNull();
  });
});
