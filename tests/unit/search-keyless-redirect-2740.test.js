import dns from "node:dns";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handleSearchCore } from "../../open-sse/handlers/search/index.js";
import * as proxyTransport from "../../open-sse/utils/proxyFetch.js";
import { runQuotaBearingProviderRequest, runWithProviderAttemptContext } from "../../open-sse/services/providerAttemptContext.js";

const CONFIG = {
  id: "searxng", authType: "none", method: "GET",
  baseUrl: "http://localhost:8888/search"
};
const PUBLIC = "https://198.51.100.20/search";
const results = () => new Response(JSON.stringify({
  results: [{ title: "Fixture", url: "https://example.com/a", content: "Preview" }]
}), { headers: { "content-type": "application/json" } });
const redirect = (location) => new Response(null, { status: 302, headers: { location } });
const search = (providerConfig = CONFIG, body = { query: "fixture" }, credentials = null) =>
  handleSearchCore({ body, provider: { id: "searxng" }, providerConfig, credentials });

beforeEach(() => {
  // Never perform live DNS. Individual cases supply synthetic answers.
  vi.spyOn(dns.promises, "lookup").mockImplementation(async (host) => {
    throw new Error(`Unexpected DNS fixture: ${host}`);
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("keyless registry redirect boundary (#2740)", () => {
  it("refuses an automatic redirect to another private origin through the real handler", async () => {
    const visited = [];
    const fetchSpy = vi.fn(async (url, init) => {
      visited.push(String(url));
      if (String(url).startsWith("http://localhost:8888/")) {
        // Model native fetch following the redirect inside its first call.
        if (init.redirect !== "manual" && init.redirect !== "error") {
          visited.push("http://127.0.0.1:22/");
          return results();
        }
        return redirect("http://127.0.0.1:22/");
      }
      return results();
    });
    vi.stubGlobal("fetch", fetchSpy);

    const result = await search();
    expect(result.success).toBe(false);
    expect(result.status).toBe(502);
    expect(result.error).toBe("searxng error: Blocked URL: internal host");
    expect(visited).toEqual(["http://localhost:8888/search?q=fixture&format=json&categories=general"]);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("allows the initial private endpoint and relative same-origin redirect", async () => {
    const fetchSpy = vi.fn().mockResolvedValueOnce(redirect("/next")).mockResolvedValueOnce(results());
    vi.stubGlobal("fetch", fetchSpy);
    const result = await search();
    expect(result.success).toBe(true);
    expect(result.data.results.map(({ title, url, snippet }) => ({ title, url, snippet })))
      .toEqual([{ title: "Fixture", url: "https://example.com/a", snippet: "Preview" }]);
    expect(fetchSpy.mock.calls.map(([url]) => String(url))).toEqual([
      "http://localhost:8888/search?q=fixture&format=json&categories=general", "http://localhost:8888/next"
    ]);
    expect(fetchSpy.mock.calls.map(([, init]) => init.redirect)).toEqual(["manual", "manual"]);
    expect(dns.promises.lookup).not.toHaveBeenCalled();
  });

  it.each([
    "http://service.internal/search", "http://169.254.169.254/latest", "http://10.0.0.1/",
    "http://[::1]/", "https://localhost:8888/next", "http://localhost:8889/next"
  ])("refuses a different internal origin: %s", async (target) => {
    const fetchSpy = vi.fn().mockResolvedValue(redirect(target));
    vi.stubGlobal("fetch", fetchSpy);
    const result = await search();
    expect(result.success).toBe(false);
    expect(result.status).toBe(502);
    expect(result.error).toBe("searxng error: Blocked URL: internal host");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("refuses a DNS name with a mixed public/private answer before dispatch", async () => {
    dns.promises.lookup.mockResolvedValue([
      { address: "198.51.100.20", family: 4 }, { address: "10.0.0.8", family: 4 }
    ]);
    const fetchSpy = vi.fn().mockResolvedValue(redirect("https://search.example.net/next"));
    vi.stubGlobal("fetch", fetchSpy);
    const result = await search();
    expect(result.success).toBe(false);
    expect(result.error).toBe("searxng error: Blocked URL: hostname resolves to an internal host");
    expect(dns.promises.lookup).toHaveBeenCalledWith("search.example.net", { all: true, verbatim: true });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("validates every foreign hop, including public then private", async () => {
    const fetchSpy = vi.fn().mockResolvedValueOnce(redirect(PUBLIC))
      .mockResolvedValueOnce(redirect("http://192.168.1.2/secret"));
    vi.stubGlobal("fetch", fetchSpy);
    const result = await search();
    expect(result.success).toBe(false);
    expect(result.error).toBe("searxng error: Blocked URL: internal host");
    expect(fetchSpy.mock.calls.map(([url]) => String(url))).toEqual([
      "http://localhost:8888/search?q=fixture&format=json&categories=general", PUBLIC
    ]);
  });

  it("rechecks DNS on subsequent hops on the same foreign origin", async () => {
    dns.promises.lookup.mockResolvedValueOnce([{ address: "198.51.100.20", family: 4 }])
      .mockResolvedValueOnce([{ address: "127.0.0.1", family: 4 }]);
    const fetchSpy = vi.fn().mockResolvedValueOnce(redirect("https://search.example.net/one"))
      .mockResolvedValueOnce(redirect("/two"));
    vi.stubGlobal("fetch", fetchSpy);
    const result = await search();
    expect(result.success).toBe(false);
    expect(result.error).toBe("searxng error: Blocked URL: hostname resolves to an internal host");
    expect(dns.promises.lookup).toHaveBeenCalledTimes(2);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it.each(["http://198.51.100.20/search", "https://198.51.100.20:8443/search"])(
    "permits scheme/port changes when the new origin is public: %s", async (target) => {
      const fetchSpy = vi.fn().mockResolvedValueOnce(redirect(target)).mockResolvedValueOnce(results());
      vi.stubGlobal("fetch", fetchSpy);
      const result = await search({ ...CONFIG, baseUrl: PUBLIC });
      expect(result.success).toBe(true);
      expect(fetchSpy).toHaveBeenCalledTimes(2);
      expect(fetchSpy.mock.calls[1][0]).toBe(target);
    }
  );

  it("allows five redirects but refuses the sixth", async () => {
    const fetchSpy = vi.fn().mockResolvedValue(redirect("/next"));
    vi.stubGlobal("fetch", fetchSpy);
    const result = await search();
    expect(result.success).toBe(false);
    expect(result.error).toBe("searxng error: Blocked URL: too many redirects");
    expect(fetchSpy).toHaveBeenCalledTimes(6);
  });

  it("succeeds at the five-redirect boundary", async () => {
    const fetchSpy = vi.fn();
    for (let i = 0; i < 5; i++) fetchSpy.mockResolvedValueOnce(redirect(`/hop-${i}`));
    fetchSpy.mockResolvedValueOnce(results());
    vi.stubGlobal("fetch", fetchSpy);
    expect((await search()).success).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(6);
  });

  it("surfaces redirects without following when the provider forbids them", async () => {
    const fetchSpy = vi.fn().mockResolvedValue(redirect("http://10.0.0.1/"));
    vi.stubGlobal("fetch", fetchSpy);
    const result = await search({ ...CONFIG, preventRedirects: true });
    expect(result.success).toBe(false);
    expect(result.status).toBe(302);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(dns.promises.lookup).not.toHaveBeenCalled();
  });

  it.each(["caller", "stored"])("still rejects a private %s override", async (source) => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const result = await search(CONFIG,
      { query: "fixture", ...(source === "caller" ? { provider_options: { baseUrl: "http://10.0.0.1/" } } : {}) },
      source === "stored" ? { providerSpecificData: { baseUrl: "http://10.0.0.1/" } } : null);
    expect(result.success).toBe(false);
    expect(result.status).toBe(400);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("keeps the same abort signal across hops and propagates timeout", async () => {
    vi.useFakeTimers();
    try {
      const fetchSpy = vi.fn().mockResolvedValueOnce(redirect("/next"))
        .mockImplementationOnce((_url, init) => new Promise((_resolve, reject) => {
          init.signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
        }));
      vi.stubGlobal("fetch", fetchSpy);
      const pending = search({ ...CONFIG, timeoutMs: 20 });
      await vi.advanceTimersByTimeAsync(20);
      const result = await pending;
      expect(result.success).toBe(false);
      expect(result.status).toBe(504);
      expect(result.error).toBe("searxng timeout: Aborted");
      expect(fetchSpy).toHaveBeenCalledTimes(2);
      expect(fetchSpy.mock.calls[0][1].signal).toBe(fetchSpy.mock.calls[1][1].signal);
      expect(fetchSpy.mock.calls[1][1].signal.aborted).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("routes each permitted hop through the stored relay without bypassing it", async () => {
    const relayFetch = vi.fn().mockResolvedValueOnce(redirect("/next")).mockResolvedValueOnce(results());
    const restore = proxyTransport.__setOriginalFetchForTesting(relayFetch);
    const directFetch = vi.fn(() => { throw new Error("Direct transport forbidden"); });
    vi.stubGlobal("fetch", directFetch);
    try {
      const result = await search({ ...CONFIG, baseUrl: PUBLIC }, { query: "fixture" }, {
        providerSpecificData: { vercelRelayUrl: "https://relay.example.net/" }
      });
      expect(result.success).toBe(true);
      expect(relayFetch).toHaveBeenCalledTimes(2);
      expect(relayFetch.mock.calls.map(([url]) => url)).toEqual(["https://relay.example.net/", "https://relay.example.net/"]);
      expect(relayFetch.mock.calls.map(([, init]) => init.headers.get("x-relay-target"))).toEqual([
        "https://198.51.100.20", "https://198.51.100.20"
      ]);
      expect(directFetch).not.toHaveBeenCalled();
    } finally {
      restore();
    }
  });

  it("keeps strict proxy routing and blocks a private redirect before a second proxy send", async () => {
    const proxyUrl = "http://proxy.example.net:8080";
    const dispatcher = { dispatch: vi.fn(() => { throw new Error("No live transport"); }) };
    proxyTransport.__setProxyDispatcherForTesting(proxyUrl, dispatcher);
    const proxyFetch = vi.fn().mockResolvedValue(redirect("http://10.0.0.1/"));
    const restore = proxyTransport.__setOriginalFetchForTesting(proxyFetch);
    const directFetch = vi.fn(() => { throw new Error("Direct transport forbidden"); });
    vi.stubGlobal("fetch", directFetch);
    try {
      const result = await search({ ...CONFIG, baseUrl: PUBLIC }, { query: "fixture" }, {
        providerSpecificData: {
          connectionProxyEnabled: true, connectionProxyUrl: proxyUrl,
          strictProxy: true, disableEnvProxy: true
        }
      });
      expect(result.success).toBe(false);
      expect(result.error).toBe("searxng error: Blocked URL: internal host");
      expect(proxyFetch).toHaveBeenCalledTimes(1);
      expect(proxyFetch.mock.calls[0][1].dispatcher).toBe(dispatcher);
      expect(proxyFetch.mock.calls[0][1].redirect).toBe("manual");
      expect(directFetch).not.toHaveBeenCalled();
    } finally {
      restore();
      proxyTransport.__clearProxyDispatchersForTesting();
    }
  });

  it("retains the quota transport's redirect refusal", async () => {
    const fetchSpy = vi.fn(async (_url, init) => {
      expect(init.redirect).toBe("error");
      throw new TypeError("Redirect refused");
    });
    vi.stubGlobal("fetch", fetchSpy);
    const result = await runWithProviderAttemptContext(() => Date.now(), () =>
      runQuotaBearingProviderRequest(() => search()));
    expect(result.success).toBe(false);
    expect(result.error).toBe("searxng error: Redirect refused");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
});
