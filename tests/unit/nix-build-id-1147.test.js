/**
 * DURINDOOR_BUILD_ID is an opt-in Next.js build ID. Each case imports next.config.mjs
 * afresh so the environment read at load time is isolated from the other cases.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

async function loadConfig(buildId) {
  vi.resetModules();
  vi.stubEnv("DURINDOOR_BUILD_ID", buildId);
  const { default: config } = await import("../../next.config.mjs");
  return config;
}

afterEach(() => vi.unstubAllEnvs());

describe("next.config DURINDOOR_BUILD_ID", () => {
  it("defines no generateBuildId property when the variable is absent", async () => {
    const config = await loadConfig(undefined);
    expect(Object.hasOwn(config, "generateBuildId")).toBe(false);
  });

  it("only adds generateBuildId to the rest of the config", async () => {
    const without = await loadConfig(undefined);
    const withId = await loadConfig("abc123");
    expect(Object.keys(withId).filter((key) => key !== "generateBuildId")).toEqual(Object.keys(without));
  });

  it.each(["a", "9", "Src-1_2", "0f3a9c_build-ID"])(
    "returns the valid value %s exactly on every call",
    async (value) => {
      const config = await loadConfig(value);
      const first = config.generateBuildId();
      expect(first).toBeInstanceOf(Promise);
      await expect(first).resolves.toBe(value);
      await expect(config.generateBuildId()).resolves.toBe(value);
      const reloaded = await loadConfig(value);
      await expect(reloaded.generateBuildId()).resolves.toBe(value);
    },
  );

  it("accepts a value of exactly 128 characters", async () => {
    const value = "a".repeat(128);
    const config = await loadConfig(value);
    await expect(config.generateBuildId()).resolves.toBe(value);
  });

  it.each([
    ["empty", ""],
    ["129 characters", "a".repeat(129)],
    ["only whitespace", " "],
    ["a leading space", " abc"],
    ["a trailing space", "abc "],
    ["an inner space", "ab c"],
    ["a tab", "ab\tc"],
    ["a slash", "ab/c"],
    ["a backslash", "ab\\c"],
    ["a trailing newline", "abc\n"],
    ["an inner newline", "ab\nc"],
    ["a dot", "a.b"],
    ["a leading hyphen", "-abc"],
    ["a leading underscore", "_abc"],
  ])("rejects a value with %s", async (_label, value) => {
    await expect(loadConfig(value)).rejects.toThrow("Invalid DURINDOOR_BUILD_ID");
  });
});
