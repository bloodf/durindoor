import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "@babel/parser";
import { loadCsf } from "storybook/internal/csf-tools";
import { describe, expect, it } from "vitest";
import { buildReviewStories, resolveReviewTags, resolveReviewTagsForFile } from "../../scripts/gen-v5-stories.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const unprovableFixture = fileURLToPath(new URL("../fixtures/v5-unprovable-play-fn-fixture.jsx", import.meta.url));
const contradictionFixture = fileURLToPath(new URL("../fixtures/v5-meta-play-fn-contradiction-fixture.jsx", import.meta.url));

const { plan } = buildReviewStories();

function walk(folder) {
  return readdirSync(folder, { withFileTypes: true })
    .flatMap((entry) => (entry.isDirectory() ? walk(path.join(folder, entry.name)) : [path.join(folder, entry.name)]));
}

// Independent of the generator's resolver: a purely syntactic classification of
// the two decidable shapes, used to prove parity in both directions.
function decidableClasses() {
  const files = [
    ...walk(path.join(root, "src/app")).filter((file) => /\.stories\.jsx$/.test(file) && !file.includes("/landing/")),
    ...walk(path.join(root, "src/shared/components")).filter((file) => /\.stories\.jsx$/.test(file)),
    ...walk(path.join(root, "src/shared/ui/components")).filter((file) => /\.stories\.jsx$/.test(file)),
    ...["preservation", "usage", "routes", "combos", "dashboards", "login", "providers", "motion"]
      .flatMap((folder) => (existsSync(path.join(root, "src/shared/ui/v5", folder))
        ? walk(path.join(root, "src/shared/ui/v5", folder)).filter((file) => /\.stories\.jsx$/.test(file))
        : [])),
  ].sort();
  const classes = new Map();
  for (const file of files) {
    const relative = path.relative(root, file);
    const source = readFileSync(file, "utf8");
    const ast = parse(source, { sourceType: "module", plugins: ["jsx"] });
    const excluded = [...(source.match(/excludeStories:\s*\[([^\]]*)\]/)?.[1] || "").matchAll(/["']([^"']+)["']/g)].map((match) => match[1]);
    for (const node of ast.program.body) {
      if (node.type !== "ExportNamedDeclaration" || node.declaration?.type !== "VariableDeclaration") continue;
      for (const declarator of node.declaration.declarations) {
        const name = declarator.id.name;
        if (excluded.includes(name)) continue;
        const init = declarator.init;
        if (!init || init.type !== "ObjectExpression") continue;
        const spreads = init.properties.filter((property) => property.type === "SpreadElement").length;
        const hasPlay = init.properties.some((property) => (property.type === "ObjectProperty" || property.type === "ObjectMethod")
          && (property.key.name ?? property.key.value) === "play");
        const tagsProperty = init.properties.find((property) => property.type === "ObjectProperty" && (property.key.name ?? property.key.value) === "tags");
        const tagsDeclarePlayFn = Boolean(tagsProperty) && tagsProperty.value.type === "ArrayExpression"
          && tagsProperty.value.elements.some((element) => element?.type === "StringLiteral" && element.value === "play-fn");
        if (hasPlay || tagsDeclarePlayFn) classes.set(`${relative}::${name}`, "must-tag");
        else if (spreads === 0 && !tagsProperty) classes.set(`${relative}::${name}`, "must-not-tag");
      }
    }
  }
  return classes;
}

function indexerPlayFnByWrapper() {
  const byWrapper = new Map();
  for (const wrapper of new Set(plan.map((entry) => entry.wrapper))) {
    const source = readFileSync(wrapper, "utf8");
    const inputs = loadCsf(source, { fileName: wrapper, makeTitle: (title) => title }).parse().indexInputs;
    byWrapper.set(wrapper, new Map(inputs.map((input) => [input.exportName, input.tags ?? []])));
  }
  return byWrapper;
}

describe("V5 review wrappers carry a static play-fn tag", () => {
  it("emits a literal tags array the static CSF indexer can read on every wrapper export", () => {
    const indexer = indexerPlayFnByWrapper();
    expect(plan.length).toBeGreaterThan(0);
    const missing = plan.filter((entry) => !indexer.get(entry.wrapper)?.has(entry.exportName));
    expect(missing).toEqual([]);
  });

  it("tags play-fn in the built index exactly where the generator tagged it", () => {
    const indexer = indexerPlayFnByWrapper();
    const mismatches = plan.flatMap((entry) => {
      const tags = indexer.get(entry.wrapper)?.get(entry.exportName) ?? [];
      const indexed = tags.includes("play-fn");
      const generated = entry.tags.includes("play-fn");
      return indexed === generated ? [] : [{ ...entry, indexed, generated }];
    });
    expect(mismatches).toEqual([]);
  });

  it("never leaves a decidably play-bearing export untagged and never tags a decidably play-free export", () => {
    const classes = decidableClasses();
    expect(classes.size).toBeGreaterThan(0);
    const untaggedPlayBearing = [];
    const taggedPlayFree = [];
    for (const entry of plan) {
      const decided = classes.get(`${entry.source}::${entry.exportName}`);
      if (decided === "must-tag" && !entry.tags.includes("play-fn")) untaggedPlayBearing.push(`${entry.source}::${entry.exportName}`);
      if (decided === "must-not-tag" && entry.tags.includes("play-fn")) taggedPlayFree.push(`${entry.source}::${entry.exportName}`);
    }
    expect(untaggedPlayBearing).toEqual([]);
    expect(taggedPlayFree).toEqual([]);
  });

  it("resolves play-ness through factories, inherited spreads and aliased imports", () => {
    const byKey = new Map(plan.map((entry) => [`${entry.source}::${entry.exportName}`, entry]));
    // Same-module factory with no play.
    expect(byKey.get("src/app/(dashboard)/dashboard/cli-tools/[toolId]/ToolDetailClient.stories.jsx::Claude").tags).toEqual([]);
    // Same-module factory spread plus a literal play.
    expect(byKey.get("src/app/(dashboard)/dashboard/cli-tools/[toolId]/ToolDetailClient.stories.jsx::ClaudeLoaded").tags).toContain("play-fn");
    // Inherited from another export in the same module.
    expect(byKey.get("src/app/(dashboard)/dashboard/cli-tools/[toolId]/ToolDetailClient.stories.jsx::IncompleteDiscovery").tags).toContain("play-fn");
    expect(byKey.get("src/app/(dashboard)/dashboard/combos/page.stories.jsx::Retry").tags).toContain("play-fn");
    // Imported factory from a `@/`-aliased module.
    expect(byKey.get("src/app/(dashboard)/dashboard/endpoint/EndpointPageClient.stories.jsx::LoadFailureAndRetry").tags).toContain("play-fn");
    // Story spread from an aliased import of another story file.
    expect(byKey.get("src/shared/ui/v5/routes/SaverSettings.stories.jsx::AllSettings").tags).toContain("play-fn");
    expect(byKey.get("src/shared/ui/v5/routes/MediaRoutes.stories.jsx::Automatic").tags).toEqual([]);
    // Conditional factory: play only when the argument is supplied.
    expect(byKey.get("src/shared/ui/v5/providers/AutoSync.stories.jsx::Enabled").tags).toEqual([]);
    expect(byKey.get("src/shared/ui/v5/providers/AutoSync.stories.jsx::Paused").tags).toContain("play-fn");
    // Function-declaration exports spread to no own play.
    expect(byKey.get("src/shared/ui/components/ProviderLogo.stories.jsx::Grid").tags).toEqual([]);
    expect(byKey.get("src/shared/ui/components/ProviderLogo.stories.jsx::AliasesAndFallback").tags).toEqual([]);
  });

  it("preserves an original story-level tags literal by union", () => {
    const byKey = new Map(plan.map((entry) => [`${entry.source}::${entry.exportName}`, entry]));
    for (const name of ["SuccessToast", "ErrorToast", "WarningToast", "InfoToast"]) {
      const entry = byKey.get(`src/shared/components/layouts/DashboardLayout.stories.jsx::${name}`);
      expect(entry.tags).toEqual(["play-fn"]);
    }
  });

  it("tags the story QA azure-added-0010 failed on", () => {
    const entry = plan.find((candidate) => candidate.storyId === "v5-review-pages-providers-addapikeymodal--azure-fixed-to-pool-save");
    expect(entry).toBeDefined();
    expect(entry.tags).toContain("play-fn");
    const wrapperTags = indexerPlayFnByWrapper().get(entry.wrapper)?.get(entry.exportName) ?? [];
    expect(wrapperTags).toContain("play-fn");
  });

  it("keeps the generated tree in sync with the generator", () => {
    const output = execFileSync(process.execPath, [path.join(root, "scripts/gen-v5-stories.mjs"), "--check"], { cwd: root, encoding: "utf8" });
    expect(output).toContain("V5 stories are up to date.");
  });

  it("throws naming the file and export when play-ness cannot be proven", () => {
    for (const exportName of ["ExternalFactory", "ComputedPlayKey", "UnknownSpread", "LoopAssigned"]) {
      expect(() => resolveReviewTags(unprovableFixture, exportName)).toThrow(new RegExp(`${exportName}.*v5-unprovable-play-fn-fixture\\.jsx`));
    }
    expect(resolveReviewTags(unprovableFixture, "Provable").tags).toEqual(["play-fn"]);
  });

  it("fails closed when a meta play-fn declaration contradicts a play-free export", () => {
    expect(() => resolveReviewTagsForFile(contradictionFixture, ["WithoutPlay"]))
      .toThrow(/v5-meta-play-fn-contradiction-fixture\.jsx:\d+ declares meta tags \["play-fn"\] but export WithoutPlay resolves to no play function\./);
  });
});
