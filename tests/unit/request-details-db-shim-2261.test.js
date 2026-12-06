// Regression for issue #2261: the requestDetailsDb.js re-export shim is gone and
// /api/usage/providers reads distinct providers straight from the DB layer.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

beforeEach(() => {
  vi.resetModules();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("requestDetailsDb shim removal (#2261)", () => {
  it("src/lib/requestDetailsDb.js no longer exists", () => {
    expect(existsSync(resolve(repoRoot, "src/lib/requestDetailsDb.js"))).toBe(false);
  });

  it("providers route imports the DB layer, not the shim", () => {
    const source = readFileSync(
      resolve(repoRoot, "src/app/api/usage/providers/route.js"),
      "utf8",
    );
    expect(source).not.toMatch(/requestDetailsDb/);
    expect(source).toMatch(/from\s+["']@\/lib\/db\/index\.js["']/);
  });

  it("providers route answers using the mocked DB-layer getDistinctProviders", async () => {
    const getDistinctProviders = vi.fn(async () => ["anthropic", "openai"]);
    vi.doMock("@/lib/db/index.js", () => ({ getDistinctProviders }));
    vi.doMock("@/lib/localDb", () => ({ getProviderNodes: async () => [] }));
    vi.doMock("@/shared/constants/providers", () => ({
      AI_PROVIDERS: {},
      getProviderByAlias: () => null,
    }));

    const { GET } = await import("@/app/api/usage/providers/route.js");
    const res = await GET();
    const body = await res.json();

    expect(getDistinctProviders).toHaveBeenCalledTimes(1);
    expect(res.status).toBe(200);
    expect(body.providers.map((p) => p.id).sort()).toEqual(["anthropic", "openai"]);
  });
});
