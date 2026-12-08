import { beforeEach, describe, expect, it, vi } from "vitest";
const transport = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock("open-sse/utils/proxyFetch.js", () => ({ proxyAwareFetch: transport.fetch }));
import { probeConnectionHealth } from "../../src/lib/providerHealthProbe.js";

beforeEach(() => transport.fetch.mockReset());

describe.each([
  ["miapi", "https://api.miapi.uk/v1/chat/completions", "miapi-grounded"],
  ["aihubmix", "https://aihubmix.com/v1/chat/completions", "auto"],
])("%s health through saved egress", (provider, chatUrl, model) => {
  it.each([200, 401, 403, 404, 503])("uses authenticated chat, not the catalog (HTTP %s)", async status => {
    transport.fetch.mockImplementation(async url => {
      if (String(url).endsWith("/models")) return Response.json({}, { status: provider === "aihubmix" ? 200 : 404 });
      return Response.json({}, { status });
    });
    const proxyConfig = { connectionProxyEnabled: true, connectionProxyUrl: "http://proxy.example.test:8080" };
    const result = await probeConnectionHealth({ provider, apiKey: "synthetic-key" }, { proxyConfig });
    expect(result.valid).toBe(status === 200);
    expect(result.status).toBe(status);
    expect(transport.fetch).toHaveBeenCalledTimes(1);
    const [url, init, route] = transport.fetch.mock.calls[0];
    expect(url).toBe(chatUrl);
    expect(init).toMatchObject({ method: "POST", redirect: "manual", headers: { Authorization: "Bearer synthetic-key" } });
    expect(JSON.parse(init.body)).toMatchObject({ model, max_tokens: 1 });
    expect(route).toMatchObject({ ...proxyConfig, strictProxy: true });
  });
});
