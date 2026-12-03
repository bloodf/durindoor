import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Inert: the public route's internal list call is a mocked fetch; no listener or network.
const { GET } = await import("../../src/app/api/v1/audio/voices/route.js");

const originalFetch = global.fetch;
const request = (query, init) => new Request(`http://public.example/v1/audio/voices${query}`, init);
const internalCall = () => global.fetch.mock.calls[0];

beforeEach(() => {
  global.fetch = vi.fn(async () => Response.json({ byLang: { Custom: { voices: [{ id: "clone-a", name: "A", lang: "Custom" }] } } }));
});
afterEach(() => {
  global.fetch = originalFetch;
});

describe("public /v1/audio/voices MiniMax forwarding (#2814)", () => {
  it.each(["minimax", "minimax-cn"])("forwards the account pin and credentials for %s", async (provider) => {
    const headers = {
      authorization: "Bearer key-a", "x-api-key": "key-b", "x-goog-api-key": "key-c", "x-9r-cli-token": "cli",
      "x-connection-id": "conn-2", cookie: "auth_token=session", origin: "http://evil.example",
    };
    const response = await GET(request(`?provider=${provider}&key=query-key`, { headers }));

    expect(response.status).toBe(200);
    expect((await response.json()).data.map((v) => v.id)).toEqual(["clone-a"]);
    const [url, options] = internalCall();
    expect(url.hostname).toBe("127.0.0.1");
    expect(url.pathname).toBe("/api/media-providers/tts/minimax/voices");
    expect(url.searchParams.get("provider")).toBe(provider === "minimax-cn" ? "minimax-cn" : null);
    expect(url.searchParams.get("key")).toBe("query-key");
    expect(Object.fromEntries(options.headers)).toEqual({
      authorization: "Bearer key-a", "x-api-key": "key-b", "x-goog-api-key": "key-c", "x-9r-cli-token": "cli", "x-connection-id": "conn-2",
    });
  });

  it("adds no pin or credential the caller did not send", async () => {
    await GET(request("?provider=minimax"));
    expect(Object.fromEntries(internalCall()[1].headers)).toEqual({});
  });

  it("cancels the internal list call with the caller's request", async () => {
    const controller = new AbortController();
    let forwarded;
    global.fetch = vi.fn((_url, options) => new Promise((_resolve, reject) => {
      forwarded = options.signal;
      options.signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), { once: true });
      controller.abort();
    }));
    const response = await GET(request("?provider=minimax", { signal: controller.signal }));
    expect(forwarded.aborted).toBe(true);
    expect(response.status).toBe(502);
  });

  it("passes an inaccessible pin error through without retrying another account", async () => {
    global.fetch = vi.fn(async () => Response.json({ error: "No minimax connection found" }, { status: 400 }));
    const response = await GET(request("?provider=minimax", { headers: { "x-connection-id": "conn-9" } }));
    expect(response.status).toBe(400);
    expect((await response.json()).error.message).toBe("No minimax connection found");
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });
});
