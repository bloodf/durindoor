import { describe, it, expect, vi, beforeEach } from "vitest";
import { afterEach } from "vitest";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

// Resolve source paths against the repo root, not the test-runner CWD.
// Vitest runs from tests/, so path.resolve("src/...") would (incorrectly)
// look under tests/src/. This file lives in tests/unit/, so the repo root
// is two directories up.
const repoRoot = path.resolve(fileURLToPath(new URL(".", import.meta.url)), "../..");

// ============================================================
// AUDIT-002 (#1962): API key masking in usage stats
// ============================================================
// The usage repository is a facade over concern modules in
// src/lib/db/repos/usage/. Source guards follow the facade's actual re-export
// and the implementing module's actual imports, so a guard can never pass on a
// file that production does not load (or fail merely because code moved).
const usageRepoPath = path.resolve(repoRoot, "src/lib/db/repos/usageRepo.js");

/** Module file that the facade re-exports `name` from (follows the real wiring). */
function facadeModuleFor(name) {
  const facade = fs.readFileSync(usageRepoPath, "utf-8");
  for (const [, names, from] of facade.matchAll(/export\s*\{([^}]*)\}\s*from\s*"([^"]+)"/g)) {
    if (names.split(",").map((item) => item.trim()).includes(name)) {
      return path.resolve(path.dirname(usageRepoPath), from);
    }
  }
  throw new Error(`usageRepo.js does not re-export ${name}`);
}

/** Module file that `file` statically imports `name` from. */
function importedModuleFor(file, name) {
  const source = fs.readFileSync(file, "utf-8");
  for (const [, names, from] of source.matchAll(/import\s*\{([^}]*)\}\s*from\s*"([^"]+)"/g)) {
    if (names.split(",").map((item) => item.trim()).includes(name)) {
      return path.resolve(path.dirname(file), from);
    }
  }
  throw new Error(`${path.basename(file)} does not import ${name}`);
}

/** Every production module that serves usage history, stats and live identity. */
function usageKeyExposureSources() {
  const reporting = facadeModuleFor("getUsageStats");
  const files = new Set([
    reporting,
    facadeModuleFor("getUsageHistory"),
    facadeModuleFor("listUsageHistoryPage"),
    facadeModuleFor("getActiveRequests"),
    importedModuleFor(reporting, "maskApiKey"),
    importedModuleFor(reporting, "fingerprintApiKey"),
    importedModuleFor(facadeModuleFor("getActiveRequests"), "loadPublicApiKeyIdentity"),
  ]);
  return { reporting, files: [...files], read: (file) => fs.readFileSync(file, "utf-8") };
}

/** Text of every traced usage module, appended to the facade source. */
function tracedUsageSource() {
  const { files, read } = usageKeyExposureSources();
  return files.map((file) => `\n${read(file)}`).join("");
}

describe("AUDIT-002: API key masking", () => {
  it("source should contain maskApiKey function", () => {
    const source = fs.readFileSync(
      path.resolve(repoRoot, "src/lib/db/repos/usageRepo.js"),
      "utf-8"
    ) + tracedUsageSource();
    expect(source).toContain("function maskApiKey");
    const { reporting, read } = usageKeyExposureSources();
    // The facade wires the history readers to the module that masks keys.
    expect(facadeModuleFor("getUsageHistory")).toBe(reporting);
    expect(facadeModuleFor("listUsageHistoryPage")).toBe(reporting);
    const maskModule = importedModuleFor(reporting, "maskApiKey");
    expect(maskModule).toBe(path.resolve(repoRoot, "src/lib/db/repos/usage/keyIdentity.js"));
    expect(read(maskModule)).toContain("function maskApiKey");
    // The facade keeps no private copy that could drift from the wired one.
    expect(fs.readFileSync(usageRepoPath, "utf-8")).not.toMatch(/function\s+maskApiKey/);
  });

  // Asserts the observable contract rather than the source text: whatever shape
  // the readers are refactored into, no history row may carry a raw key. The
  // previous version matched a `return rows.map((r) => ({...}))` literal, so it
  // broke when both readers were consolidated onto one mapper — a refactor that
  // strengthened masking rather than weakening it.
  it("never exposes a raw API key from either history reader", async () => {
    const os = await import("node:os");
    const secret = "sk-supersecret-raw-key-value";
    const oldDataDir = process.env.DATA_DIR;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "security-audit-"));
    process.env.DATA_DIR = dir;
    delete global._dbAdapter;
    vi.resetModules();
    try {
      await import("@/lib/db/index.js");
      const repo = await import("@/lib/db/repos/usageRepo.js");
      await repo.saveRequestUsage({
        timestamp: new Date().toISOString(),
        provider: "openai",
        model: "gpt-4",
        apiKey: secret,
        tokens: { prompt_tokens: 1, completion_tokens: 1 },
      });

      const pages = [
        await repo.getUsageHistory(),
        (await repo.listUsageHistoryPage({ limit: 50, offset: 0 })).rows,
      ];
      for (const rows of pages) {
        expect(rows.length).toBeGreaterThan(0);
        for (const row of rows) {
          expect(JSON.stringify(row)).not.toContain(secret);
          expect(row.apiKey).toBeUndefined();
          expect(row).toHaveProperty("apiKeyMasked");
          expect(row.apiKeyMasked).toBe("***");
        }
      }

      // Both stats paths (24h live history and the daily summary) and the live
      // recent-request view expose only salted, credential-free identities.
      for (const period of ["24h", "7d"]) {
        const stats = await repo.getUsageStats(period);
        expect(JSON.stringify(stats)).not.toContain(secret);
        const keyRows = Object.entries(stats.byApiKey);
        expect(keyRows.length).toBeGreaterThan(0);
        for (const [statsKey, entry] of keyRows) {
          expect(entry.apiKeyMasked).toBe("***");
          expect(entry.apiKeyKey).toMatch(/^api-key:hmac-sha256:[0-9a-f]{64}$/);
          expect(statsKey).not.toContain(secret);
        }
      }
      const live = await repo.getActiveRequests();
      expect(JSON.stringify(live)).not.toContain(secret);
      expect(live.recentRequests[0].apiKeyId).toMatch(/^api-key:hmac-sha256:[0-9a-f]{64}$/);
    } finally {
      try { global._dbAdapter?.instance?.close?.(); } catch { /* already closed */ }
      delete global._dbAdapter;
      if (oldDataDir === undefined) delete process.env.DATA_DIR;
      else process.env.DATA_DIR = oldDataDir;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("getUsageStats should use apiKeyMasked in byApiKey entries", () => {
    const source = fs.readFileSync(
      path.resolve(repoRoot, "src/lib/db/repos/usageRepo.js"),
      "utf-8"
    ) + tracedUsageSource();
    // Both code paths (daily summary + 24h live) should use apiKeyMasked
    const maskedCount = (source.match(/apiKeyMasked/g) || []).length;
    expect(maskedCount).toBeGreaterThanOrEqual(4); // function def + 3 usage sites

    // The byApiKey stats entries should use apiKeyMasked, not raw apiKey
    // Check the daily summary path
    const dailyPath = source.match(/stats\.byApiKey\[akKey\] = \{[^}]*apiKeyMasked[^}]*\}/);
    expect(dailyPath).not.toBeNull();
    // Check the 24h live path
    const livePath = source.match(/stats\.byApiKey\[akKey\] = \{[^}]*apiKeyMasked[^}]*\}/g);
    expect(livePath).not.toBeNull();
    expect(livePath.length).toBeGreaterThanOrEqual(1);
    // Both patterns hold in the module the facade actually serves stats from.
    const { reporting, read } = usageKeyExposureSources();
    const statsSource = read(reporting);
    expect(statsSource.match(/stats\.byApiKey\[akKey\] = \{[^}]*apiKeyMasked[^}]*\}/)).not.toBeNull();
    // The daily-summary bucket (keyed by statsKey) masks as well.
    expect(statsSource.match(/stats\.byApiKey\[statsKey\] = \{[^}]*apiKeyMasked[^}]*\}/)).not.toBeNull();
  });

  it("byApiKey object keys should use stable non-secret identities", () => {
    const source = fs.readFileSync(
      path.resolve(repoRoot, "src/lib/db/repos/usageRepo.js"),
      "utf-8"
    ) + tracedUsageSource();
    // Registered keys use DB IDs; deleted keys use installation-salted HMACs
    // that cannot verify guesses without the private persisted salt.
    expect(source).toContain("function fingerprintApiKey");
    expect(source).toContain("function getPublicApiKeyIdentity");
    expect(source).toContain("`api-key:${keyInfo.id}`");
    expect(source).toContain("`api-key:${fingerprintApiKey(lookup, identitySalt)}`");
    // Should NOT use raw r.apiKey directly in the aggregation key template.
    expect(source).not.toContain("${r.apiKey}|${r.model}|${r.provider");
    const { reporting, files, read } = usageKeyExposureSources();
    const identityModule = importedModuleFor(reporting, "fingerprintApiKey");
    const liveIdentityModule = importedModuleFor(facadeModuleFor("getActiveRequests"), "loadPublicApiKeyIdentity");
    expect(liveIdentityModule).toBe(identityModule);
    expect(read(identityModule)).toContain("function getPublicApiKeyIdentity");
    expect(read(identityModule)).toContain("`api-key:${fingerprintApiKey(lookup, identitySalt)}`");
    // The stats reader resolves deleted keys through the same salted HMAC.
    expect(read(reporting)).toContain("`api-key:${fingerprintApiKey(lookup, identitySalt)}`");
    for (const file of files) expect(read(file)).not.toContain("${r.apiKey}|${r.model}|${r.provider");
  });
});

// ============================================================
// AUDIT-003 (#1961): Proxy URL validation
// ============================================================
describe("AUDIT-003: Proxy URL validation", () => {
  // applyOutboundProxyEnv records which proxy variables it set in a
  // process-wide ownership map. Deleting a variable it still owns would make
  // the module treat the next case's value as externally owned, so each case
  // first releases this module's own values through the public API (values an
  // operator set stay untouched and external), then restores the original env.
  const PROXY_ENV_NAMES = ["HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "NINE_ROUTER_PROXY_MANAGED",
    "NINE_ROUTER_PROXY_URL", "NINE_ROUTER_NO_PROXY", "NO_PROXY"];
  let originalProxyEnv;
  beforeEach(async () => {
    originalProxyEnv = Object.fromEntries(PROXY_ENV_NAMES.map((name) => [name, process.env[name]]));
    const { applyOutboundProxyEnv } = await import("../../src/lib/network/outboundProxy.js");
    applyOutboundProxyEnv({ outboundProxyEnabled: false });
  });
  afterEach(async () => {
    // Close this case's ownership scope through the public API first: the
    // ownership map is process-wide (Symbol.for on globalThis), so releasing
    // only after the manual restore would let the module treat restored
    // operator values as its own, or leave its own values marked as owned.
    const { applyOutboundProxyEnv } = await import("../../src/lib/network/outboundProxy.js");
    applyOutboundProxyEnv({ outboundProxyEnabled: false });
    for (const [name, value] of Object.entries(originalProxyEnv)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
  beforeEach(() => {
    delete process.env.HTTP_PROXY;
    delete process.env.HTTPS_PROXY;
    delete process.env.ALL_PROXY;
    delete process.env.NINE_ROUTER_PROXY_MANAGED;
    delete process.env.NINE_ROUTER_PROXY_URL;
    delete process.env.NINE_ROUTER_NO_PROXY;
    delete process.env.NO_PROXY;
  });

  it("source should contain validateProxyUrl function", () => {
    const source = fs.readFileSync(
      path.resolve(repoRoot, "src/lib/network/outboundProxy.js"),
      "utf-8"
    );
    expect(source).toContain("function validateProxyUrl");
    expect(source).toContain("ALLOWED_PROXY_SCHEMES");
  });

  it("should accept valid http proxy URLs", async () => {
    vi.resetModules();
    const { applyOutboundProxyEnv } = await import("../../src/lib/network/outboundProxy.js");
    applyOutboundProxyEnv({
      outboundProxyEnabled: true,
      outboundProxyUrl: "http://proxy.example.com:8080",
    });
    // new URL().href normalizes (adds trailing slash)
    expect(process.env.HTTP_PROXY).toContain("http://proxy.example.com:8080");
    expect(process.env.HTTPS_PROXY).toContain("http://proxy.example.com:8080");
  });

  it("should accept valid https proxy URLs", async () => {
    vi.resetModules();
    const { applyOutboundProxyEnv } = await import("../../src/lib/network/outboundProxy.js");
    applyOutboundProxyEnv({
      outboundProxyEnabled: true,
      outboundProxyUrl: "https://proxy.example.com:443",
    });
    // new URL().href normalizes (drops default port 443, adds trailing slash)
    expect(process.env.HTTP_PROXY).toContain("https://proxy.example.com");
  });

  it("should accept valid socks5 proxy URLs", async () => {
    vi.resetModules();
    const { applyOutboundProxyEnv } = await import("../../src/lib/network/outboundProxy.js");
    applyOutboundProxyEnv({
      outboundProxyEnabled: true,
      outboundProxyUrl: "socks5://proxy.example.com:1080",
    });
    expect(process.env.ALL_PROXY).toBe("socks5://proxy.example.com:1080");
  });

  it("does not inherit proxy ownership from an earlier case", async () => {
    vi.resetModules();
    const { applyOutboundProxyEnv } = await import("../../src/lib/network/outboundProxy.js");
    applyOutboundProxyEnv({
      outboundProxyEnabled: true,
      outboundProxyUrl: "socks4://proxy.example.com:1080",
    });
    expect(process.env.ALL_PROXY).toBe("socks4://proxy.example.com:1080");
  });

  it("should reject URLs with shell metacharacters (newline)", async () => {
    vi.resetModules();
    const { applyOutboundProxyEnv } = await import("../../src/lib/network/outboundProxy.js");
    applyOutboundProxyEnv({
      outboundProxyEnabled: true,
      outboundProxyUrl: "http://proxy.example.com:8080\nmalicious",
    });
    expect(process.env.HTTP_PROXY).toBeUndefined();
  });

  it("should reject URLs with shell metacharacters (backtick)", async () => {
    vi.resetModules();
    const { applyOutboundProxyEnv } = await import("../../src/lib/network/outboundProxy.js");
    applyOutboundProxyEnv({
      outboundProxyEnabled: true,
      outboundProxyUrl: "http://`whoami`.example.com:8080",
    });
    expect(process.env.HTTP_PROXY).toBeUndefined();
  });

  it("should reject URLs with shell metacharacters (dollar)", async () => {
    vi.resetModules();
    const { applyOutboundProxyEnv } = await import("../../src/lib/network/outboundProxy.js");
    applyOutboundProxyEnv({
      outboundProxyEnabled: true,
      outboundProxyUrl: "http://$(whoami).example.com:8080",
    });
    expect(process.env.HTTP_PROXY).toBeUndefined();
  });

  it("should reject non-allowed schemes (file://)", async () => {
    vi.resetModules();
    const { applyOutboundProxyEnv } = await import("../../src/lib/network/outboundProxy.js");
    applyOutboundProxyEnv({
      outboundProxyEnabled: true,
      outboundProxyUrl: "file:///etc/passwd",
    });
    expect(process.env.HTTP_PROXY).toBeUndefined();
  });

  it("should reject non-allowed schemes (javascript:)", async () => {
    vi.resetModules();
    const { applyOutboundProxyEnv } = await import("../../src/lib/network/outboundProxy.js");
    applyOutboundProxyEnv({
      outboundProxyEnabled: true,
      outboundProxyUrl: "javascript:alert(1)",
    });
    expect(process.env.HTTP_PROXY).toBeUndefined();
  });
});

// ============================================================
// AUDIT-018 (#1972): XSS escaping in OAuth callback
// ============================================================
describe("AUDIT-018: XSS escaping in OAuth callback", () => {
  it("source should contain escapeHtml function", () => {
    const source = fs.readFileSync(
      path.resolve(repoRoot, "src/lib/oauth/utils/server.js"),
      "utf-8"
    );
    expect(source).toContain("function escapeHtml");
  });

  it("should escape ampersand, angle brackets, and quotes", () => {
    const source = fs.readFileSync(
      path.resolve(repoRoot, "src/lib/oauth/utils/server.js"),
      "utf-8"
    );
    expect(source).toContain("&amp;");
    expect(source).toContain("&lt;");
    expect(source).toContain("&gt;");
    expect(source).toContain("&quot;");
    expect(source).toContain("&#39;");
  });

  it("should use safeMessage in rendered HTML, not raw message", () => {
    const source = fs.readFileSync(
      path.resolve(repoRoot, "src/lib/oauth/utils/server.js"),
      "utf-8"
    );
    expect(source).toContain("safeMessage");
    expect(source).toContain("${safeMessage}");
    // Should NOT use raw message in HTML body
    expect(source).not.toContain("<p>${message}</p>");
  });
});

// ============================================================
// AUDIT-004 (#1963): TOCTOU-free OS-backed startup lock
// ============================================================
describe("AUDIT-004: OS-backed MITM startup lock", () => {
  it("manager.js should acquire the configured private lock", () => {
    const source = fs.readFileSync(
      path.resolve(repoRoot, "src/mitm/manager.js"),
      "utf-8"
    );
    expect(source).toContain("acquireSocketLock({ port: MITM_START_LOCK_PORT })");
    expect(source).toContain("release: releaseSocketLock");
  });

  it("should use exclusive private lockfiles with stale recovery", () => {
    const source = fs.readFileSync(
      path.resolve(repoRoot, "src/mitm/startLock.js"),
      "utf-8"
    );
    expect(source).toContain('"wx"');
    expect(source).toContain("process.kill(record.pid, 0)");
    expect(source).toContain("removeFileIfUnchanged(filePath, snap, fsImpl)");
  });

  it("should release only the lockfile owned by this process", () => {
    const lockSource = fs.readFileSync(
      path.resolve(repoRoot, "src/mitm/startLock.js"),
      "utf-8"
    );
    expect(lockSource).toContain("owner.record");
    expect(lockSource).toContain("owner.ino");
    expect(lockSource).toContain("removeFileIfUnchanged(owner.filePath, current");
  });
});

// ============================================================
// AUDIT-001 (#1965): Race condition in retry tracking
// ============================================================
describe("AUDIT-001: Synchronous restart guard", () => {
  it("mitmIsRestarting should be set before first await expression", () => {
    const source = fs.readFileSync(
      path.resolve(repoRoot, "src/mitm/manager.js"),
      "utf-8"
    );

    const funcStart = source.indexOf("async function scheduleMitmRestart");
    expect(funcStart).toBeGreaterThan(-1);

    const funcBody = source.substring(funcStart, funcStart + 2000);

    const guardCheckIdx = funcBody.indexOf("if (mitmIsRestarting) return;");
    expect(guardCheckIdx).toBeGreaterThan(-1);

    const afterGuard = funcBody.substring(guardCheckIdx);

    // Strip line comments to avoid matching "await" in comment text
    const noComments = afterGuard.replace(/\/\/.*$/gm, "");

    // Find the first actual await expression
    const firstAwaitIdx = noComments.search(/\bawait\s+/);
    expect(firstAwaitIdx).toBeGreaterThan(-1);

    // Find mitmIsRestarting = true
    const setFlagIdx = noComments.indexOf("mitmIsRestarting = true");

    expect(setFlagIdx).toBeGreaterThan(-1);
    expect(firstAwaitIdx).toBeGreaterThan(-1);
    expect(setFlagIdx).toBeLessThan(firstAwaitIdx);
  });

  it("mitmIsRestarting should be reset on max-restarts early return", () => {
    const source = fs.readFileSync(
      path.resolve(repoRoot, "src/mitm/manager.js"),
      "utf-8"
    );

    const funcStart = source.indexOf("async function scheduleMitmRestart");
    const funcBody = source.substring(funcStart, funcStart + 2000);

    const maxRestartsIdx = funcBody.indexOf("Max restart attempts reached");
    expect(maxRestartsIdx).toBeGreaterThan(-1);

    const afterMax = funcBody.substring(maxRestartsIdx, maxRestartsIdx + 600);
    expect(afterMax).toContain("mitmIsRestarting = false");
  });
});
