/**
 * durindoor#2313: the token-refresh shim exposes one entry point per
 * operation.
 *
 * The shim used to publish several names for the same operation, so a handler
 * picked one by habit and silently ran a different refresh path. Each
 * operation now has exactly one implementation, and every historical name for
 * it is exported as the same function object - so the names cannot drift apart
 * again.
 *
 * The persistence contract is unchanged: one refresh through the canonical
 * entry point writes the same fields it always wrote, and no field that is
 * written today stops being written.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  refreshProviderCredentials: vi.fn(),
  coreRefreshTokenByProvider: vi.fn()
}));

// The core manager owns the rotation lock, the cross-account serializer and
// the credential merge. It is observed here so the managed exchange can be
// asserted without a provider request.
vi.mock("../../open-sse/services/oauthCredentialManager.js", async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, refreshProviderCredentials: mocks.refreshProviderCredentials };
});

// The core dispatch is observed for the same reason: the app boundary has to
// reach it with this module's logger and its frozen runtime binding.
vi.mock("../../open-sse/services/tokenRefresh.js", async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, refreshTokenByProvider: mocks.coreRefreshTokenByProvider };
});

const originalDataDir = process.env.DATA_DIR;
let dataDir;
let repo;
let shim;

beforeAll(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "refresh-single-entry-2313-"));
  process.env.DATA_DIR = dataDir;
  vi.resetModules();
  repo = await import("../../src/lib/db/repos/connectionsRepo.js");
  shim = await import("../../src/sse/services/tokenRefresh.js");
});

afterAll(() => {
  if (originalDataDir === undefined) delete process.env.DATA_DIR;
  else process.env.DATA_DIR = originalDataDir;
  fs.rmSync(dataDir, { recursive: true, force: true });
});

beforeEach(() => {
  mocks.refreshProviderCredentials.mockReset();
  mocks.coreRefreshTokenByProvider.mockReset();
});

let sequence = 0;
async function createConnection() {
  sequence += 1;
  return repo.createProviderConnection({
    provider: "claude",
    authType: "oauth",
    email: `single-entry${sequence}@example.com`,
    accessToken: "A0",
    refreshToken: "R0",
    expiresAt: new Date(Date.now() + 60_000).toISOString()
  });
}

/** The three values this module exports that are not operations. */
const CONSTANT_EXPORTS = {
  TOKEN_EXPIRY_BUFFER_MS: "number",
  refreshRuntime: "object",
  runtimeOptions: "object"
};

/** Every name the shim publishes, so the surface cannot grow unnoticed. */
const PUBLISHED_EXPORTS = [
  "TOKEN_EXPIRY_BUFFER_MS",
  "checkAndRefreshToken",
  "getAccessToken",
  "refreshAccessToken",
  "refreshClaudeOAuthToken",
  "refreshCodexToken",
  "refreshCopilotToken",
  "refreshGitHubAndCopilotTokens",
  "refreshGitHubToken",
  "refreshGoogleToken",
  "refreshIflowToken",
  "refreshKiroToken",
  "refreshProviderCredentials",
  "refreshQwenToken",
  "refreshRuntime",
  "refreshTokenByProvider",
  "releaseConnection",
  "runtimeOptions",
  "shouldRefreshCredentials",
  "updateProviderCredentials"
];

describe("token-refresh operation surface", () => {
  it("publishes exactly the documented names", () => {
    expect(Object.keys(shim).sort()).toEqual([...PUBLISHED_EXPORTS].sort());
  });

  it("exports every operation as a function", () => {
    const operations = Object.entries(shim).filter(([name]) => !(name in CONSTANT_EXPORTS));

    expect(operations.length).toBeGreaterThan(0);
    for (const [name, value] of operations) {
      expect(typeof value, name).toBe("function");
    }
    // The values that are not operations keep their type, so a new export
    // cannot slip in as a plain value.
    for (const [name, type] of Object.entries(CONSTANT_EXPORTS)) {
      expect(typeof shim[name], name).toBe(type);
    }
  });

  it("aliases the historical names onto one implementation per operation", () => {
    // The provider exchange: one implementation, two published names.
    expect(shim.getAccessToken).toBe(shim.refreshTokenByProvider);

    // The managed exchange is its own operation - it takes the rotation lock
    // and merges the result - not a second, raw dispatch under another name.
    expect(typeof shim.refreshProviderCredentials).toBe("function");
    expect(shim.refreshProviderCredentials).not.toBe(shim.refreshTokenByProvider);

    // The persist operation and the proactive refresh stay distinct.
    expect(shim.updateProviderCredentials).not.toBe(shim.checkAndRefreshToken);
  });
});

describe("canonical refresh entry points", () => {
  it("runs the provider exchange with the app logger and runtime binding", async () => {
    mocks.coreRefreshTokenByProvider.mockResolvedValueOnce({ accessToken: "A1" });

    await shim.refreshTokenByProvider("claude", { refreshToken: "R1" });

    expect(mocks.coreRefreshTokenByProvider).toHaveBeenCalledWith(
      "claude",
      { refreshToken: "R1" },
      expect.anything(),
      null,
      shim.runtimeOptions
    );
  });

  it("runs the historical alias through that same implementation", async () => {
    mocks.coreRefreshTokenByProvider.mockResolvedValueOnce({ accessToken: "A2" });

    const result = await shim.getAccessToken("claude", { refreshToken: "R2" });

    expect(result).toEqual({ accessToken: "A2" });
    // One implementation, so the alias reaches the same core dispatch with
    // the same app binding instead of a second path of its own.
    expect(mocks.coreRefreshTokenByProvider).toHaveBeenCalledTimes(1);
    expect(mocks.coreRefreshTokenByProvider).toHaveBeenCalledWith(
      "claude",
      { refreshToken: "R2" },
      expect.anything(),
      null,
      shim.runtimeOptions
    );
  });

  it("runs the managed exchange with the app logger and runtime binding", async () => {
    mocks.refreshProviderCredentials.mockResolvedValueOnce({ accessToken: "A3" });

    await shim.refreshProviderCredentials("claude", { refreshToken: "R3" });

    expect(mocks.refreshProviderCredentials).toHaveBeenCalledWith(
      "claude",
      { refreshToken: "R3" },
      expect.anything(),
      null,
      shim.runtimeOptions
    );
  });
});

describe("one refresh persists the same fields", () => {
  it("writes the rotated credentials and leaves every other field alone", async () => {
    const connection = await createConnection();
    const before = await repo.getProviderConnectionById(connection.id);
    mocks.refreshProviderCredentials.mockResolvedValueOnce({
      accessToken: "A1",
      refreshToken: "R1",
      expiresIn: 3600
    });

    const result = await shim.checkAndRefreshToken("claude", { ...connection }, null, { force: true });

    const stored = await repo.getProviderConnectionById(connection.id);

    // The refresh writes exactly the credential fields it always wrote.
    expect(stored.accessToken).toBe("A1");
    expect(stored.refreshToken).toBe("R1");
    expect(stored.expiresIn).toBe(3600);
    expect(Math.abs(Date.parse(stored.expiresAt) - (Date.now() + 3600_000))).toBeLessThan(10_000);

    // Everything the refresh did not write stays as it was.
    for (const field of ["id", "provider", "authType", "email", "isActive", "idToken", "lastRefreshAt", "projectId"]) {
      expect(stored[field] ?? null, field).toEqual(before[field] ?? null);
    }

    // The caller gets the rotated credentials back.
    expect(result.accessToken).toBe("A1");
    expect(result.refreshToken).toBe("R1");
  });

  it("keeps the direct writer on the same field set", async () => {
    const connection = await createConnection();

    const applied = await shim.updateProviderCredentials(connection.id, {
      accessToken: "A2",
      refreshToken: "R2",
      expiresIn: 3600
    });

    expect(applied).toBe(true);
    const stored = await repo.getProviderConnectionById(connection.id);
    expect(stored.accessToken).toBe("A2");
    expect(stored.refreshToken).toBe("R2");
    expect(stored.expiresIn).toBe(3600);
    expect(Math.abs(Date.parse(stored.expiresAt) - (Date.now() + 3600_000))).toBeLessThan(10_000);
  });
});
