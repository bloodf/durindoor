import { describe, expect, it } from "vitest";
import REGISTRY from "../../open-sse/providers/registry/index.js";
import { parsePairing } from "../../extensions/provider-cookie-capture/capture.js";
import { PAIRING_HEADER, PROVIDERS as EXTENSION_PROVIDERS } from "../../extensions/provider-cookie-capture/providers.js";
import { WEB_COOKIE_PROVIDERS } from "../../src/shared/constants/providers.js";
import { buildImportedCookieHeader, describeCookieImportContract, getCookieImportContract, validateImportedLocalStorage } from "../../src/lib/providers/cookieImport/contract.js";
import { buildImportCandidates } from "../../src/shared/utils/cookieImportParser.js";
import { UC_APP_ORIGIN, UC_CLERK_FAPI } from "../../open-sse/services/providerParity/native-uc-signin/config.js";
import { UC_PROVIDER_DEFINITION } from "../../open-sse/services/providerParity/native-uc-tts/config.js";
import { resolveUcCredential } from "../../open-sse/services/providerParity/native-uc-tts/credentials.js";

const session = "__Secure-next-auth.session-token";
const profiles = [
  ["chatgpt-web", "https://chatgpt.com", [session], true, [`${session}.`]],
  ["perplexity-web", "https://www.perplexity.ai", [session], true, [`${session}.`]],
  ["grok-web", "https://grok.com", ["sso"], true],
  ["muse-spark-web", "https://www.meta.ai", ["ecto_1_sess"], true],
  ["adapta-web", "https://clerk.agent.adapta.one", ["__client"], false],
  ["yuanbao-web", "https://yuanbao.tencent.com", ["hy_user", "hy_token"], true],
  ["chatgpt-web-codex", "https://chatgpt.com", [session], true, [`${session}.`]],
  ["claude-web", "https://claude.ai", ["sessionKey"], true],
  ["gemini-web", "https://gemini.google.com", ["__Secure-1PSID", "__Secure-1PSIDTS"], true],
  ["doubao-web", "https://www.dola.com", ["sessionid", "s_v_web_id"], true],
  ["chatplayground", "https://web.chatplayground.ai", ["__client", "__session"], true],
  ["lmarena", "https://arena.ai", ["arena-auth-prod-v1"], true, ["arena-auth-prod-v1."]],
  // #2034: no source names MaxAI site cookies, so only the manual dashboard import remains.
  ["maxai", "https://www.maxai.co", ["access_token", "device_id", "user_id"], false],
  ["promptql", "https://prompt.ql.app", ["__Host-next-auth.csrf-token", "next-auth.session-token"], true],
  ["notion-web", "https://app.notion.com", ["token_v2"], true],
  ["notrack-web", "https://notrack.ai", ["uid", "si_usr_id", "si_ses_id"], true],
  ["tencent-aistudio-web", "https://aistudio.tencent.ai", ["sessionid"], true],
  ["blackbox-web", "https://app.blackbox.ai", ["next-auth.session-token"], true],
  ["conol-web", "https://conol.ai", ["__Secure-better-auth.session_token"], true],
  // #2034 (1127): all four allow dashboard import and extension capture on their exact origin.
  // Inner.ai's optional account email is bound to the pairing by the dashboard, never captured;
  // Venice is captured on the Clerk origin itself.
  ["inner-ai-web", "https://app.innerai.com", ["token"], true],
  ["poe-web", "https://www.poe.com", ["p-b"], true],
  ["venice-web", "https://clerk.venice.ai", ["__client"], true],
  ["v0-vercel-web", "https://v0.dev", ["__vercel_session"], true],
];
// Profiles of providers outside the web-cookie category whose credential is a localStorage item.
const localStorageProfiles = [
  ["tinycms-web", "https://site.tinycms.xyz", ["app-config-uuid"]],
  ["deepseek-web", "https://chat.deepseek.com", ["userToken"]],
];
// Web-cookie providers whose only importable credential is a localStorage item (#2034: Z.ai's
// source token extraction config names the `token` item and no cookie).
const webCookieLocalStorageProfiles = [
  ["zai-web", "https://chat.z.ai", ["token"]],
];
// Optional sign-in sessions of anonymous (no-auth) providers: exact origin and exact cookie name.
const optionalSessionProfiles = [
  ["veoaifree-web", "https://veoaifree.com", ["wordpress_logged_in_04e805bfa8c7064a04c2e480966a748b"]],
];
const manual = [
  "copilot-web", "copilot-m365-web", "huggingchat", "kimi-web",
  "suno", "t3-web", "udio", "zenmux-free",
];
// Web-cookie providers that import their credential by a route of their own instead of by the
// generic cookie-import contract. UC proves the pasted Clerk values with a server-side session
// mint and stores `ucClientCookie`, `ucSid` and `ucUid`; the generic contract stores one Cookie
// header, which the UC executor never reads.
const ownCredentialPath = [
  "uc",
];

describe("web cookie import profiles", () => {
  it("accounts for the complete web-cookie registry and extension allowlist", () => {
    expect(REGISTRY.filter((entry) => entry.category === "webCookie").map((entry) => entry.id).sort())
      .toEqual([...profiles.map(([id]) => id), ...webCookieLocalStorageProfiles.map(([id]) => id), ...manual, ...ownCredentialPath].sort());
    expect(Object.keys(EXTENSION_PROVIDERS).sort())
      .toEqual([...profiles.filter(([, , , capture]) => capture).map(([id]) => id), ...localStorageProfiles.map(([id]) => id), ...webCookieLocalStorageProfiles.map(([id]) => id), ...optionalSessionProfiles.map(([id]) => id)].sort());
  });

  it.each(profiles)("filters credentials for %s", (id, origin, cookieNames, extensionCapture, cookiePrefixes = []) => {
    const contract = getCookieImportContract(id);
    const description = { origin, cookieNames, cookiePrefixes };
    expect(describeCookieImportContract(contract)).toEqual(extensionCapture ? description : { ...description, extensionCapture: false });
    expect(WEB_COOKIE_PROVIDERS[id].cookieImport).toMatchObject({ ...description, extensionCapture });
    if (extensionCapture) expect(EXTENSION_PROVIDERS[id]).toMatchObject(description);

    const cookies = cookieNames.map((name) => ({ name, value: "synthetic", secure: true, domain: new URL(origin).hostname }));
    const noise = { name: "cf_clearance", value: "synthetic" };
    const wrongOrigin = id === "adapta-web" ? "https://agent.adapta.one" : `${origin}.example`;
    const approved = { origin, url: `${origin}/request`, cookies: [...cookies, noise] };
    const other = { ...approved, origin: wrongOrigin, url: `${wrongOrigin}/request` };
    expect(buildImportCandidates({ kind: "curl", parsed: other }, contract).ok).toBe(false);
    expect(buildImportCandidates({ kind: "har", parsed: { entries: [other, approved] } }, contract))
      .toMatchObject({ ok: true, candidates: [{ origin, cookies, dropped: [noise.name] }] });

    expect(buildImportedCookieHeader(contract, cookies)).toEqual({
      ok: true, header: cookieNames.map((name) => `${name}=synthetic`).join("; "),
    });
    expect(buildImportedCookieHeader(contract, cookies.slice(1)).ok).toBe(false);
    expect(buildImportedCookieHeader(contract, [...cookies, noise]).ok).toBe(false);
    expect(buildImportedCookieHeader(contract, [{ ...cookies[0], domain: "other.example" }, ...cookies.slice(1)]).ok).toBe(false);
  });

  it.each(webCookieLocalStorageProfiles)("imports only the %s localStorage item, never a cookie", (id, origin, localStorageKeys) => {
    const contract = getCookieImportContract(id);
    const description = { origin, cookieNames: [], cookiePrefixes: [], localStorageKeys };
    expect(describeCookieImportContract(contract)).toEqual(description);
    expect(contract.authType).toBe("cookie");
    expect(WEB_COOKIE_PROVIDERS[id].cookieImport).toMatchObject({ ...description, extensionCapture: true });
    expect(EXTENSION_PROVIDERS[id]).toMatchObject(description);
    const cookies = localStorageKeys.map((name) => ({ name, value: "synthetic", secure: true, domain: new URL(origin).hostname }));
    expect(buildImportedCookieHeader(contract, cookies)).toEqual({ ok: false, error: "Cookie name is not approved for this provider" });
    expect(buildImportedCookieHeader(contract, undefined)).toEqual({ ok: true, header: "" });
    expect(validateImportedLocalStorage(contract, Object.fromEntries(localStorageKeys.map((key) => [key, " synthetic "]))))
      .toEqual({ ok: true, values: Object.fromEntries(localStorageKeys.map((key) => [key, "synthetic"])) });
    expect(validateImportedLocalStorage(contract, { ...Object.fromEntries(localStorageKeys.map((key) => [key, "synthetic"])), extra: "x" }).ok).toBe(false);
    expect(validateImportedLocalStorage(contract, undefined).ok).toBe(false);
  });

  it("requires both Yuanbao names and keeps the Clerk profile out of extension capture", () => {
    const now = Date.UTC(2026, 0, 1);
    const pairing = (provider, contract) => JSON.stringify({
      provider, contract, header: PAIRING_HEADER, token: `ddpair_${"A".repeat(43)}`,
      expiresAt: new Date(now + 60_000).toISOString(), action: "create", name: "Example",
      importUrl: "https://dashboard.example/api/providers/cookie-import",
    });
    const yuanbao = describeCookieImportContract(getCookieImportContract("yuanbao-web"));
    expect(parsePairing(pairing("yuanbao-web", yuanbao), now))
      .toMatchObject({ ok: true, plan: { cookieNames: ["hy_user", "hy_token"] } });
    expect(parsePairing(pairing("yuanbao-web", { ...yuanbao, cookieNames: ["hy_token"] }), now).ok).toBe(false);
    expect(parsePairing(pairing("yuanbao-web", { ...yuanbao, origin: "https://tencent.com" }), now).ok).toBe(false);

    const adapta = describeCookieImportContract(getCookieImportContract("adapta-web"));
    expect(parsePairing(pairing("adapta-web", adapta), now)).toMatchObject({ code: "unsupported_provider" });
  });

  it.each(manual)("keeps %s on its existing credential path", (id) => {
    expect(getCookieImportContract(id)).toBeNull();
    expect(WEB_COOKIE_PROVIDERS[id].cookieImport).toBeUndefined();
    expect(EXTENSION_PROVIDERS[id]).toBeUndefined();
  });

  it("keeps UC on its own opt-in credential path and out of the generic cookie import", () => {
    // Positive: UC is a complete web-cookie entry, and the credential it imports is exact rather
    // than a wildcard: the durable Clerk cookie of the Clerk origin, the session id and the user
    // id. The provider proves the pasted values with a server-side session mint, so its import
    // contract is the resolver below, not a cookie allowlist.
    const [uc] = REGISTRY.filter((entry) => entry.id === "uc");
    expect(uc).toMatchObject({ id: "uc", alias: "ucn", category: "webCookie", authType: "cookie" });
    expect(UC_APP_ORIGIN).toBe("https://uncensored.com");
    expect(UC_CLERK_FAPI).toBe("https://clerk.uncensored.com");
    expect(UC_PROVIDER_DEFINITION.credentialFields.clientCookie).toContain("__client");
    const credential = {
      providerSpecificData: {
        ucClientCookie: "synthetic-client",
        ucSid: "synthetic_session",
        ucUid: "synthetic-user",
        ucCookies: { __client: "synthetic-client" },
      },
    };
    expect(resolveUcCredential(credential)).toEqual({
      clientCookie: "synthetic-client",
      sid: "synthetic_session",
      uid: "synthetic-user",
      cookies: { __client: "synthetic-client" },
    });
    // Negative: the contract names every field it needs, so an incomplete credential is refused.
    for (const missing of ["ucClientCookie", "ucSid", "ucUid"]) {
      const partial = { providerSpecificData: { ...credential.providerSpecificData } };
      delete partial.providerSpecificData[missing];
      expect(resolveUcCredential(partial)).toBeNull();
    }
    // Negative: the generic contract path must not approve UC. It stores one Cookie header, while
    // the UC executor reads only the three fields above, so a generic import could store nothing
    // but a credential the provider can never use.
    expect(getCookieImportContract("uc")).toBeNull();
    expect(WEB_COOKIE_PROVIDERS.uc.cookieImport).toBeUndefined();
    expect(EXTENSION_PROVIDERS.uc).toBeUndefined();
  });

  it.each(["chatgpt-web", "perplexity-web"])("composes contiguous chunks for %s", (id) => {
    const contract = getCookieImportContract(id);
    const part = (suffix) => ({ name: session + suffix, value: "synthetic" });
    expect(buildImportedCookieHeader(contract, [part(".1")]).ok).toBe(false);
    expect(buildImportedCookieHeader(contract, [part(".wildcard")]).ok).toBe(false);
    expect(buildImportedCookieHeader(contract, [part(""), part(".1"), part(".0")]))
      .toEqual({ ok: true, header: `${session}.0=synthetic; ${session}.1=synthetic` });
  });
});
