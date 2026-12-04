/**
 * durindoor#2313: the proactive/background refresh stack must not overwrite a
 * newer stored refresh token, and must not persist malformed refresh fields.
 *
 * Both refresh callers now share one preparation/persistence service in
 * src/shared/services/credentialRefreshPersistence.js. These cases pin the two
 * profiles that sharing must keep apart: this module's direct writer filters a
 * malformed field and still persists the valid fields beside it, while the
 * request path in provider-credentials.test.js rejects the whole result.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mergeRefreshedCredentials } from "../../open-sse/services/oauthCredentialManager.js";
import { providerRefreshContext } from "../../src/shared/utils/providerCredentialContext.js";

const mocks = vi.hoisted(() => ({ refreshProviderCredentials: vi.fn() }));

vi.mock("../../open-sse/services/oauthCredentialManager.js", async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, refreshProviderCredentials: mocks.refreshProviderCredentials };
});

const originalDataDir = process.env.DATA_DIR;
let dataDir;
let repo;
let wrapper;
let shared;

beforeAll(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "refresh-persist-2313-"));
  process.env.DATA_DIR = dataDir;
  vi.resetModules();
  repo = await import("../../src/lib/db/repos/connectionsRepo.js");
  wrapper = await import("../../src/sse/services/tokenRefresh.js");
  shared = await import("../../src/shared/services/credentialRefreshPersistence.js");
});

afterAll(() => {
  if (originalDataDir === undefined) delete process.env.DATA_DIR;
  else process.env.DATA_DIR = originalDataDir;
  fs.rmSync(dataDir, { recursive: true, force: true });
});

let sequence = 0;
async function createConnection() {
  sequence += 1;
  return repo.createProviderConnection({
    provider: "claude",
    authType: "oauth",
    email: `user${sequence}@example.com`,
    accessToken: "A0",
    refreshToken: "R0",
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
  });
}

/** A synthetic, unsigned Codex-shaped token; identity claims are hints only. */
function codexToken(authClaims) {
  const payload = Buffer.from(JSON.stringify({ "https://api.openai.com/auth": authClaims }), "utf8").toString("base64url");
  return `header.${payload}.signature`;
}

describe("proactive refresh persistence guard", () => {
  it("keeps a rotation that landed while this refresh was in flight", async () => {
    const connection = await createConnection();
    mocks.refreshProviderCredentials.mockImplementationOnce(async () => {
      await repo.updateProviderConnection(connection.id, { accessToken: "A-winner", refreshToken: "R-winner" });
      return { accessToken: "A-late", refreshToken: "R-late", expiresIn: 3600 };
    });

    const result = await wrapper.checkAndRefreshToken("claude", { ...connection }, null, { force: true });

    const stored = await repo.getProviderConnectionById(connection.id);
    expect(stored).toMatchObject({ accessToken: "A-winner", refreshToken: "R-winner" });
    // A rejected rotation returns the stored winner (2026-11-27 cross-family review on #2708).
    expect(result.accessToken).toBe("A-winner");
  });

  it("persists a rotation when the stored refresh token is the one presented", async () => {
    const connection = await createConnection();
    mocks.refreshProviderCredentials.mockResolvedValueOnce({ accessToken: "A1", refreshToken: "R1", expiresIn: 3600 });

    await wrapper.checkAndRefreshToken("claude", { ...connection }, null, { force: true });

    expect(await repo.getProviderConnectionById(connection.id)).toMatchObject({ accessToken: "A1", refreshToken: "R1" });
  });

  it("persists when the exchange already stored the replacement refresh token", async () => {
    const connection = await createConnection();
    mocks.refreshProviderCredentials.mockImplementationOnce(async () => {
      await repo.updateProviderConnection(connection.id, { refreshToken: "R1" });
      return { accessToken: "A1", refreshToken: "R1", expiresIn: 3600 };
    });

    await wrapper.checkAndRefreshToken("claude", { ...connection }, null, { force: true });

    expect(await repo.getProviderConnectionById(connection.id)).toMatchObject({ accessToken: "A1", refreshToken: "R1" });
  });
});

describe("refresh persist field validation", () => {
  it.each([
    ["an unparsable expiresAt", { expiresAt: "soon" }],
    ["a non-numeric expiresIn", { expiresIn: "soon" }],
    ["a negative expiresIn", { expiresIn: -5 }],
  ])("saves the rotated token and keeps the stored expiry for %s", async (_label, expiry) => {
    const connection = await createConnection();

    const applied = await wrapper.updateProviderCredentials(connection.id, { refreshToken: "R1", ...expiry });

    expect(applied).toBe(true);
    const stored = await repo.getProviderConnectionById(connection.id);
    expect(stored.refreshToken).toBe("R1");
    expect(stored.expiresAt).toBe(connection.expiresAt);
  });

  it("falls back to a valid expiresAt when expiresIn is unusable", async () => {
    const connection = await createConnection();
    const expiresAt = Date.now() + 7200_000;

    await wrapper.updateProviderCredentials(connection.id, { accessToken: "A1", expiresIn: "soon", expiresAt: String(expiresAt) });

    expect((await repo.getProviderConnectionById(connection.id)).expiresAt).toBe(new Date(expiresAt).toISOString());
  });

  it("drops malformed secrets and refresh times but keeps valid fields", async () => {
    const connection = await createConnection();

    await wrapper.updateProviderCredentials(connection.id, {
      accessToken: { token: "A1" },
      refreshToken: "R1\r\nX-Injected: 1",
      idToken: "I1",
      lastRefreshAt: "yesterday-ish",
    });

    const stored = await repo.getProviderConnectionById(connection.id);
    expect(stored).toMatchObject({ accessToken: "A0", refreshToken: "R0", idToken: "I1" });
    expect(stored.lastRefreshAt ?? null).toBeNull();
  });

  it("rejects a rotation when a provider reports an unusable lifetime", () => {
    const now = Date.parse("2026-01-01T00:00:00Z");

    const merged = mergeRefreshedCredentials("test", {}, { accessToken: "A1", refreshToken: "R1", expiresIn: "soon" }, now);

    // An invalid lifetime is rejected outright (2026-11-27 cross-family review on #2708).
    expect(merged).toBeNull();
  });

  it("keeps a rotated secret when the provider also returned an unusable expiry", async () => {
    const connection = await createConnection();

    // Intentional contrast with the request path, which rejects the whole
    // result for one malformed field. A rotated one-time refresh token must
    // survive an unusable expiry beside it.
    const applied = await wrapper.updateProviderCredentials(connection.id, {
      accessToken: "A1",
      refreshToken: "R1",
      expiresIn: "soon",
    });

    expect(applied).toBe(true);
    const stored = await repo.getProviderConnectionById(connection.id);
    expect(stored).toMatchObject({ accessToken: "A1", refreshToken: "R1" });
    expect(stored.expiresAt).toBe(connection.expiresAt);
  });
});

/**
 * The shared service both refresh callers commit through. These cases exercise
 * its guard composition and write plumbing directly, so each caller's profile
 * stays pinned at the seam rather than only through end-to-end behaviour.
 */
describe("shared credential-refresh service", () => {
  it("composes the request-path guard from the CAS fingerprint alone", () => {
    const context = { provider: "claude", accessToken: "A0" };
    const updates = { accessToken: "A1", refreshToken: "R1" };

    expect(shared.buildRefreshCommitGuard(updates, { expectedRefreshContext: context }))
      .toEqual({ expectedRefreshContext: context });
  });

  it("composes the direct-writer guard from presented tokens and ANDs a snapshot", () => {
    const guard = shared.buildRefreshCommitGuard({ accessToken: "A1", refreshToken: "R1" }, {
      presentedRefreshToken: "R0",
      presentedAccessToken: "A0",
      presentedLastRefreshAt: "2026-01-01T00:00:00.000Z",
      shouldCommitConnection: (stored) => stored.email === "user@example.com",
    });

    const stored = (overrides) => ({
      refreshToken: "R0",
      accessToken: "A0",
      lastRefreshAt: "2026-01-01T00:00:00.000Z",
      email: "user@example.com",
      ...overrides,
    });

    // A rotated refresh token is accepted from the presented token or its
    // replacement, with lastRefreshAt still pinned.
    expect(guard.shouldCommitConnection(stored())).toBe(true);
    expect(guard.shouldCommitConnection(stored({ refreshToken: "R1" }))).toBe(true);
    // The exchange snapshot is ANDed with the OAuth guard, never swapped for it.
    expect(guard.shouldCommitConnection(stored({ email: "other@example.com" }))).toBe(false);
    expect(guard.shouldCommitConnection(stored({ refreshToken: "R-other" }))).toBe(false);
    expect(guard.shouldCommitConnection(stored({ lastRefreshAt: null }))).toBe(false);
  });

  it("refuses an unrotated refresh when the stored access token already moved", () => {
    const guard = shared.buildRefreshCommitGuard({ accessToken: "A1" }, {
      presentedRefreshToken: "R0",
      presentedAccessToken: "A0",
    });

    expect(guard.shouldCommitConnection({ refreshToken: "R0", accessToken: "A0" })).toBe(true);
    expect(guard.shouldCommitConnection({ refreshToken: "R0", accessToken: "A-newer" })).toBe(false);
    expect(guard.shouldCommitConnection({ refreshToken: "R-other", accessToken: "A0" })).toBe(false);
  });

  it("marks a patch carrying Codex identity claims as a rotation", () => {
    expect(shared.buildRefreshCommitGuard({ accessToken: codexToken({ chatgpt_user_id: "user-stored" }) }, {
      refreshRotation: true,
    })).toEqual({ refreshRotation: true });
  });

  it("asks for a commit result on a guarded write", async () => {
    const context = { provider: "claude", accessToken: "A0" };
    const impl = vi.fn().mockResolvedValue({ applied: false, connection: { id: "conn-1" } });

    const { guarded, result } = await shared.commitCredentialRefresh("conn-1", { accessToken: "A1" }, {
      expectedRefreshContext: context,
    }, { updateProviderConnectionImpl: impl });

    expect(guarded).toBe(true);
    expect(result).toEqual({ applied: false, connection: { id: "conn-1" } });
    expect(impl).toHaveBeenCalledWith("conn-1", { accessToken: "A1" }, {
      expectedRefreshContext: context,
      returnCommitResult: true,
    });
  });

  it("writes unguarded when no guard input is supplied", async () => {
    const impl = vi.fn().mockResolvedValue({ id: "conn-1" });

    const { guarded, result } = await shared.commitCredentialRefresh("conn-1", { accessToken: "A1" }, {}, {
      updateProviderConnectionImpl: impl,
    });

    expect(guarded).toBe(false);
    expect(result).toEqual({ id: "conn-1" });
    // An unguarded write keeps the plain row contract: no third argument.
    expect(impl).toHaveBeenCalledWith("conn-1", { accessToken: "A1" });
  });

  it("shares one secret and lifetime policy across both callers", () => {
    expect(shared.isStorableRefreshSecret("A1")).toBe(true);
    expect(shared.isStorableRefreshSecret("")).toBe(false);
    expect(shared.isStorableRefreshSecret("R1\r\nX-Injected: 1")).toBe(false);
    expect(shared.isStorableRefreshSecret({ token: "A1" })).toBe(false);
    expect(shared.isOptionalRefreshSecret(null)).toBe(true);
    expect(shared.isOptionalRefreshSecret(["A1"])).toBe(false);

    expect(shared.positiveRefreshLifetimeSeconds(3600)).toBe(3600);
    expect(shared.positiveRefreshLifetimeSeconds("3600")).toBe(3600);
    expect(shared.positiveRefreshLifetimeSeconds("soon")).toBeNull();
    expect(shared.positiveRefreshLifetimeSeconds(-5)).toBeNull();
    expect(shared.positiveRefreshLifetimeSeconds(1.5)).toBeNull();
  });
});

/** Guard inputs the direct writer composes on top of the presented-token check. */
describe("special guarded commit options", () => {
  it("refuses a write whose exchange snapshot no longer matches the stored row", async () => {
    const connection = await createConnection();

    const applied = await wrapper.updateProviderCredentials(connection.id, { accessToken: "A1", refreshToken: "R1" }, {
      presentedRefreshToken: "R0",
      presentedAccessToken: "A0",
      presentedLastRefreshAt: connection.lastRefreshAt ?? null,
      // The OAuth guard passes here; the snapshot is the only reason to refuse.
      shouldCommitConnection: () => false,
    });

    expect(applied).toBe(false);
    expect(await repo.getProviderConnectionById(connection.id)).toMatchObject({ accessToken: "A0", refreshToken: "R0" });
  });

  it("applies a write whose exchange snapshot still matches the stored row", async () => {
    const connection = await createConnection();

    const applied = await wrapper.updateProviderCredentials(connection.id, { accessToken: "A1", refreshToken: "R1" }, {
      presentedRefreshToken: "R0",
      presentedAccessToken: "A0",
      presentedLastRefreshAt: connection.lastRefreshAt ?? null,
      shouldCommitConnection: (stored) => stored.accessToken === "A0",
    });

    expect(applied).toBe(true);
    expect(await repo.getProviderConnectionById(connection.id)).toMatchObject({ accessToken: "A1", refreshToken: "R1" });
  });

  it("refuses a rotation that would move a Codex connection to another identity", async () => {
    const connection = await repo.createProviderConnection({
      provider: "codex",
      authType: "oauth",
      email: "codex-other@example.com",
      accessToken: "A0",
      refreshToken: "R0",
      providerSpecificData: { chatgptUserId: "user-stored" },
    });

    // No presented-token guard at all: the rotation flag alone makes the
    // repository compare identity claims against the stored row under its lock.
    const applied = await wrapper.updateProviderCredentials(connection.id, {
      accessToken: codexToken({ chatgpt_user_id: "user-other" }),
      refreshToken: "R1",
    });

    expect(applied).toBe(false);
    expect(await repo.getProviderConnectionById(connection.id)).toMatchObject({ accessToken: "A0", refreshToken: "R0" });
  });

  it("applies a rotation that keeps the stored Codex identity", async () => {
    const connection = await repo.createProviderConnection({
      provider: "codex",
      authType: "oauth",
      email: "codex-same@example.com",
      accessToken: "A0",
      refreshToken: "R0",
      providerSpecificData: { chatgptUserId: "user-stored" },
    });
    const rotated = codexToken({ chatgpt_user_id: "user-stored" });

    const applied = await wrapper.updateProviderCredentials(connection.id, { accessToken: rotated, refreshToken: "R1" });

    expect(applied).toBe(true);
    expect(await repo.getProviderConnectionById(connection.id)).toMatchObject({ accessToken: rotated, refreshToken: "R1" });
  });

  it("keeps a rotated cookie api key out of an OAuth write", async () => {
    const connection = await createConnection();

    const applied = await wrapper.updateProviderCredentials(connection.id, { rotatedApiKey: "K1" }, {
      expectedRefreshContext: { id: connection.id, authType: "oauth", apiKey: "K0" },
    });

    expect(applied).toBe(false);
    expect(await repo.getProviderConnectionById(connection.id)).toMatchObject({ accessToken: "A0", refreshToken: "R0" });
  });

  it("persists only the cookie when the sending cookie session is current", async () => {
    const connection = await repo.createProviderConnection({
      provider: "grok-web",
      authType: "cookie",
      name: "cookie-target",
      apiKey: "K0",
      accessToken: "A0",
      refreshToken: "R0",
    });

    const applied = await wrapper.updateProviderCredentials(connection.id, {
      rotatedApiKey: "K1",
      accessToken: "A-ignored",
    }, { expectedRefreshContext: providerRefreshContext(connection) });

    expect(applied).toBe(true);
    const stored = await repo.getProviderConnectionById(connection.id);
    expect(stored.apiKey).toBe("K1");
    // The cookie write stays isolated: no OAuth field rides along with it.
    expect(stored.accessToken).toBe("A0");
    expect(stored.refreshToken).toBe("R0");
  });
});
