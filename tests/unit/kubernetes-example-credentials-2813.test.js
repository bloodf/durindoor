/**
 * #2813 — the Kubernetes example Secret shipped runnable public values.
 *
 * `deploy/kubernetes/secret.example.yaml` used to carry
 * `JWT_SECRET: "<openssl rand -hex 32>"`, `API_KEY_SECRET: "<openssl rand -hex 32>"`
 * and `INITIAL_PASSWORD: "<your password>"`. Kubernetes injects Secret
 * stringData verbatim, so an operator who copied the example unchanged ran a
 * pod whose session-signing key, API-key checksum key and dashboard password
 * were all readable by anyone who had seen the repository.
 *
 * These tests read the actual template and the actual docs, and drive the
 * actual resolvers with the actual values. No live server, network, provider
 * or real credential is involved: every secret below is a dummy fixture.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { SignJWT } from "jose";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const REPO_ROOT = fileURLToPath(new URL("../../", import.meta.url));

/** The literals the old template and the old docs published. */
const PUBLISHED_JWT_SECRET = "<openssl rand -hex 32>";
const PUBLISHED_API_KEY_SECRET = "<openssl rand -hex 32>";
const PUBLISHED_INITIAL_PASSWORD = "<your password>";

const SECRET_FILE_BASENAME = "api-key-secret";

const readRepoFile = (relative) => fs.readFileSync(path.join(REPO_ROOT, relative), "utf8");
const readRepoYaml = (relative) => parse(readRepoFile(relative));

function forge(secret) {
  return new SignJWT({ authenticated: true, passwordSessionEpoch: "epoch-1" })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("24h")
    .sign(new TextEncoder().encode(secret));
}

describe("Kubernetes example Secret ships no runnable credential", () => {
  it("keeps all three stringData values empty", () => {
    const secret = readRepoYaml("deploy/kubernetes/secret.example.yaml");

    expect(secret.kind).toBe("Secret");
    expect(secret.metadata?.name).toBe("durindoor-secrets");
    expect(secret.stringData).toEqual({
      JWT_SECRET: "",
      API_KEY_SECRET: "",
      INITIAL_PASSWORD: "",
    });
    for (const [key, value] of Object.entries(secret.stringData)) {
      expect(String(value), key).toBe("");
      expect(String(value), key).not.toContain("openssl rand");
      expect(String(value), key).not.toContain("your password");
    }
  });

  it("keeps the example Secret excluded from the kustomization", () => {
    const kustomization = readRepoYaml("deploy/kubernetes/kustomization.yaml");

    expect(kustomization.kind).toBe("Kustomization");
    expect(kustomization.resources.join(" ")).not.toMatch(/secret/i);
    expect(kustomization.resources.map(String)).not.toContain("secret.example.yaml");
  });

  it("requires an operator-chosen password in the template comment", () => {
    const template = readRepoFile("deploy/kubernetes/secret.example.yaml");

    // The password argument reads the operator's own variable and fails when
    // it is unset or empty: no usable default and no public literal.
    expect(template).toContain('INITIAL_PASSWORD="${DURINDOOR_INITIAL_PASSWORD:?');
    expect(template).not.toContain(PUBLISHED_INITIAL_PASSWORD);
    expect(template).not.toContain(PUBLISHED_JWT_SECRET);
    // The generated secrets stay shell commands, not copied literals.
    expect(template).toContain('JWT_SECRET="$(openssl rand -hex 32)"');
    expect(template).toContain('API_KEY_SECRET="$(openssl rand -hex 32)"');
  });

  it("requires an operator-chosen password in the Kubernetes docs", () => {
    const docs = readRepoFile("docs/deployment/kubernetes.mdx");

    expect(docs).toContain('INITIAL_PASSWORD="${DURINDOOR_INITIAL_PASSWORD:?');
    expect(docs).not.toContain(PUBLISHED_INITIAL_PASSWORD);
    // No runnable literal password is published for the operator to copy. The
    // "${VAR:?...}" form is a variable reference, not a value.
    expect(docs).not.toMatch(/INITIAL_PASSWORD=['"](?!\$\{)[^'"]+['"]/);
  });

  it("tells the operator that replacing installed public values is their step", () => {
    const docs = readRepoFile("docs/deployment/kubernetes.mdx");

    expect(docs).toMatch(/does not rewrite stored secrets/i);
    expect(docs).toMatch(/does not refuse to start/i);
    expect(docs).toMatch(/reissue the keys you still need/i);
  });
});

describe("the resolvers refuse the published example credentials", () => {
  let tempDir;
  let warnSpy;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "durindoor-k8s-example-"));
    warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    process.env.DATA_DIR = tempDir;
  });

  afterEach(() => {
    warnSpy.mockRestore();
    delete process.env.DATA_DIR;
    delete process.env.JWT_SECRET;
    delete process.env.API_KEY_SECRET;
    delete process.env.INITIAL_PASSWORD;
    vi.doUnmock("@/lib/dataDir");
    vi.doUnmock("@/lib/localDb");
    vi.resetModules();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  /** Fresh modules bound to the scratch DATA_DIR and to dummy settings. */
  async function loadResolvers() {
    vi.resetModules();
    vi.doMock("@/lib/dataDir", () => ({ DATA_DIR: tempDir }));
    vi.doMock("@/lib/localDb", () => ({
      getSettings: vi.fn(async () => ({ passwordSessionEpoch: "epoch-1" })),
      getSettingsSync: vi.fn(() => ({ passwordSessionEpoch: "epoch-1" })),
    }));
    const session = await import("../../src/lib/auth/dashboardSession.js");
    const apiKey = await import("../../src/shared/utils/apiKey.js");
    return { session, apiKey };
  }

  it("fails closed for the template's empty JWT value on a fresh install", async () => {
    const { session } = await loadResolvers();
    process.env.JWT_SECRET = "";

    expect(() => session.loadJwtSecret()).toThrow(/JWT_SECRET environment variable is required/);
    await expect(session.createDashboardAuthToken()).rejects.toThrow(
      /JWT_SECRET environment variable is required/,
    );
    // A fresh install mints nothing on disk while refusing to sign.
    expect(fs.readdirSync(tempDir)).toEqual([]);
  });

  it("uses private material for the template's empty API value", async () => {
    const { apiKey } = await loadResolvers();
    process.env.API_KEY_SECRET = "";

    const secret = apiKey.getApiKeySecret();

    expect(secret).toMatch(/^[0-9a-f]{64}$/);
    expect(secret).not.toBe(PUBLISHED_API_KEY_SECRET);
    const secretPath = path.join(tempDir, SECRET_FILE_BASENAME);
    expect(fs.readFileSync(secretPath, "utf8").trim()).toBe(secret);
    expect(fs.statSync(secretPath).mode & 0o777).toBe(0o600);
  });

  it("keeps the template's empty password default-restricted", async () => {
    const { session } = await loadResolvers();
    process.env.INITIAL_PASSWORD = "";

    expect(await session.isUsingDefaultPassword({})).toBe(true);
    expect(session.validateDashboardPassword(PUBLISHED_INITIAL_PASSWORD)).toMatch(/example/);
  });

  it("refuses the published literals the old template carried", async () => {
    const { session, apiKey } = await loadResolvers();
    process.env.JWT_SECRET = PUBLISHED_JWT_SECRET;
    process.env.API_KEY_SECRET = PUBLISHED_API_KEY_SECRET;

    // JWT: the published value is ignored, so signing fails closed.
    expect(session.isPlaceholderJwtSecret(PUBLISHED_JWT_SECRET)).toBe(true);
    expect(() => session.loadJwtSecret()).toThrow(/JWT_SECRET environment variable is required/);
    await expect(session.createDashboardAuthToken()).rejects.toThrow(
      /JWT_SECRET environment variable is required/,
    );

    // API key: the published value is refused outright, and nothing is minted.
    expect(() => apiKey.getApiKeySecret()).toThrow(/published example value/);
    expect(fs.existsSync(path.join(tempDir, SECRET_FILE_BASENAME))).toBe(false);
  });

  it("keeps a private legacy JWT file working while the published value is set", async () => {
    const privateSecret = "d".repeat(64);
    fs.writeFileSync(path.join(tempDir, "jwt-secret"), privateSecret, { mode: 0o600 });
    const { session } = await loadResolvers();
    process.env.JWT_SECRET = PUBLISHED_JWT_SECRET;

    expect(session.loadJwtSecret()).toBe(privateSecret);
    // The published value never signs anything.
    expect(await session.verifyDashboardAuthToken(await forge(PUBLISHED_JWT_SECRET))).toBe(false);
    expect(await session.verifyDashboardAuthToken(await forge(privateSecret))).toBe(true);
    expect(await session.verifyDashboardAuthToken(await session.createDashboardAuthToken())).toBe(true);
  });
});
