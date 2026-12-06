import { describe, expect, it, vi } from "vitest";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

// The provider metadata plugin shells out to a child process to project the
// provider catalog. These assertions only need the merged Vite config, so the
// plugin is stubbed; nothing here runs a Storybook or Vite build.
vi.mock("../../.storybook/provider-metadata.mjs", () => ({
  createProviderMetadataPlugin: async () => ({ name: "storybook-provider-metadata-stub" }),
}));

const testDir = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(testDir, "../..");
const mainPath = path.join(projectRoot, ".storybook/main.js");

/**
 * `storybook build` copies every `staticDirs` entry into the output directory
 * (`copyAllStaticFilesRelativeToMain`) while the Vite preview build runs
 * concurrently and, with `root` at the project root, also copies the default
 * `<root>/public` into the same directory. Two writers then create the same
 * subdirectories, and `fs/promises cp` mkdirs them non-recursively, so the
 * static build fails with `EEXIST: file already exists, mkdir
 * './storybook-static/i18n'`. `staticDirs` must stay the only producer.
 */
describe("storybook static build public asset producers", () => {
  it("keeps both staticDirs entries unchanged", async () => {
    const { default: config } = await import("../../.storybook/main.js");
    expect(config.staticDirs).toEqual([
      "../public",
      { from: "../node_modules/monaco-editor/min/vs", to: "/monaco/vs" },
    ]);
  });

  it("disables Vite's own public directory copy in the merged config", async () => {
    const { default: config } = await import("../../.storybook/main.js");
    const merged = await config.viteFinal({ plugins: [], build: {} });
    expect(merged.publicDir).toBe(false);
  });

  it("leaves no other publicDir producer in the Storybook config", async () => {
    const source = await readFile(mainPath, "utf8");
    const declarations = source.match(/publicDir\s*:/g) ?? [];
    expect(declarations).toHaveLength(1);
    expect(source).toMatch(/publicDir:\s*false/);
    expect(source).not.toMatch(/publicDir:\s*["'`]/);
  });

  it("resolves publicDir:false to no public directory, while the Vite default duplicates public/", async () => {
    const { resolveConfig } = await import("vite");
    const base = { root: projectRoot, configFile: false, logLevel: "silent" };

    const duplicated = await resolveConfig(base, "build", "production");
    expect(duplicated.publicDir).toBe(path.join(projectRoot, "public"));
    expect(duplicated.build.copyPublicDir).toBe(true);

    const single = await resolveConfig({ ...base, publicDir: false }, "build", "production");
    expect(single.publicDir).toBe("");
  });
});
