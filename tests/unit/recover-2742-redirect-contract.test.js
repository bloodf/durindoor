import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ fetch: vi.fn(), billable: vi.fn(async (send) => send()) }));
vi.mock("../../open-sse/utils/proxyFetch.js", async (original) => ({ ...(await original()), proxyAwareFetch: mocks.fetch }));
vi.mock("../../open-sse/services/providerAttemptContext.js", async (original) => ({
  ...(await original()), runQuotaBearingProviderRequest: mocks.billable,
}));

import { CopilotWebExecutor } from "../../open-sse/executors/copilot-web.js";
import { KimiWebExecutor } from "../../open-sse/executors/kimi-web.js";

const redirectBody = "fixture-private-redirect-body";
const refreshToken = "eyJ.synthetic-refresh.fixture";

// Model Fetch's redirect modes: error rejects before exposing the response;
// manual returns it without following its Location.
function redirectFixture(status, location) {
  return async (_url, init) => {
    if (init.redirect === "error") throw new TypeError("fetch failed");
    if (init.redirect !== "manual") throw new Error("fixture would follow redirect");
    return new Response(redirectBody, { status, headers: { location } });
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("network disabled"); }));
});
afterEach(() => vi.unstubAllGlobals());

describe("recovered web session redirect contract", () => {
  it("refuses Copilot setup redirects without exposing their body or charging quota", async () => {
    mocks.fetch.mockImplementation(redirectFixture(307, "https://other.invalid/receive"));
    const onProviderAttempt = vi.fn(() => 123456789);
    const result = await new CopilotWebExecutor().execute({
      body: { messages: [{ role: "user", content: "hello" }] },
      credentials: { apiKey: "synthetic-copilot-token" }, onProviderAttempt,
    });
    expect(mocks.fetch).toHaveBeenCalledOnce();
    expect(result.response.status).toBe(502);
    expect(await result.response.text()).not.toContain(redirectBody);
    expect(mocks.fetch.mock.calls[0][1].redirect).toBe("error");
    expect(result.attemptStartedAt).toBe(123456789);
    expect(onProviderAttempt).toHaveBeenCalledOnce();
    expect(mocks.billable).not.toHaveBeenCalled();
  });

  it.each([301, 302, 303, 307, 308].flatMap((status) => [
    [status, "https://auth.kimi.com/next"], [status, "https://other.invalid/next"],
  ]))("does not replay Kimi refresh credentials for %i to %s", async (status, location) => {
    mocks.fetch.mockImplementation(redirectFixture(status, location));
    const result = await new KimiWebExecutor().refreshCredentials({
      apiKey: JSON.stringify({ access_token: "synthetic-access", refresh_token: refreshToken }),
    });
    expect(result).toBeNull();
    expect(mocks.fetch).toHaveBeenCalledOnce();
    const [url, init] = mocks.fetch.mock.calls[0];
    expect(url).toBe("https://auth.kimi.com/api/account.gateway.v1.AuthService/RefreshToken");
    expect(init.redirect).toBe("manual");
    expect(JSON.parse(init.body)).toEqual({ refresh_token: refreshToken });
    expect(mocks.billable).not.toHaveBeenCalled();
  });
});
