// The full unit inventory renders website components with the website's own
// React and ReactDOM copies, imported by explicit path from
// ../../website/node_modules. A component under website/src resolves its bare
// "react" import from the website's own install, so the test has to render it
// with that same physical copy: two copies of React carry two hook
// dispatchers, and mixing them breaks the render.
//
// The canonical full unit dependency plan therefore has to install the
// website runtime, exactly once, with the same frozen flags and the website's
// own working directory, independently of whether the conditional website
// build job is selected. These contracts are deterministic: they read the
// exported plan, the runner source and the test package manifest. They never
// install, build, download a browser or reach the network.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fullTestDependencyCommands, websiteRuntimeDependencyCommands } from "../../scripts/local-ci.mjs";

const source = readFileSync(new URL("../../scripts/local-ci.mjs", import.meta.url), "utf8");
const manifest = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const snapshot = "/private/checkpoint/src";
const plan = fullTestDependencyCommands(snapshot);
const vitestJobIndex = source.indexOf('await job("vitest"');
const discoveryIndex = source.indexOf('const discovery = await run("vitest-inventory"');
const vitestJob = source.slice(vitestJobIndex, discoveryIndex);

describe("full unit website runtime dependency plan", () => {
  it("installs the website runtime exactly once, frozen, in the website directory", () => {
    const website = plan.filter(([id]) => id === "pnpm-install-website");
    expect(website).toHaveLength(1);
    expect(website[0]).toEqual(["pnpm-install-website", "pnpm", ["install", "--frozen-lockfile"],
      { cwd: path.join(snapshot, "website") }]);
    expect(websiteRuntimeDependencyCommands(snapshot)).toEqual(website);
  });

  it("keeps the root, CLI, test and website installs in one frozen plan", () => {
    expect(plan.map(([id]) => id)).toEqual([
      "pnpm-install-root", "pnpm-install-cli", "pnpm-install-tests", "pnpm-install-website",
    ]);
    expect(plan).toHaveLength(4);
    expect(plan[0]).toEqual(["pnpm-install-root", "pnpm", ["install", "--frozen-lockfile"]]);
    expect(plan[1][3]).toEqual({ cwd: path.join(snapshot, "cli") });
    expect(plan[2][3]).toEqual({ cwd: path.join(snapshot, "tests") });
    for (const [, cmd, args] of plan) {
      expect(cmd).toBe("pnpm");
      expect(args).toEqual(["install", "--frozen-lockfile"]);
    }
  });

  it("spreads the canonical plan once before discovery, without a second website entry", () => {
    expect(vitestJobIndex).toBeGreaterThan(-1);
    expect(discoveryIndex).toBeGreaterThan(vitestJobIndex);
    expect(source.split("...fullTestDependencyCommands(dirs.src)")).toHaveLength(2);
    expect(vitestJob).toContain("...fullTestDependencyCommands(dirs.src)");
    // The website install comes from the canonical plan, so a drifted second
    // callsite entry cannot install it twice or with another working directory.
    expect(vitestJob).not.toMatch(/\["pnpm-install-website"/);
  });

  it("keeps the website runtime install independent of the website build decision", () => {
    expect(source.indexOf("const websiteRun =")).toBeGreaterThan(-1);
    expect(source.indexOf("const websiteRun =")).toBeLessThan(vitestJobIndex);
    // The vitest job never reads the website decision, so the plan runs the
    // same way when the conditional website job is skipped.
    expect(vitestJob).not.toContain("websiteRun");
    expect(source).toContain("if (!websiteRun) {");
    expect(source).toContain('skip("website-build", "website-build", `conditional job skipped: ${websiteReason}`, "skipped");');
  });

  it("leaves the conditional website build job and its browser suites untouched", () => {
    expect(source).toContain('["pnpm-install-website", "pnpm", pnpmInstall, { cwd: web }]');
    expect(source).toContain('["website-build", "pnpm", ["run", "build"], { cwd: web }]');
    expect(source).toContain('await run(invId, "website-build", invCmd, invArgs, invOpts)');
  });

  it("adds no browser download, no website build and no new test package to the plan", () => {
    const serialized = JSON.stringify(plan);
    for (const forbidden of ["playwright", "chromium", "webkit", "build", "--no-frozen-lockfile",
      "--lockfile-only", "--save", "--save-dev"]) {
      expect(serialized).not.toContain(forbidden);
    }
    // The website runtime stays a website install; the test package gains no
    // React dependency that could shadow the runtime under test.
    const declared = { ...(manifest.dependencies || {}), ...(manifest.devDependencies || {}) };
    expect(Object.keys(declared)).not.toContain("react");
    expect(Object.keys(declared)).not.toContain("react-dom");
  });

  it("documents the runtime identity dependency next to the plan", () => {
    const helperIndex = source.indexOf("export function fullTestDependencyCommands");
    expect(helperIndex).toBeGreaterThan(-1);
    const doc = source.slice(source.lastIndexOf("/**", helperIndex), helperIndex);
    expect(doc).toContain("React");
    expect(doc).toContain("website");
    expect(doc).toMatch(/frozen/i);
  });
});
