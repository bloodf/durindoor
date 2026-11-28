import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createProviderConnection: vi.fn(async (row) => ({ id: "created", ...row })),
  updateProviderConnection: vi.fn(async (id, row) => ({ id, ...row })),
  getProviderConnections: vi.fn(async () => [])
}));

vi.mock("@/lib/localDb", () => ({
  createProviderConnection: mocks.createProviderConnection,
  updateProviderConnection: mocks.updateProviderConnection,
  getProviderConnections: mocks.getProviderConnections
}));
vi.mock("@/lib/network/initOutboundProxy", () => ({ ensureOutboundProxyInitialized: async () => {} }));

import { POST } from "../../src/app/api/oauth/[provider]/[action]/route.js";
import { GET as cursorImportGet, POST as cursorImportPost } from "../../src/app/api/oauth/cursor/import/route.js";
import { generateAuthData, getProvider } from "../../src/lib/oauth/providers.js";
import { XAI_CONFIG } from "../../src/lib/oauth/constants/xai.js";
import { GROK_BROWSER_REDIRECT_URI } from "../../src/lib/oauth/redirectUri.js";
import { kimiCliDeviceRoot, readKimiCliDeviceId } from "../../src/lib/oauth/services/kimiCliDevice.js";
import { resetXaiWebDiscoveryCache } from "../../src/lib/oauth/providerParity/xai-grok-cli/discovery.js";
import { refreshKimiToken } from "../../open-sse/services/tokenRefresh/providers.js";
import { __clearRefreshDedupCacheForTesting } from "../../open-sse/services/tokenRefresh/dedup.js";
import { __setOriginalFetchForTesting } from "../../open-sse/utils/proxyFetch.js";
import { clearOAuthFlowsForTests } from "../../src/lib/oauth/flowStore.js";

const DERIVED_KIMI_DEVICE = "b626e452-94bb-a899-2d02-6bf79b903219";

function jwt(claims) {
  const part = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${part({ alg: "none" })}.${part(claims)}.${"s".repeat(43)}`;
}

function post(provider, action, body) {
  return POST(
    new Request("http://127.0.0.1/oauth", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body)
    }),
    { params: Promise.resolve({ provider, action }) }
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  __clearRefreshDedupCacheForTesting();
  clearOAuthFlowsForTests();
  resetXaiWebDiscoveryCache();
});

describe("batch 3 public sign-in wiring", () => {
  it("keeps the first Kimi device id when the refresh token rotates", async () => {
    const seen = [];
    const clientIds = [];
    const restoreFetch = __setOriginalFetchForTesting(async (_url, options) => {
      seen.push(new Headers(options.headers).get("x-msh-device-id"));
      clientIds.push(new URLSearchParams(options.body).get("client_id"));
      const next = seen.length === 1 ? "rotated-refresh" : "rotated-again";
      return Response.json({ access_token: `access-${seen.length}`, refresh_token: next, expires_in: 900 });
    });
    const first = await refreshKimiToken("kimi-coding", { refreshToken: "sk-kimi-refresh-1" }, null);
    expect(first).toEqual({
      accessToken: "access-1", refreshToken: "rotated-refresh", expiresIn: 900,
      providerSpecificData: { deviceId: DERIVED_KIMI_DEVICE }
    });
    expect(first.providerSpecificData.deviceId.length).toBeGreaterThan(0);
    const second = await refreshKimiToken("kimi-coding", {
      refreshToken: "rotated-refresh",
      providerSpecificData: { deviceId: first.providerSpecificData.deviceId }
    }, null);
    expect(second).toEqual({ accessToken: "access-2", refreshToken: "rotated-again", expiresIn: 900 });
    expect(second.providerSpecificData).toBeUndefined();
    expect(seen).toEqual([DERIVED_KIMI_DEVICE, DERIVED_KIMI_DEVICE]);
    expect(clientIds[0]).toBeTruthy();
    expect(clientIds).toEqual([clientIds[0], clientIds[0]]);
    expect(await refreshKimiToken("kimi", { refreshToken: "sk-kimi-refresh-1" }, null)).toBeNull();
    expect(await refreshKimiToken("kimi-web", { refreshToken: "sk-kimi-refresh-1" }, null)).toBeNull();
    restoreFetch();
  });

  it("imports a Kimi CLI device id from an explicit fixture and not from the home directory", async () => {
    expect(readKimiCliDeviceId()).toBeNull();
    expect(readKimiCliDeviceId("")).toBeNull();
    expect(kimiCliDeviceRoot({})).toBeNull();
    const root = mkdtempSync(join(tmpdir(), "kimi-device-"));
    try {
      writeFileSync(join(root, "device_id"), "cli-proxy-api-device\n");
      const deviceId = readKimiCliDeviceId(root);
      expect(deviceId).toBe("cli-proxy-api-device");
      vi.stubGlobal("fetch", vi.fn(async (_url, options) => {
        expect(new Headers(options.headers).get("x-msh-device-id")).toBe(deviceId);
        return Response.json({
          device_code: "private-device",
          user_code: "PIN-9",
          verification_uri: "https://www.kimi.com/code/authorize_device",
          verification_uri_complete: "https://www.kimi.com/code/authorize_device?user_code=PIN-9",
          expires_in: 60,
          interval: 5
        });
      }));
      const response = await post("kimi-coding", "device-code", { proxyMode: "direct", deviceId });
      expect(response.status).toBe(200);
      const body = await response.json();
      expect(JSON.stringify(body)).not.toContain("private-device");
      expect(body.user_code).toBe("PIN-9");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("retries xAI discovery after a failed lookup and drops exchange bodies", async () => {
    const provider = getProvider("xai");
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response("synthetic-secret", { status: 503 }))
      .mockResolvedValueOnce(Response.json({
        authorization_endpoint: XAI_CONFIG.authorizeUrl,
        token_endpoint: XAI_CONFIG.tokenUrl
      }))
      .mockResolvedValueOnce(Response.json({ error: "invalid_grant", error_description: "synthetic-secret" }, { status: 400 }));
    vi.stubGlobal("fetch", fetchMock);
    const first = await provider.prepareConfig(provider.config, {}, null);
    const second = await provider.prepareConfig(provider.config, {}, null);
    expect(first.tokenUrl).toBe(XAI_CONFIG.tokenUrl);
    expect(second.tokenUrl).toBe(XAI_CONFIG.tokenUrl);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const error = await provider.exchangeToken(second, "code", XAI_CONFIG.redirectUri, "verifier", "state", {}, null).catch((caught) => caught);
    expect(error.message).toBe("xAI token exchange failed (HTTP 400): invalid_grant");
    expect(error.message).not.toContain("synthetic-secret");
  });

  it("keeps Grok device sign-in free of upstream text and builds a browser URL only for that mode", async () => {
    const provider = getProvider("grok-cli");
    expect(provider.flowType).toBe("device_code");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("synthetic-secret-body", { status: 502 })));
    await expect(provider.requestDeviceCode(provider.config, null, {}, null)).rejects.toThrow(/HTTP 502/);
    await expect(provider.requestDeviceCode(provider.config, null, {}, null)).rejects.not.toThrow(/synthetic-secret-body/);
    vi.stubGlobal("fetch", vi.fn(async () => new Response("synthetic-secret-body", { status: 400 })));
    const polled = await provider.pollToken(provider.config, "device-a", null, null, null);
    expect(polled.data.error).toBe("invalid_response");
    expect(JSON.stringify(polled)).not.toContain("synthetic-secret-body");
    expect((await generateAuthData("grok-cli", null, {})).authUrl).toBeNull();
    const browser = await generateAuthData("grok-cli", GROK_BROWSER_REDIRECT_URI, { signInMode: "browser" });
    expect(browser.authUrl).toContain("56122");
    expect(browser.flowType).toBe("device_code");
  });

  it("imports one selected Grok account and refuses the others' secrets", async () => {
    const token = (email) => jwt({ email, exp: Math.floor(Date.now() / 1000) + 3600 });
    const authJson = JSON.stringify({
      first: { key: token("a@example.invalid"), refresh_token: "refresh-a" },
      second: { key: token("b@example.invalid"), refresh_token: "refresh-b" }
    });
    const preview = await post("grok-cli", "import-token", { authJson, preview: true, proxyMode: "direct" });
    expect(preview.status).toBe(200);
    const listed = await preview.json();
    expect(listed.accounts).toEqual(["first", "second"]);
    expect(JSON.stringify(listed)).not.toContain("refresh-a");
    const imported = await post("grok-cli", "import-token", { authJson, selectedKey: "second", proxyMode: "direct" });
    expect(imported.status).toBe(200);
    const saved = mocks.createProviderConnection.mock.calls.at(-1)[0];
    expect(saved.refreshToken).toBe("refresh-b");
    expect(saved.providerSpecificData.sourceAccount).toBe("second");
    expect(JSON.stringify(saved)).not.toContain("refresh-a");
    expect(JSON.stringify(await imported.json())).not.toContain("refresh-");
    const missing = await post("grok-cli", "import-token", { authJson, proxyMode: "direct" });
    expect(missing.status).toBe(400);
    expect((await missing.json()).error).toMatch(/Select a Grok account/);
  });

  it("rejects MiniMax Code browser and import actions", async () => {
    for (const action of ["authorize", "exchange", "import-token"]) {
      const response = await post("minimax-code", action, { code: "x", state: "y", flowId: "z", proxyMode: "direct" });
      expect(response.status).toBe(400);
      expect((await response.json()).error).toContain("device sign-in only");
    }
  });

  it("creates a Cursor access-token import and replaces only when a refresh token is explicit", async () => {
    const now = Math.floor(Date.now() / 1000) + 3600;
    const access = jwt({ sub: "auth0|user_a", exp: now });
    const machineId = "c".repeat(32);
    const request = (body) => cursorImportPost(new Request("http://127.0.0.1/import", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body)
    }));
    const created = await request({ accessToken: access, machineId, cachedEmail: "a@example.invalid" });
    expect(created.status).toBe(200);
    expect(mocks.updateProviderConnection).not.toHaveBeenCalled();
    expect(mocks.createProviderConnection.mock.calls[0][0].refreshToken).toBeNull();
    mocks.getProviderConnections.mockResolvedValue([{
      id: "existing",
      provider: "cursor",
      authType: "oauth",
      providerSpecificData: { accountId: "auth0|user_a", proxyPoolId: "pool-1" }
    }]);
    const replaced = await request({
      accessToken: access,
      machineId,
      cachedEmail: "a@example.invalid",
      refreshToken: "cursor-refresh-token"
    });
    expect(replaced.status).toBe(200);
    expect(mocks.updateProviderConnection).toHaveBeenCalledWith("existing", expect.objectContaining({
      refreshToken: "cursor-refresh-token",
      providerSpecificData: expect.objectContaining({ proxyPoolId: "pool-1", accountId: "auth0|user_a" })
    }), { replacesCredential: true });
    const instructions = await (await cursorImportGet()).json();
    expect(instructions.requiredFields.map((field) => field.name)).toContain("refreshToken");
    expect(instructions.notice).toContain("may sign the source Cursor IDE out");
  });

  it("reaches Kimi, Grok CLI and MiniMax Code from the CLI device menu and leaves xAI off it", () => {
    const menu = readFileSync(new URL("../../cli/src/cli/menus/providers.js", import.meta.url), "utf8");
    const flow = readFileSync(new URL("../../cli/src/cli/utils/oauthFlow.js", import.meta.url), "utf8");
    expect(menu).toContain('const DEVICE_CODE_PROVIDERS = ["github", "qwen", "kiro"];');
    const added = menu.match(/const REGISTER_AUTH_03_DEVICE_PROVIDERS = \[([^\]]+)\]/)[1];
    for (const id of ["kimi-coding", "kimi-ai", "grok-cli", "minimax-code"]) {
      expect(added).toContain(`"${id}"`);
      expect(menu).toContain(`"${id}": { id: "${id}"`);
    }
    expect(added).not.toContain("\"xai\"");
    expect(added).not.toContain("\"cursor\"");
    expect(menu).toContain("ALL_DEVICE_CODE_PROVIDERS.includes(providerId)");
    expect(menu).toContain('kimi: { id: "kimi"');
    expect(flow).toContain('provider === "grok-cli"');
    expect(flow).toContain("GROK_MIN_POLL_INTERVAL_MS");
    expect(flow).toContain("authorization_pending");
    expect(flow).not.toContain("providerParity/xai-grok-cli");
  });
});
