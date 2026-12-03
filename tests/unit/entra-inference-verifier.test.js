import { beforeEach, describe, expect, it, vi } from "vitest";
import { exportJWK, generateKeyPair, SignJWT } from "jose";

const mocks = vi.hoisted(() => ({ guard: vi.fn(), proxy: vi.fn() }));
vi.mock("open-sse/utils/outboundUrlGuard.js", () => ({ guardedProbeFetch: mocks.guard }));
vi.mock("open-sse/utils/proxyFetch.js", () => ({ proxyAwareFetch: mocks.proxy }));
const tenant = "11111111-1111-1111-1111-111111111111";
const oid = "22222222-2222-2222-2222-222222222222";
const client = "33333333-3333-3333-3333-333333333333";
const group = "44444444-4444-4444-4444-444444444444";
const raw = { enabled: true, tenantId: tenant, audience: "api://inference", requiredScope: "Inference.Call", allowedClientIds: [client], groupMappings: [{ groupId: group, apiKeyId: "template-id" }] };
const now = 1800000000000;
const pair = await generateKeyPair("RS256", { extractable: true });
const jwk = { ...await exportJWK(pair.publicKey), kid: "key1", alg: "RS256", use: "sig" };
let verify, parse, config;
async function sign(changes = {}, header = {}, key = pair.privateKey) {
  return new SignJWT({ ver: "2.0", tid: tenant, oid, azp: client, groups: [group], scp: "Other Inference.Call", iss: `https://login.microsoftonline.com/${tenant}/v2.0`, aud: raw.audience, iat: now / 1000 - 30, nbf: now / 1000 - 30, exp: now / 1000 + 300, ...changes }).setProtectedHeader({ alg: "RS256", kid: "key1", ...header }).sign(key);
}
beforeEach(async () => {
  vi.useRealTimers();
  vi.resetModules();
  mocks.proxy.mockReset().mockImplementation(async () => new Response(JSON.stringify({ keys: [jwk] })));
  mocks.guard.mockReset().mockImplementation((url, init, guard, fetcher) => fetcher(url, { ...init, redirect: "manual" }));
  ({ verifyEntraAccessToken: verify } = await import("../../src/lib/entra/verifyToken.js"));
  ({ parseEntraConfig: parse } = await import("../../src/lib/entra/config.js"));
  config = parse(raw).config;
});
describe("Entra inference config", () => {
  it("defaults off and refuses invalid enabled settings without DB access", () => {
    expect(parse()).toEqual({ state: "disabled" });
    expect(parse({ enabled: false })).toEqual({ state: "disabled" });
    expect(parse({ enabled: false, tenantId: 1 }).state).toBe("invalid");
    for (const patch of [{ enabled: "true" }, { tenantId: "common" }, { audience: [] }, { requiredScope: "a b" }, { allowedClientIds: [1] }, { groupMappings: [{ groupId: "bad", apiKeyId: "x" }] }, { groupMappings: [] }, { authority: "https://evil.example" }]) expect(parse({ ...raw, ...patch }).state).toBe("invalid");
  });
});
describe("signed delegated access tokens", () => {
  it("verifies identity and uses only configured guarded JWKS with no replay", async () => {
    expect(await verify(await sign(), { config, now })).toEqual({ tid: tenant, oid, clientId: client, groups: [group], expiresAt: now + 300000 });
    expect(mocks.guard.mock.calls[0][0]).toBe(`https://login.microsoftonline.com/${tenant}/discovery/v2.0/keys`);
    expect(mocks.guard.mock.calls[0][2]).toBe("public-only");
    expect(mocks.proxy.mock.calls[0][1]).toMatchObject({ noTransportReplay: true, redirect: "manual" });
  });
  it.each([
    { iss: "https://evil.example" }, { tid: oid }, { aud: "other" }, { aud: [raw.audience] },
    { scp: "Inference.Call.More" }, { scp: undefined }, { exp: now / 1000 - 1 }, { exp: undefined },
    { nbf: now / 1000 + 10 }, { nbf: undefined }, { iat: undefined }, { iat: now / 1000 + 10 },
    { oid: "not-guid" }, { groups: undefined }, { groups: "bad" }, { groups: ["bad"] },
    { _claim_names: { groups: "src" } }, { hasgroups: false }, { azp: oid }, { azp: undefined },
    { idtyp: "app" }, { nonce: "id-token" }, { ver: "1.0" },
  ])("denies malformed or mismatched claims %j", async (claims) => {
    await expect(verify(await sign(claims), { config, now })).rejects.toMatchObject({ name: "EntraTokenError", message: "Entra inference authentication denied" });
  });
  it("denies unknown kid, invalid signature, and untrusted header endpoints", async () => {
    const other = await generateKeyPair("RS256");
    for (const token of [await sign({}, { kid: "unknown" }), await sign({}, {}, other.privateKey), await sign({}, { jku: "https://evil.example" }), await sign({}, { x5u: "https://evil.example" })]) await expect(verify(token, { config, now })).rejects.toThrow();
    expect(mocks.proxy.mock.calls.every(([url]) => url.endsWith(`/${tenant}/discovery/v2.0/keys`))).toBe(true);
  });
  it("denies non-RS256 before fetching", async () => {
    const token = await new SignJWT({}).setProtectedHeader({ alg: "HS256", kid: "key1" }).sign(new Uint8Array(32));
    await expect(verify(token, { config, now })).rejects.toThrow();
    expect(mocks.guard).not.toHaveBeenCalled();
  });
  it("caches keys only and partitions audience, scope, client and tenant", async () => {
    const token = await sign();
    await verify(token, { config, now });
    await verify(token, { config, now });
    expect(mocks.proxy).toHaveBeenCalledTimes(1);
    for (const patch of [{ audience: "other" }, { requiredScope: "other" }, { allowedClientIds: [oid] }, { tenantId: oid }]) await expect(verify(token, { config: { ...config, ...patch }, now })).rejects.toThrow();
    expect(mocks.proxy).toHaveBeenCalledTimes(5);
    await expect(verify(await sign({ scp: "wrong" }), { config, now })).rejects.toThrow();
    expect(mocks.proxy).toHaveBeenCalledTimes(5);
  });
  it("bounds cache partitions and never retries a failed transport", async () => {
    const token = await sign();
    await verify(token, { config, now });
    for (let i = 0; i < 32; i++) await expect(verify(token, { config: { ...config, audience: `audience-${i}` }, now })).rejects.toThrow();
    await verify(token, { config, now });
    expect(mocks.proxy).toHaveBeenCalledTimes(34);
    mocks.proxy.mockRejectedValue(new Error("sensitive upstream payload"));
    await expect(verify(token, { config: { ...config, audience: "new" }, now })).rejects.toMatchObject({ message: "Entra inference authentication denied" });
    expect(mocks.proxy).toHaveBeenCalledTimes(35);
  });
  it("allows optional client allowlist and rejects invalid config before transport", async () => {
    const { allowedClientIds, ...withoutClients } = config;
    expect(allowedClientIds).toEqual([client]);
    await expect(verify(await sign(), { config: withoutClients, now })).resolves.toMatchObject({ clientId: client });
    await expect(verify(await sign(), { config: { ...config, tenantId: "common" }, now })).rejects.toMatchObject({ code: "ENTRA_CONFIG_INVALID" });
    expect(mocks.proxy).toHaveBeenCalledTimes(1);
  });
  it("expires the key cache", async () => {
    vi.useFakeTimers();
    await verify(await sign(), { config, now });
    vi.advanceTimersByTime(300001);
    await verify(await sign(), { config, now });
    expect(mocks.proxy).toHaveBeenCalledTimes(2);
  });
  it.each([302, 500, "oversize", "stream", "keys"])("denies unsafe JWKS response %s", async (kind) => {
    mocks.proxy.mockImplementation(async () => {
      if (typeof kind === "number") return new Response("private payload", { status: kind });
      if (kind === "oversize") return new Response("{}", { headers: { "content-length": "131073" } });
      if (kind === "stream") return new Response("x".repeat(131073));
      return new Response(JSON.stringify({ keys: Array(33).fill(jwk) }));
    });
    await expect(verify(await sign(), { config, now })).rejects.toMatchObject({ message: "Entra inference authentication denied" });
    expect(mocks.proxy).toHaveBeenCalledTimes(1);
  });
  it("bounds fetch and body deadlines even for an inert stalled transport", async () => {
    const token = await sign();
    vi.useFakeTimers();
    mocks.proxy.mockImplementation(() => new Promise(() => {}));
    const result = expect(verify(token, { config, now })).rejects.toThrow();
    await vi.advanceTimersByTimeAsync(5001);
    await result;
    mocks.proxy.mockImplementation(async () => new Response(new ReadableStream({ start() {} })));
    const body = expect(verify(token, { config, now })).rejects.toThrow();
    await vi.advanceTimersByTimeAsync(5001);
    await body;
  });
  it("cancels without poisoning later callers or exposing transport errors", async () => {
    const token = await sign();
    const controller = new AbortController();
    mocks.proxy.mockImplementationOnce(() => new Promise(() => {}));
    const pending = expect(verify(token, { config, signal: controller.signal, now })).rejects.toThrow();
    controller.abort();
    await pending;
    await expect(verify(token, { config, now })).resolves.toMatchObject({ oid });
    const aborted = new AbortController(); aborted.abort();
    await expect(verify(token, { config, signal: aborted.signal, now })).rejects.toThrow();
  });
});
