/**
 * Regression tests for #2808 — the OIDC discovery document must be bound to
 * the configured issuer.
 *
 * Before the fix, `fetchOidcDiscovery` returned the provider document
 * unchanged and the callback trusted `discovery.issuer`, so a discovery
 * document naming a different issuer made this gateway accept a session
 * signed by that other issuer. The refusal has to happen before any token
 * exchange, before any JWKS fetch, and before a session cookie is issued.
 *
 * Everything in this file is synthetic: no live IdP, no network, no real
 * keys, no real credentials.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const CONFIGURED_ISSUER = "https://idp.example.test";
const DECLARED_ISSUER = "https://other-idp.example.test";
const CLIENT_ID = "synthetic-client";
const CLIENT_SECRET = "synthetic-secret";

const mocks = vi.hoisted(() => ({
  getSettings: vi.fn(),
  setDashboardAuthCookie: vi.fn(async () => {}),
  jwtVerify: vi.fn(),
  createLocalJWKSet: vi.fn(() => ({})),
  cookieDelete: vi.fn(),
}));

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    get: (name) => ({
      value: name === "oidc_state"
        ? "state-token"
        : name === "oidc_nonce"
          ? "nonce-token"
          : "verifier-token",
    }),
    set: vi.fn(),
    delete: mocks.cookieDelete,
  })),
}));
vi.mock("next/server", () => ({
  NextResponse: { redirect: (url) => ({ kind: "redirect", url: String(url) }) },
}));
vi.mock("@/lib/localDb", () => ({ getSettings: mocks.getSettings }));
vi.mock("@/lib/auth/dashboardSession", () => ({
  setDashboardAuthCookie: mocks.setDashboardAuthCookie,
}));
vi.mock("jose", () => ({
  createLocalJWKSet: mocks.createLocalJWKSet,
  jwtVerify: mocks.jwtVerify,
}));

const { bindOidcDiscoveryIssuer, fetchOidcDiscovery, isSameOidcIssuer, verifyOidcIdToken } =
  await import("../../src/lib/auth/oidc.js");
const { GET } = await import("../../src/app/api/auth/oidc/callback/route.js");

/** Synthetic HTTP response for the mocked outbound fetch. */
function jsonResponse(body, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

/** Synthetic discovery document; `issuer` is what the provider declares. */
function discoveryFor(issuer) {
  const document = {
    authorization_endpoint: `${CONFIGURED_ISSUER}/authorize`,
    token_endpoint: `${CONFIGURED_ISSUER}/token`,
    jwks_uri: `${CONFIGURED_ISSUER}/jwks`,
  };
  if (issuer !== undefined) document.issuer = issuer;
  return document;
}

let discoveryDocument;
let fetchMock;

beforeEach(() => {
  discoveryDocument = discoveryFor(CONFIGURED_ISSUER);
  fetchMock = vi.fn(async (url) => {
    const href = String(url);
    if (href.endsWith("/.well-known/openid-configuration")) return jsonResponse(discoveryDocument);
    if (href.endsWith("/token")) return jsonResponse({ id_token: "synthetic.id.token" });
    if (href.endsWith("/jwks")) return jsonResponse({ keys: [] });
    throw new Error(`unexpected outbound request: ${href}`);
  });
  vi.stubGlobal("fetch", fetchMock);

  vi.stubEnv("BASE_URL", "");
  vi.stubEnv("NEXT_PUBLIC_BASE_URL", "");

  mocks.getSettings.mockResolvedValue({
    authMode: "oidc",
    oidcIssuerUrl: CONFIGURED_ISSUER,
    oidcClientId: CLIENT_ID,
    oidcClientSecret: CLIENT_SECRET,
    oidcAllowedSubjects: ["operator-1"],
  });
  mocks.setDashboardAuthCookie.mockClear();
  mocks.cookieDelete.mockClear();
  mocks.jwtVerify.mockReset().mockResolvedValue({
    payload: { sub: "operator-1", email: "operator@example.test", email_verified: true },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function callbackRequest() {
  return new Request(`http://gateway.test/api/auth/oidc/callback?code=synthetic-code&state=state-token`);
}

describe("#2808 discovery issuer is bound to the configured issuer", () => {
  it("refuses a discovery document that declares a different issuer", async () => {
    discoveryDocument = discoveryFor(DECLARED_ISSUER);

    await expect(fetchOidcDiscovery(CONFIGURED_ISSUER)).rejects.toThrow(
      /OIDC discovery issuer does not match the configured issuer/,
    );
  });

  it("refuses a different issuer that only differs by the host path", async () => {
    discoveryDocument = discoveryFor(`${CONFIGURED_ISSUER}/tenant-b`);

    await expect(fetchOidcDiscovery(CONFIGURED_ISSUER)).rejects.toThrow(
      /OIDC discovery issuer does not match the configured issuer/,
    );
  });

  it("does not leak the declared issuer or the credentials in the refusal", async () => {
    discoveryDocument = discoveryFor(DECLARED_ISSUER);

    const error = await fetchOidcDiscovery(CONFIGURED_ISSUER).catch((caught) => caught);

    expect(error.code).toBe("OIDC_ISSUER_MISMATCH");
    expect(error.message).not.toContain(DECLARED_ISSUER);
    expect(error.message).not.toContain(CONFIGURED_ISSUER);
    expect(error.message).not.toContain(CLIENT_SECRET);
    expect(error.message).not.toContain(CLIENT_ID);
  });

  it("accepts a matching issuer", async () => {
    discoveryDocument = discoveryFor(CONFIGURED_ISSUER);

    const discovery = await fetchOidcDiscovery(CONFIGURED_ISSUER);

    expect(discovery.issuer).toBe(CONFIGURED_ISSUER);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("accepts an issuer that differs from the configured one only by a trailing slash", async () => {
    discoveryDocument = discoveryFor(`${CONFIGURED_ISSUER}/`);

    const discovery = await fetchOidcDiscovery(CONFIGURED_ISSUER);

    expect(discovery.issuer).toBe(`${CONFIGURED_ISSUER}/`);
  });

  it("keeps the established fallback when the document declares no issuer", async () => {
    discoveryDocument = discoveryFor(undefined);

    const discovery = await fetchOidcDiscovery(CONFIGURED_ISSUER);

    expect(discovery.issuer).toBeUndefined();
    expect(discovery.token_endpoint).toBe(`${CONFIGURED_ISSUER}/token`);
  });
});

describe("#2808 canonical issuer comparison", () => {
  it("ignores a trailing slash on either side", () => {
    expect(isSameOidcIssuer("https://idp.example.test", "https://idp.example.test/")).toBe(true);
    expect(isSameOidcIssuer("https://idp.example.test/", "https://idp.example.test")).toBe(true);
    expect(isSameOidcIssuer("https://idp.example.test", "https://other.example.test")).toBe(false);
  });

  it("binds a matching document to the configured issuer", () => {
    expect(bindOidcDiscoveryIssuer({ issuer: CONFIGURED_ISSUER }, CONFIGURED_ISSUER)).toBe(CONFIGURED_ISSUER);
    expect(bindOidcDiscoveryIssuer({ issuer: `${CONFIGURED_ISSUER}/` }, CONFIGURED_ISSUER)).toBe(`${CONFIGURED_ISSUER}/`);
  });

  it("refuses a document that names another issuer", () => {
    expect(() => bindOidcDiscoveryIssuer({ issuer: DECLARED_ISSUER }, CONFIGURED_ISSUER)).toThrow(
      /OIDC discovery issuer does not match the configured issuer/,
    );
  });

  it("falls back to the configured issuer when the document declares none", () => {
    expect(bindOidcDiscoveryIssuer({}, CONFIGURED_ISSUER)).toBe(CONFIGURED_ISSUER);
    expect(bindOidcDiscoveryIssuer({ issuer: "   " }, CONFIGURED_ISSUER)).toBe(CONFIGURED_ISSUER);
  });

  it("refuses a malformed issuer that is not a string", () => {
    expect(() => bindOidcDiscoveryIssuer({ issuer: 42 }, CONFIGURED_ISSUER)).toThrow(
      /OIDC discovery issuer does not match the configured issuer/,
    );
    expect(() => bindOidcDiscoveryIssuer({ issuer: { href: DECLARED_ISSUER } }, CONFIGURED_ISSUER)).toThrow(
      /OIDC discovery issuer does not match the configured issuer/,
    );
  });
});

describe("#2808 token verification is bound to the configured issuer", () => {
  it("refuses a token issuer that is not the configured issuer before the JWKS fetch", async () => {
    await expect(
      verifyOidcIdToken({
        idToken: "synthetic.id.token",
        issuer: DECLARED_ISSUER,
        configuredIssuer: CONFIGURED_ISSUER,
        audience: CLIENT_ID,
        jwksUri: `${CONFIGURED_ISSUER}/jwks`,
        nonce: "nonce-token",
      }),
    ).rejects.toThrow(/OIDC discovery issuer does not match the configured issuer/);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(mocks.jwtVerify).not.toHaveBeenCalled();
  });
});

describe("#2808 OIDC callback refuses a foreign discovery issuer", () => {
  it("redirects to the login page without exchanging a code or opening a session", async () => {
    discoveryDocument = discoveryFor(DECLARED_ISSUER);

    const response = await GET(callbackRequest());
    const url = new URL(response.url);

    expect(url.pathname).toBe("/login");
    expect(url.origin).toBe("http://gateway.test");
    expect(mocks.setDashboardAuthCookie).not.toHaveBeenCalled();
    // Only the discovery document was fetched: no token exchange, no JWKS.
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(`${CONFIGURED_ISSUER}/.well-known/openid-configuration`);
    expect(mocks.jwtVerify).not.toHaveBeenCalled();
  });

  it("keeps the failure sanitized in the redirect", async () => {
    discoveryDocument = discoveryFor(DECLARED_ISSUER);

    const response = await GET(callbackRequest());
    const error = new URL(response.url).searchParams.get("error");

    expect(error).toMatch(/issuer/i);
    expect(error).not.toContain(DECLARED_ISSUER);
    expect(error).not.toContain(CONFIGURED_ISSUER);
    expect(error).not.toContain(CLIENT_SECRET);
    expect(error).not.toContain(CLIENT_ID);
  });

  it("clears the OIDC cookies on the refusal", async () => {
    discoveryDocument = discoveryFor(DECLARED_ISSUER);

    await GET(callbackRequest());

    expect(mocks.cookieDelete).toHaveBeenCalledWith("oidc_state");
    expect(mocks.cookieDelete).toHaveBeenCalledWith("oidc_nonce");
    expect(mocks.cookieDelete).toHaveBeenCalledWith("oidc_code_verifier");
  });

  it("still completes the login for a matching issuer", async () => {
    const response = await GET(callbackRequest());
    const url = new URL(response.url);

    expect(url.pathname).toBe("/dashboard");
    expect(mocks.setDashboardAuthCookie).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.objectContaining({ oidc: true, oidcSub: "operator-1" }),
    );
  });

  it("still completes the login when the issuer differs only by a trailing slash", async () => {
    discoveryDocument = discoveryFor(`${CONFIGURED_ISSUER}/`);

    const response = await GET(callbackRequest());

    expect(new URL(response.url).pathname).toBe("/dashboard");
    expect(mocks.setDashboardAuthCookie).toHaveBeenCalled();
  });
});
