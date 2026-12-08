import { beforeEach, expect, it, vi } from "vitest";
const transport = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock("open-sse/utils/proxyFetch.js", () => ({ proxyAwareFetch: transport.fetch }));
import { probeConnectionHealth } from "../../src/lib/providerHealthProbe.js";
beforeEach(() => transport.fetch.mockReset());
it.each([200, 401, 403, 404, 503])("keeps Bee's authenticated read-only probe through a saved proxy (%s)", async status => {
  transport.fetch.mockImplementation(async url => Response.json({}, { status: String(url).endsWith("/models") ? 200 : status }));
  const proxyConfig = { connectionProxyEnabled: true, connectionProxyUrl: "http://proxy.example.test:8080" };
  const result = await probeConnectionHealth({ provider: "bee", apiKey: "synthetic-key" }, { proxyConfig });
  expect(result.valid).toBe(status === 200);
  expect(result.status).toBe(status);
  expect(transport.fetch).toHaveBeenCalledTimes(1);
  const [url, init, route] = transport.fetch.mock.calls[0];
  expect(url).toBe("https://api.bee.heossi.com/bee/usage");
  expect(new Request(url, init).method).toBe("GET");
  expect(init.body).toBeUndefined();
  expect(init).toMatchObject({ redirect: "manual", headers: { Authorization: "Bearer synthetic-key" } });
  expect(route).toMatchObject({ ...proxyConfig, strictProxy: true });
});
