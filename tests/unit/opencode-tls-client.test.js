import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Upstream ce060c79: opencode.ai's free tier keys on the TLS ClientHello, so
// the no-proxy path goes through wreq-js with the accepted cipher list. wreq-js
// is optional: when it cannot load, requests stay on native fetch.

// The TLS client steps aside when proxy env vars are set; start each test clean.
beforeEach(() => {
  for (const name of ["HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy", "ALL_PROXY", "all_proxy"]) vi.stubEnv(name, "");
  vi.stubEnv("OPENCODE_TLS_FRESH", "");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.doUnmock("wreq-js");
  vi.restoreAllMocks();
  vi.resetModules();
});

function mockWreq() {
  const transport = { close: vi.fn(async () => {}) };
  const transports = [];
  const createTransport = vi.fn(async () => {
    const next = transports.length ? { close: vi.fn(async () => {}) } : transport;
    transports.push(next);
    return next;
  });
  const fetch = vi.fn(async () => new Response("data: ok\n\n", {
    status: 200,
    headers: { "content-type": "text/event-stream" },
  }));
  vi.doMock("wreq-js", () => ({ createTransport, fetch }));
  return { transport, transports, createTransport, fetch };
}

describe("opencodeTlsClient lazy loader", () => {
  it("resolves to null and warns once when wreq-js cannot load", async () => {
    vi.resetModules();
    vi.doMock("wreq-js", () => {
      throw new Error("Cannot find module 'wreq-js'");
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { getOpencodeTlsFetch } = await import("../../open-sse/services/opencodeTlsClient.js");

    expect(await getOpencodeTlsFetch()).toBeNull();
    expect(await getOpencodeTlsFetch()).toBeNull();
    expect(warn).toHaveBeenCalledOnce();
    expect(warn.mock.calls[0][0]).toMatch(/wreq-js unavailable.*native fetch/);
  });

  it("builds fresh cookie-less transports with the accepted cipher list and streams the response", async () => {
    vi.resetModules();
    const { transport, createTransport, fetch } = mockWreq();
    const { getOpencodeTlsFetch, __test__ } = await import("../../open-sse/services/opencodeTlsClient.js");

    const send = await getOpencodeTlsFetch();
    const signal = new AbortController().signal;
    const res = await send("https://opencode.ai/inference/v1/chat/completions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
      signal,
      redirect: "error",
    });
    const second = await (await getOpencodeTlsFetch())("https://opencode.ai/b", {});

    expect(createTransport).toHaveBeenCalledTimes(2);
    expect(createTransport.mock.calls[0][0].emulation.tlsOptions.cipherList).toBe(__test__.OPENCODE_CIPHER_LIST);
    expect(__test__.OPENCODE_CIPHER_LIST.split(":")).toHaveLength(17);
    expect(__test__.OPENCODE_CIPHER_LIST.startsWith("TLS_AES_128_GCM_SHA256:")).toBe(true);
    expect(fetch.mock.calls[0][1]).toMatchObject({
      method: "POST",
      body: "{}",
      signal,
      redirect: "error",
      transport,
      cookieMode: "ephemeral",
      // wreq's timeout covers the whole body; any value would cut long SSE.
      timeout: 0,
    });
    expect(res).toBeInstanceOf(Response);
    expect(res.headers.get("content-type")).toBe("text/event-stream");
    expect(await res.text()).toBe("data: ok\n\n");
    expect(await second.text()).toBe("data: ok\n\n");
  });
});

describe("opencodeTlsClient proxy environment", () => {
  it("keeps native fetch while proxy env vars are set, since wreq would apply them itself", async () => {
    vi.resetModules();
    vi.stubEnv("HTTPS_PROXY", "http://127.0.0.1:9");
    const { createTransport } = mockWreq();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { getOpencodeTlsFetch } = await import("../../open-sse/services/opencodeTlsClient.js");
    expect(await getOpencodeTlsFetch()).toBeNull();
    expect(await getOpencodeTlsFetch()).toBeNull();
    expect(createTransport).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledOnce();
    expect(warn.mock.calls[0][0]).toMatch(/proxy environment variables/);
  });
});

describe("opencodeTlsClient response handling", () => {
  it("cancels the upstream body when the caller aborts mid-stream", async () => {
    vi.resetModules();
    const { fetch } = mockWreq();
    let cancelled = null;
    fetch.mockImplementation(async () => new Response(new ReadableStream({
      start(controller) { controller.enqueue(new TextEncoder().encode("data: 1\n\n")); },
      cancel(reason) { cancelled = reason ?? true; },
    }), { status: 200, headers: { "content-type": "text/event-stream" } }));
    const { getOpencodeTlsFetch } = await import("../../open-sse/services/opencodeTlsClient.js");
    const controller = new AbortController();
    const res = await (await getOpencodeTlsFetch())("https://opencode.ai/a", { signal: controller.signal });
    const reader = res.body.getReader();
    expect(new TextDecoder().decode((await reader.read()).value)).toBe("data: 1\n\n");

    controller.abort();
    await expect(reader.read()).rejects.toThrow();
    await vi.waitFor(() => expect(cancelled).not.toBeNull());
  });

  it.each([204, 205, 304])("returns a null body for status %i", async (status) => {
    vi.resetModules();
    const { fetch } = mockWreq();
    fetch.mockImplementation(async () => ({
      status,
      statusText: "",
      headers: new Headers({ etag: "x" }),
      body: new ReadableStream(),
    }));
    const { getOpencodeTlsFetch } = await import("../../open-sse/services/opencodeTlsClient.js");
    const res = await (await getOpencodeTlsFetch())("https://opencode.ai/a", {});
    expect(res.status).toBe(status);
    expect(res.body).toBeNull();
    expect(res.headers.get("etag")).toBe("x");
  });

  it("retries createTransport after a setup failure instead of caching null", async () => {
    vi.resetModules();
    const { createTransport } = mockWreq();
    const transport = await createTransport();
    createTransport.mockReset();
    createTransport.mockRejectedValueOnce(new Error("native init failed")).mockResolvedValue(transport);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { getOpencodeTlsFetch } = await import("../../open-sse/services/opencodeTlsClient.js");

    expect(await getOpencodeTlsFetch()).toBeNull();
    expect(warn.mock.calls[0][0]).toMatch(/transport setup failed.*native fetch/);
    expect(await getOpencodeTlsFetch()).toBeTypeOf("function");
    expect(createTransport).toHaveBeenCalledTimes(2);
  });
});

describe("proxyAwareFetch directFetch hook", () => {
  async function withNativeFetch(nativeFetch, run) {
    vi.resetModules();
    const savedFetch = globalThis.fetch;
    globalThis.fetch = nativeFetch;
    try {
      const { proxyAwareFetch } = await import("../../open-sse/utils/proxyFetch.js");
      return await run(proxyAwareFetch);
    } finally {
      globalThis.fetch = savedFetch;
    }
  }

  it("leaves a configured relay in charge and never calls directFetch", async () => {
    const nativeFetch = vi.fn(async () => new Response("relay"));
    const directFetch = vi.fn(async () => new Response("tls"));
    await withNativeFetch(nativeFetch, async (proxyAwareFetch) => {
      const res = await proxyAwareFetch("https://opencode.ai/inference/v1/chat/completions", {
        method: "POST",
        body: "{}",
        directFetch,
      }, { vercelRelayUrl: "https://relay.example.com/" });
      expect(await res.text()).toBe("relay");
    });
    expect(directFetch).not.toHaveBeenCalled();
    expect(nativeFetch.mock.calls[0][0]).toBe("https://relay.example.com/");
  });

  it("uses the proxy when it works and directFetch only after a non-strict proxy fails", async () => {
    const proxyOptions = { enabled: true, url: "http://127.0.0.1:9" };
    const working = vi.fn(async () => new Response("proxied"));
    const directFetch = vi.fn(async () => new Response("tls"));
    await withNativeFetch(working, async (proxyAwareFetch) => {
      const res = await proxyAwareFetch("https://opencode.ai/a", { method: "POST", body: "{}", directFetch }, proxyOptions);
      expect(await res.text()).toBe("proxied");
    });
    expect(directFetch).not.toHaveBeenCalled();
    expect(working.mock.calls[0][1].dispatcher).toBeDefined();

    const failing = vi.fn(async () => { throw new TypeError("fetch failed"); });
    await withNativeFetch(failing, async (proxyAwareFetch) => {
      const res = await proxyAwareFetch("https://opencode.ai/a", { method: "POST", body: "{}", directFetch }, proxyOptions);
      expect(await res.text()).toBe("tls");
    });
    expect(failing).toHaveBeenCalledOnce();
    expect(directFetch).toHaveBeenCalledOnce();
  });

  it("does not fall back to directFetch when the failing proxy is strict", async () => {
    const failing = vi.fn(async () => { throw new TypeError("fetch failed"); });
    const directFetch = vi.fn(async () => new Response("tls"));
    await withNativeFetch(failing, async (proxyAwareFetch) => {
      await expect(proxyAwareFetch("https://opencode.ai/a", { method: "POST", body: "{}", directFetch },
        { enabled: true, url: "http://127.0.0.1:9", strictProxy: true })).rejects.toThrow(/strictProxy/);
    });
    expect(directFetch).not.toHaveBeenCalled();
  });

  it("sends the no-proxy path through directFetch and strips the hook from the options", async () => {
    vi.resetModules();
    const nativeFetch = vi.fn(async () => new Response("native"));
    const savedFetch = globalThis.fetch;
    globalThis.fetch = nativeFetch;
    try {
      const { proxyAwareFetch } = await import("../../open-sse/utils/proxyFetch.js");
      const directFetch = vi.fn(async () => new Response("tls"));
      const res = await proxyAwareFetch("https://opencode.ai/inference/v1/chat/completions", {
        method: "POST",
        body: "{}",
        directFetch,
      }, { disableEnvProxy: true });

      expect(await res.text()).toBe("tls");
      expect(nativeFetch).not.toHaveBeenCalled();
      expect(directFetch.mock.calls[0][1]).toMatchObject({ method: "POST", body: "{}" });
      expect(directFetch.mock.calls[0][1]).not.toHaveProperty("directFetch");
    } finally {
      globalThis.fetch = savedFetch;
    }
  });
});

it("keeps separate cookie-less transports for explicitly selected proxy routes", async () => {
  vi.resetModules();
  vi.stubEnv("OPENCODE_TLS_FRESH", "0");
  const { createTransport } = mockWreq();
  const { getOpencodeTlsFetch } = await import("../../open-sse/services/opencodeTlsClient.js");
  const send = await getOpencodeTlsFetch();
  const url = "https://opencode.ai/inference/v1/chat/completions";
  const dispatch = (request) => request();
  for (const proxy of ["http://127.0.0.1:3128", "http://127.0.0.1:3129", "http://127.0.0.1:3128"]) {
    const response = await send.withProxy(url, { redirect: "error" }, proxy, dispatch);
    expect(response.status).toBe(200);
    await response.text();
  }
  expect(createTransport.mock.calls.map(([config]) => config.proxy)).toEqual([
    undefined, "http://127.0.0.1:3128", "http://127.0.0.1:3129"
  ]);
});

describe("fresh TLS transport lifetime", () => {
  async function setup() {
    const mock = mockWreq();
    const client = await import("../../open-sse/services/opencodeTlsClient.js");
    return { ...mock, ...client, send: await client.getOpencodeTlsFetch() };
  }
  it("closes two independent transports only after their own buffered completion", async () => {
    const { send, transports, fetch } = await setup();
    const a = await send("https://opencode.ai/a");
    const b = await send("https://opencode.ai/b");
    expect(transports).toHaveLength(2);
    expect(fetch.mock.calls[0][1].headers.get("connection")).toBe("close");
    await a.text();
    expect(transports[0].close).toHaveBeenCalledOnce();
    expect(transports[1].close).not.toHaveBeenCalled();
    await b.text();
    expect(transports[1].close).toHaveBeenCalledOnce();
  });
  it.each(["cancel", "error", "abort", "failure", "null"])("closes exactly once on %s", async (mode) => {
    const { send, fetch, transport, resetOpencodeTlsTransport } = await setup();
    const cancel = vi.fn();
    let upstream;
    fetch.mockImplementation(async () => {
      if (mode === "failure") throw new Error("failed");
      return new Response(mode === "null" ? null : new ReadableStream({
        start(controller) { upstream = controller; }, cancel,
      }));
    });
    const controller = new AbortController();
    if (mode === "failure") await expect(send("https://opencode.ai/a")).rejects.toThrow("failed");
    else {
      const res = await send("https://opencode.ai/a", { signal: controller.signal });
      if (mode === "cancel") await res.body.cancel();
      if (mode === "error") { upstream.error(new Error("stream failed")); await expect(res.text()).rejects.toThrow("stream failed"); }
      if (mode === "abort") { controller.abort(); await expect(res.text()).rejects.toThrow(); expect(cancel).toHaveBeenCalledOnce(); }
    }
    resetOpencodeTlsTransport();
    await vi.waitFor(() => expect(transport.close).toHaveBeenCalledOnce());
  });
  it.each(["0", "false"])("retains bounded route pooling with optout %s and defers reset until completion", async (value) => {
    vi.stubEnv("OPENCODE_TLS_FRESH", value);
    const { send, transports, fetch, resetOpencodeTlsTransport } = await setup();
    const a = await send("https://opencode.ai/a");
    const b = await send("https://opencode.ai/b");
    expect(transports).toHaveLength(1);
    expect(fetch.mock.calls[0][1].headers.has("connection")).toBe(false);
    resetOpencodeTlsTransport();
    await Promise.resolve();
    expect(transports[0].close).not.toHaveBeenCalled();
    await a.text();
    expect(transports[0].close).not.toHaveBeenCalled();
    await b.text();
    expect(transports[0].close).toHaveBeenCalledOnce();
  });
  it("keeps native fallback when the next fresh transport cannot initialize", async () => {
    const { send, createTransport, getOpencodeTlsFetch } = await setup();
    await (await send("https://opencode.ai/a")).text();
    createTransport.mockRejectedValueOnce(new Error("native init failed"));
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await getOpencodeTlsFetch()).toBeNull();
    expect(await getOpencodeTlsFetch()).toBeTypeOf("function");
  });
  it("closes after streamed EOF without buffering and keeps a concurrent stream alive", async () => {
    const { send, fetch, transports } = await setup();
    const controllers = [];
    fetch.mockImplementation(async () => new Response(new ReadableStream({
      start(controller) { controllers.push(controller); },
    })));
    const a = await send("https://opencode.ai/a");
    const b = await send("https://opencode.ai/b");
    const reader = a.body.getReader();
    controllers[0].enqueue(new Uint8Array([42]));
    expect((await reader.read()).value).toEqual(new Uint8Array([42]));
    expect(transports[0].close).not.toHaveBeenCalled();
    controllers[0].close();
    expect((await reader.read()).done).toBe(true);
    expect(transports[0].close).toHaveBeenCalledOnce();
    expect(transports[1].close).not.toHaveBeenCalled();
    await b.body.cancel();
    expect(transports[1].close).toHaveBeenCalledOnce();
  });
  it("closes on abort before headers and cancels a late body exactly once", async () => {
    const { send, fetch, transport } = await setup();
    let respond;
    const cancel = vi.fn();
    fetch.mockImplementation(() => new Promise((resolve) => { respond = resolve; }));
    const controller = new AbortController();
    const pending = send("https://opencode.ai/a", { signal: controller.signal });
    controller.abort();
    expect(transport.close).toHaveBeenCalledOnce();
    respond(new Response(new ReadableStream({ cancel })));
    await expect(pending).rejects.toThrow();
    expect(cancel).toHaveBeenCalledOnce();
    expect(transport.close).toHaveBeenCalledOnce();
  });
  it("does not fetch with an already aborted signal", async () => {
    const { send, fetch, transport } = await setup();
    const controller = new AbortController();
    controller.abort();
    await expect(send("https://opencode.ai/a", { signal: controller.signal })).rejects.toThrow();
    expect(fetch).not.toHaveBeenCalled();
    expect(transport.close).toHaveBeenCalledOnce();
  });
  it.each([204, 205, 304])("closes and cancels discarded upstream bodies for status %i", async (status) => {
    const { send, fetch, transport } = await setup();
    const cancel = vi.fn();
    fetch.mockResolvedValue({ status, headers: new Headers(), body: new ReadableStream({ cancel }) });
    expect((await send("https://opencode.ai/a")).body).toBeNull();
    expect(cancel).toHaveBeenCalledOnce();
    expect(transport.close).toHaveBeenCalledOnce();
  });
  it("bounds the optout proxy pool at 16 without evicting active responses", async () => {
    vi.stubEnv("OPENCODE_TLS_FRESH", "0");
    const { send, createTransport, transports, resetOpencodeTlsTransport } = await setup();
    const responses = [];
    const dispatch = vi.fn((request) => request());
    for (let index = 0; index < 16; index++) {
      responses.push(await send.withProxy("https://opencode.ai/a", {}, `http://proxy-${index}:80`, dispatch));
    }
    expect(await send.withProxy("https://opencode.ai/a", {}, "http://overflow:80", dispatch)).toBeNull();
    expect(createTransport).toHaveBeenCalledTimes(17);
    expect(dispatch).toHaveBeenCalledTimes(16);
    resetOpencodeTlsTransport();
    await Promise.resolve();
    for (const transport of transports.slice(1)) expect(transport.close).not.toHaveBeenCalled();
    await Promise.all(responses.map((response) => response.text()));
    for (const transport of transports) expect(transport.close).toHaveBeenCalledOnce();
  });
  it("allocates no fresh proxy transport when the selected dispatcher rejects", async () => {
    const { send, createTransport, fetch } = await setup();
    await expect(send.withProxy("https://opencode.ai/a", {}, "http://proxy:80", () => {
      throw new Error("guard rejected");
    })).rejects.toThrow("guard rejected");
    expect(createTransport).toHaveBeenCalledOnce();
    expect(fetch).not.toHaveBeenCalled();
  });
  it("creates fresh proxy transports inside the selected dispatcher and never retries failures", async () => {
    const { send, fetch, createTransport, transports } = await setup();
    const dispatch = vi.fn((request) => request());
    for (const proxy of ["http://proxy-a:80", "http://proxy-b:80", "http://proxy-a:80"]) {
      await (await send.withProxy("https://opencode.ai/a", {}, proxy, dispatch)).text();
    }
    expect(createTransport.mock.calls.map(([config]) => config.proxy)).toEqual([undefined, "http://proxy-a:80", "http://proxy-b:80", "http://proxy-a:80"]);
    fetch.mockRejectedValueOnce(new Error("proxy failed"));
    await expect(send.withProxy("https://opencode.ai/a", {}, "http://proxy-a:80", dispatch)).rejects.toThrow("proxy failed");
    expect(fetch).toHaveBeenCalledTimes(4);
    expect(transports.at(-1).close).toHaveBeenCalledOnce();
    vi.stubEnv("ALL_PROXY", "http://environment:80");
    expect(await send.withProxy("https://opencode.ai/a", {}, "http://proxy-a:80", dispatch)).toBeNull();
    await expect(send("https://opencode.ai/a")).rejects.toThrow("environment changed");
    expect(dispatch).toHaveBeenCalledTimes(4);
  });
});
