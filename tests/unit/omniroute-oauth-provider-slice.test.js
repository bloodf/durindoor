// OmniRoute OAuth/session provider slice.
//
// The grok-cli rotation case runs the accepted core/app refresh boundary
// (#2255/#2314). `open-sse/services/tokenRefresh.js` is app-free: it reaches
// the xAI token exchange only through the app-owned callbacks in
// `options.runtime`, so a core caller that binds no runtime fails closed and
// never spends the refresh token. The rotation case therefore drives the
// public app entry (`src/sse/services/tokenRefresh.js`), which owns the frozen
// runtime and the XaiService behind it. The core never imports app code, and
// this slice never reaches a live provider — the xAI wire is stubbed at the
// global fetch boundary.
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

function makeJwt(payload) {
  return `eyJhbGciOiJFUzI1NiJ9.${Buffer.from(JSON.stringify(payload)).toString("base64url")}.sig`;
}

const XAI_DISCOVERY_URL = "https://auth.x.ai/.well-known/openid-configuration";
const XAI_TOKEN_URL = "https://auth.x.ai/oauth2/token";

// The discovery document the xAI issuer answers with. The token endpoint is
// validated against the x.ai host before the wire uses it.
const XAI_DISCOVERY_DOCUMENT = {
  authorization_endpoint: "https://auth.x.ai/oauth2/authorize",
  token_endpoint: XAI_TOKEN_URL,
};

/**
 * Stub the xAI wire at the global fetch boundary.
 *
 * Discovery and token exchange answer from the same stub, so a case can
 * assert the real endpoint, method, content type and form body without a live
 * provider call. No request leaves the process.
 *
 * @param {object} tokens Raw xAI token fields the token endpoint answers with.
 * @returns {import("vitest").Mock} The installed fetch stub.
 */
function stubXaiWire(tokens) {
  const fetchMock = vi.fn(async (url) => {
    if (String(url) === XAI_DISCOVERY_URL) {
      return { ok: true, json: async () => ({ ...XAI_DISCOVERY_DOCUMENT }) };
    }
    return { ok: true, json: async () => ({ ...tokens }) };
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("OmniRoute OAuth/session provider slice", () => {
  beforeAll(async () => {
    // Load the app adapter before any stub is installed. The shared proxy
    // transport replaces the global fetch when it is first evaluated, so
    // importing the adapter up front keeps the stub the transport the xAI wire
    // reaches: the wire then receives the exact options it was given (the
    // selected proxy included) instead of a rewritten, dispatcher-bound one.
    await import("../../src/sse/services/tokenRefresh.js");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("exposes agy as an Antigravity-backed OAuth provider without alias collision", async () => {
    const { resolveProviderAlias } = await import("../../open-sse/services/model.js");
    const { getExecutor } = await import("../../open-sse/executors/index.js");
    const { PROVIDERS, PROVIDER_OAUTH } = await import("../../open-sse/providers/index.js");

    expect(resolveProviderAlias("agy")).toBe("agy");
    expect(PROVIDERS.agy.format).toBe("antigravity");
    expect(PROVIDERS.agy.clientId).toBe(PROVIDERS.antigravity.clientId);
    expect(PROVIDER_OAUTH.agy.tokenUrl).toBe(PROVIDER_OAUTH.antigravity.tokenUrl);
    expect(getExecutor("agy").getProvider()).toBe("agy");
  });

  it("maps grok-cli device-code tokens into serializable OAuth credentials", async () => {
    const { getProvider } = await import("../../src/lib/oauth/providers.js");
    const idToken = makeJwt({
      sub: "user-1",
      email: "grok@example.com",
      team_id: "team-1",
    });
    const grok = getProvider("grok-cli");
    expect(grok.flowType).toBe("device_code");

    const mapped = grok.mapTokens(
      {
        access_token: "access-1",
        refresh_token: "refresh-1",
        expires_in: 1800,
        scope: "openid grok-cli:access",
        id_token: idToken,
      },
      { user: { userId: "user-1", email: "grok@example.com" } }
    );

    expect(mapped.accessToken).toBe("access-1");
    expect(mapped.refreshToken).toBe("refresh-1");
    expect(mapped.expiresIn).toBe(1800);
    expect(mapped.email).toBe("grok@example.com");
    expect(mapped.providerSpecificData).toMatchObject({
      authMethod: "device_code",
      userId: "user-1",
      email: "grok@example.com",
      idToken,
    });
  });

  it("maps expiry and null refresh when device flow omits a refresh token", async () => {
    const { getProvider } = await import("../../src/lib/oauth/providers.js");
    const grok = getProvider("grok-cli");
    const mapped = grok.mapTokens({ access_token: "a", expires_in: 900 }, null);
    expect(mapped.refreshToken).toBeNull();
    expect(mapped.expiresIn).toBe(900);
    expect(mapped.providerSpecificData.authMethod).toBe("device_code");
  });

  it("refreshes grok-cli credentials through xAI token rotation", async () => {
    const fetchMock = stubXaiWire({
      access_token: "new-access",
      refresh_token: "new-refresh",
      expires_in: 900,
    });

    // The public app entry owns the frozen refresh runtime, so the core
    // receives the app-owned xAI exchange instead of failing closed unbound.
    const { refreshTokenByProvider } = await import("../../src/sse/services/tokenRefresh.js");
    const refreshed = await refreshTokenByProvider("grok-cli", { refreshToken: "old-refresh" }, null);

    expect(refreshed).toEqual({
      accessToken: "new-access",
      refreshToken: "new-refresh",
      expiresIn: 900,
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "https://auth.x.ai/oauth2/token",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          "Content-Type": "application/x-www-form-urlencoded",
        }),
      })
    );
    const tokenCall = fetchMock.mock.calls.find(([url, options]) =>
      String(url).includes("/oauth2/token") && options?.body instanceof URLSearchParams
    );
    expect(tokenCall?.[1].body.get("refresh_token")).toBe("old-refresh");
    // The rotated credentials stay plain, storable data.
    expect(JSON.parse(JSON.stringify(refreshed))).toEqual({
      accessToken: "new-access",
      refreshToken: "new-refresh",
      expiresIn: 900,
    });
  });

  it("forwards the selected proxy to the xAI token exchange", async () => {
    const fetchMock = stubXaiWire({
      access_token: "proxied-access",
      refresh_token: "proxied-refresh",
      expires_in: 900,
    });
    const selectedProxy = {
      connectionProxyEnabled: true,
      connectionProxyUrl: "http://proxy.invalid",
    };

    const { refreshTokenByProvider } = await import("../../src/sse/services/tokenRefresh.js");
    const refreshed = await refreshTokenByProvider(
      "grok-cli",
      { refreshToken: "proxied-refresh-token" },
      selectedProxy
    );

    expect(refreshed).toMatchObject({ accessToken: "proxied-access" });
    expect(fetchMock).toHaveBeenCalledWith(
      XAI_TOKEN_URL,
      expect.objectContaining({ proxyOptions: selectedProxy })
    );
  });

  it("keeps the app-free core refresh fail-closed without the app-owned runtime", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const { refreshTokenByProvider } = await import("../../open-sse/services/tokenRefresh.js");
    await expect(
      refreshTokenByProvider("grok-cli", { refreshToken: "unbound-refresh" }, null)
    ).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("grok-cli executor adds CLI headers and strips rejected params", async () => {
    const { GrokCliExecutor } = await import("../../open-sse/executors/grok-cli.js");
    const executor = new GrokCliExecutor();

    const headers = executor.buildHeaders({ accessToken: "token" }, false);
    expect(headers.Authorization).toBe("Bearer token");
    expect(headers.Accept).toBe("application/json");
    expect(headers["x-grok-client-identifier"]).toBe("grok-pager");

    const body = executor.transformRequest("grok-build", {
      messages: [],
      presencePenalty: 1,
      frequencyPenalty: 1,
      logprobs: true,
      topLogprobs: 5,
    }, true);

    expect(body).toMatchObject({ model: "grok-build", stream: true });
    expect(body.messages).toBeUndefined();
    expect(body.input).toBeDefined();
    expect(body.presencePenalty).toBeUndefined();
    expect(body.frequencyPenalty).toBeUndefined();
    expect(body.logprobs).toBeUndefined();
    expect(body.topLogprobs).toBeUndefined();
  });
});
