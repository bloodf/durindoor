import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  extractModelIds,
  extractExtraIds,
  localAudit,
  renderReport,
  comparisonReport,
} from "../../scripts/model-catalog-diff.mjs";

const FORMATS = new Set(["openai", "claude", "gemini", "openai-responses"]);

describe("extractModelIds", () => {
  it("captures model-row id: values and direct array string elements", () => {
    const src = `
      export default {
        id: "demo-provider",
        models: [
          "gpt-5.6-sol",
          { id: "claude-sonnet-5", name: "Claude Sonnet 5", targetFormat: "claude" },
          { id: "gemini-2.5-pro", capabilities: ["vision", "tools"], params: ["temperature"] },
        ],
        serviceKinds: ["llm", "image"],
      };
    `;
    const ids = extractModelIds(src);
    expect(ids.has("gpt-5.6-sol")).toBe(true);
    expect(ids.has("claude-sonnet-5")).toBe(true);
    expect(ids.has("gemini-2.5-pro")).toBe(true);
  });

  it("excludes provider-root id: (not a model) and out-of-array tokens", () => {
    const src = `
      import { foo } from "open-sse/translator/formats.js";
      const baseUrl = "https://api.example.com/v1";
      export default {
        id: "demo-provider",
        alias: "dp",
        format: "openai",
        models: [{ id: "kept-model" }],
      };
    `;
    const ids = extractModelIds(src);
    expect(ids.has("kept-model")).toBe(true);
    expect(ids.has("demo-provider")).toBe(false); // root id: must NOT leak
    expect(ids.has("openai")).toBe(false);         // root format: must NOT leak
    expect([...ids].some((x) => x.includes("translator"))).toBe(false);
    expect([...ids].some((x) => x.includes("api.example.com"))).toBe(false);
  });

  it("does NOT treat nested property strings as model ids", () => {
    const src = `
      models: [
        { id: "real-model", name: "some-display-name", targetFormat: "openai-responses",
          capabilities: ["text2img"], params: ["quality"] }
      ]
    `;
    const ids = extractModelIds(src);
    expect(ids.has("real-model")).toBe(true);
    expect(ids.has("openai-responses")).toBe(false);
    expect(ids.has("text2img")).toBe(false);
    expect(ids.has("quality")).toBe(false);
  });

  it("returns empty set for null/empty source", () => {
    expect(extractModelIds(null).size).toBe(0);
    expect(extractModelIds("").size).toBe(0);
  });
});

describe("extractExtraIds", () => {
  it("captures pricing object keys (ours/upstream pricing.js shape), NOT globs", () => {
    const src = `
      export const MODEL_PRICING = {
        "gpt-5.6-sol": { input: 5.0, output: 30.0 },
        "claude-sonnet-5": { input: 3.0, output: 15.0 },
      };
      export const PATTERN_PRICING = [
        { pattern: "gpt-5.6-*", pricing: { input: 2.5 } },
      ];
    `;
    const ids = extractExtraIds(src, "__pricing__");
    expect(ids.has("gpt-5.6-sol")).toBe(true);
    expect(ids.has("claude-sonnet-5")).toBe(true);
    // glob patterns must NOT be emitted as fake concrete ids
    expect(ids.has("gpt-5.6")).toBe(false);
    expect(ids.has("gpt-5.6-*")).toBe(false);
  });

  it("captures omniroute providerCostData.ts KNOWN_MODEL_PRICING keys", () => {
    const src = `
      export const KNOWN_MODEL_PRICING: Record<string, ModelPricing> = {
        "gpt-4o": { inputCostPer1M: 2.5, outputCostPer1M: 10.0, isFree: false },
        "claude-fable-5": { inputCostPer1M: 15.0, outputCostPer1M: 75.0, isFree: false },
      };
    `;
    const ids = extractExtraIds(src, "__pricing__");
    expect(ids.has("gpt-4o")).toBe(true);
    expect(ids.has("claude-fable-5")).toBe(true);
  });

  it("captures concrete keys incl. uppercase ids, excludes pattern globs", () => {
    const src = `
      const MAP = {
        "MiniMax-M2.1": { input: 0.2 },
        "MiniMax-M3": { input: 0.3 },
        "gpt-4o": { input: 2.5 },
      };
      export const THINKING_LEVELS = [
        { pattern: "*gpt-5.6-sol*", levels: ["none","low","high"] },
      ];
    `;
    const ids = extractExtraIds(src, "__capabilities__");
    expect(ids.has("MiniMax-M2.1")).toBe(true);
    expect(ids.has("MiniMax-M3")).toBe(true);
    expect(ids.has("gpt-4o")).toBe(true);
    expect(ids.has("gpt-5.6-sol")).toBe(false); // pattern, not an id
  });
});

describe("localAudit", () => {
  it("flags duplicate ids within a provider and orphan pricing rows", async () => {
    const registry = [
      { id: "demo", models: [{ id: "m-a" }, { id: "m-a" }, { id: "m-b" }] },
    ];
    const pricing = {
      model: { "m-a": { input: 1 }, "ghost-model": { input: 2 } },
      provider: {},
      pattern: [{ pattern: "never-matches-*", pricing: { input: 1 } }],
    };
    const findings = await localAudit(registry, FORMATS, pricing);
    expect(findings.some((f) => /duplicate model id "m-a"/.test(f))).toBe(true);
    expect(findings.some((f) => /MODEL_PRICING\["ghost-model"\]/.test(f))).toBe(true);
    expect(findings.some((f) => /PATTERN_PRICING "never-matches-\*"/.test(f))).toBe(true);
  });

  it("flags empty/non-string ids and bad targetFormat", async () => {
    const registry = [
      { id: "demo", models: [{ id: "" }, { id: 42 }, { id: "ok", targetFormat: "bogus-format" }] },
    ];
    const findings = await localAudit(registry, FORMATS, { model: {}, provider: {}, pattern: [] });
    expect(findings.some((f) => /empty\/non-string id/.test(f))).toBe(true);
    expect(findings.some((f) => /targetFormat "bogus-format" not in FORMATS/.test(f))).toBe(true);
  });

  it("flags upstreamModelId that resolves to no id in the same provider", async () => {
    const registry = [{ id: "demo", models: [{ id: "child", upstreamModelId: "missing-parent" }] }];
    const findings = await localAudit(registry, FORMATS, { model: {}, provider: {}, pattern: [] });
    expect(findings.some((f) => /upstreamModelId "missing-parent" resolves to no id/.test(f))).toBe(true);
  });

  it("resolves an xhigh preset only when its base is a sibling model", async () => {
    const audit = (models) => localAudit([{ id: "demo", models }], FORMATS, { model: {}, provider: {}, pattern: [] });
    expect(await audit([{ id: "base" }, { id: "variant", upstreamModelId: "base(xhigh)" }])).toEqual([]);
    const findings = await audit([{ id: "variant", upstreamModelId: "missing(xhigh)" }]);
    expect(findings.some((f) => f.includes('upstreamModelId "missing(xhigh)" resolves to no id'))).toBe(true);
  });

  it("accepts only Antigravity Hydrogen's exact XHigh wire-only upstream id", async () => {
    const audit = (provider, id, upstreamModelId) => localAudit(
      [{ id: provider, models: [{ id, upstreamModelId }] }],
      FORMATS,
      { model: {}, provider: {}, pattern: [] }
    );

    expect(await audit("antigravity", "gemini-4-hydrogen-xhigh", "gemini-4-hydrogen-xhigh(xhigh)")).toEqual([]);
    expect(await audit("agy", "gemini-4-hydrogen-xhigh", "gemini-4-hydrogen-xhigh(xhigh)")).toEqual([]);
    for (const [provider, id, upstreamModelId] of [
      ["antigravity", "gemini-4-hydrogen-xhigh", "gemini-4-hydrogen-xhigh(xhig)"],
      ["antigravity", "gemini-4-hydrogen-xhigh", "gemini-4-hydrogen-xhigh(xhigh)-typo"],
      ["other", "gemini-4-hydrogen-xhigh", "gemini-4-hydrogen-xhigh(xhigh)"],
      ["antigravity", "gemini-4-hydrogen-typo", "gemini-4-hydrogen-xhigh(xhigh)"],
    ]) {
      const findings = await audit(provider, id, upstreamModelId);
      expect(findings.some((f) => f.includes(`upstreamModelId "${upstreamModelId}" resolves to no id`))).toBe(true);
    }
  });

  it("accepts Antigravity Neon XHigh and Claude 5.5 Max self-tier wire ids only", async () => {
    const audit = (provider, id, upstreamModelId) => localAudit(
      [{ id: provider, models: [{ id, upstreamModelId }] }],
      FORMATS,
      { model: {}, provider: {}, pattern: [] }
    );

    for (const provider of ["antigravity", "agy"]) {
      expect(await audit(provider, "gemini-4-neon-xhigh", "gemini-4-neon-xhigh(xhigh)")).toEqual([]);
      expect(await audit(provider, "claude-opus-5-5-max", "claude-opus-5-5-max(max)")).toEqual([]);
      expect(await audit(provider, "claude-sonnet-5-5-max", "claude-sonnet-5-5-max(max)")).toEqual([]);
    }
    for (const [provider, id, upstreamModelId] of [
      ["antigravity", "claude-opus-5-5-max", "claude-opus-5-5-max(xhigh)"],
      ["antigravity", "claude-opus-5-5-high", "claude-opus-5-5-high(max)"],
      ["antigravity", "claude-opus-5-5-max", "claude-opus-5-5-typo(max)"],
      ["other", "claude-opus-5-5-max", "claude-opus-5-5-max(max)"],
      ["agy", "gemini-4-neon-xhigh", "gemini-4-neon-xhigh(max)"],
    ]) {
      const findings = await audit(provider, id, upstreamModelId);
      expect(findings.some((f) => f.includes(`upstreamModelId "${upstreamModelId}" resolves to no id`))).toBe(true);
    }
  });

  it("resolves PROVIDER_PRICING keyed by alias (not falsely orphan)", async () => {
    const registry = [{ id: "github", alias: "gh", models: [{ id: "gpt-5.3-codex" }] }];
    const pricing = { model: {}, provider: { gh: { "gpt-5.3-codex": { input: 1 } } }, pattern: [] };
    const findings = await localAudit(registry, FORMATS, pricing);
    expect(findings.some((f) => /PROVIDER_PRICING\.gh/.test(f))).toBe(false);
  });

  it("flags PROVIDER_PRICING override for a model absent from THAT provider", async () => {
    const registry = [
      { id: "github", alias: "gh", models: [{ id: "gpt-5.3-codex" }] },
      { id: "other", models: [{ id: "only-here" }] },
    ];
    const pricing = { model: {}, provider: { gh: { "only-here": { input: 1 } } }, pattern: [] };
    const findings = await localAudit(registry, FORMATS, pricing);
    expect(findings.some((f) => /PROVIDER_PRICING\.gh\["only-here"\] matches no model id in that provider/.test(f))).toBe(true);
  });

  it("flags PROVIDER_PRICING for a provider key with no matching id/alias", async () => {
    const findings = await localAudit(
      [{ id: "demo", models: [{ id: "m" }] }],
      FORMATS,
      { model: {}, provider: { nope: { m: { input: 1 } } }, pattern: [] }
    );
    expect(findings.some((f) => /PROVIDER_PRICING\.nope — provider key matches no registry id\/alias/.test(f))).toBe(true);
  });

  it("clean registry + pricing yields no findings", async () => {
    const registry = [
      { id: "demo", models: [{ id: "m-a", targetFormat: "openai" }, { id: "m-b", upstreamModelId: "m-a" }] },
    ];
    const pricing = {
      model: { "m-a": { input: 1 } },
      provider: {},
      pattern: [{ pattern: "m-*", pricing: { input: 1 } }],
    };
    expect(await localAudit(registry, FORMATS, pricing)).toEqual([]);
  });

  it("allows same id across distinct kinds but flags same id within the same kind", async () => {
    // Gemini shape: a chat id reused for stt is fine; two rows of the same
    // (id, kind) pair are a genuine duplicate and must still be reported.
    const crossKind = [
      {
        id: "gemini",
        models: [
          { id: "gemini-2.5-pro" },
          { id: "gemini-2.5-pro", kind: "stt" },
          { id: "gemini-2.5-flash" },
          { id: "gemini-2.5-flash", kind: "stt" },
        ],
      },
    ];
    expect(
      await localAudit(crossKind, FORMATS, { model: {}, provider: {}, pattern: [] })
    ).toEqual([]);

    const sameKind = [
      {
        id: "gemini",
        models: [
          { id: "gemini-3.1-flash-tts-preview", kind: "tts" },
          { id: "gemini-3.1-flash-tts-preview", kind: "tts" },
        ],
      },
    ];
    const findings = await localAudit(sameKind, FORMATS, { model: {}, provider: {}, pattern: [] });
    expect(
      findings.some((f) => /duplicate model id "gemini-3.1-flash-tts-preview", kind "tts"/.test(f))
    ).toBe(true);
  });
});

describe("allowlist", () => {
  it("skips reviewed orphan findings by default, resurfaces them with strict", async () => {
    // blackbox proxy upstreamModelId is on the reviewed allowlist
    // ("blackbox:claude-fable-5"). Same for one MODEL_PRICING alias.
    const registry = [
      { id: "blackbox", models: [{ id: "claude-fable-5", upstreamModelId: "blackboxai/anthropic/claude-fable-5" }] },
    ];
    const pricing = {
      model: { "claude-opus-4-5-20251101": { input: 1 } },
      provider: {},
      pattern: [],
    };
    const defaultFindings = await localAudit(registry, FORMATS, pricing);
    expect(defaultFindings).toEqual([]);

    const strictFindings = await localAudit(registry, FORMATS, pricing, { strict: true });
    expect(strictFindings.some((f) => /upstreamModelId "blackboxai\/anthropic\/claude-fable-5"/.test(f))).toBe(true);
    expect(strictFindings.some((f) => /MODEL_PRICING\["claude-opus-4-5-20251101"\]/.test(f))).toBe(true);
    expect(strictFindings).toHaveLength(2);
  });

  it("honors a caller-supplied allowlist map and never filters non-allowlisted defects", async () => {
    const registry = [
      { id: "demo", models: [{ id: "m-a", upstreamModelId: "proxy/wire-id" }] },
    ];
    const pricing = {
      model: { "ghost-model": { input: 1 } },
      provider: {},
      pattern: [{ pattern: "never-matches-*", pricing: { input: 1 } }],
    };
    const custom = new Map([
      ["demo:m-a", "proxy upstreamModelId"],
      ["pricing:ghost-model", "priced alias present in upstream"],
      ["pricing-pattern:never-matches-*", "intentional forward glob"],
    ]);
    expect(await localAudit(registry, FORMATS, pricing, { allowlist: custom })).toEqual([]);

    // Empty allowlist (or strict) keeps all three findings.
    const unfiltered = await localAudit(registry, FORMATS, pricing, { allowlist: new Map() });
    expect(unfiltered).toHaveLength(3);
    expect(await localAudit(registry, FORMATS, pricing, { allowlist: custom, strict: true })).toHaveLength(3);
  });
});

describe("renderReport", () => {
  const ours = new Map([
    ["codex", new Set(["gpt-5.5", "gpt-5.4"])],
    ["github", new Set(["claude-sonnet-5"])],
  ]);
  const upstream = new Map([
    ["codex", new Set(["gpt-5.5", "gpt-5.6-sol"])],
  ]);
  const omniroute = new Map([
    ["github", new Set(["claude-sonnet-5", "claude-fable-5"])],
  ]);
  const shas = {
    ours: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    upstream: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
    omniroute: "cccccccccccccccccccccccccccccccccccccccc",
  };
  const refs = { upstream: "upstream/master", omniroute: "omniroute/main" };

  it("pins exact SHAs in the header", () => {
    const { markdown } = renderReport({ ours, upstream, omniroute, shas, refs });
    expect(markdown).toMatch(/ours \(HEAD\): `a{40}`/);
    expect(markdown).toMatch(/upstream \(upstream\/master\): `b{40}`/);
    expect(markdown).toMatch(/omniroute \(omniroute\/main\): `c{40}`/);
  });

  it("emits expected per-provider rows with ✓/✗", () => {
    const { markdown } = renderReport({ ours, upstream, omniroute, shas, refs });
    expect(markdown).toMatch(/\| `gpt-5.6-sol` \| ✗ \| ✓ \| ✗ \|/);     // upstream-only (omniroute supplied, codex absent → ✗)
    expect(markdown).toMatch(/\| `claude-fable-5` \| ✗ \| ✗ \| ✓ \|/);  // omniroute-only (upstream supplied, github absent → ✗)
    expect(markdown).toMatch(/\| `claude-sonnet-5` \| ✓ \| ✗ \| ✓ \|/); // ours + omniroute
    expect(markdown).toMatch(/\| `gpt-5.5` \| ✓ \| ✓ \| ✗ \|/);         // ours + upstream
  });

  it("collects missing-here entries present upstream/omniroute but absent in ours", () => {
    const { missingHere } = renderReport({ ours, upstream, omniroute, shas, refs });
    expect(missingHere).toEqual(
      expect.arrayContaining([
        { provider: "codex", id: "gpt-5.6-sol" },
        { provider: "github", id: "claude-fable-5" },
      ])
    );
    expect(missingHere).not.toEqual(expect.arrayContaining([{ provider: "codex", id: "gpt-5.5" }]));
  });

  it("no-foreign-refs run shows em-dashes and empty missing-here", () => {
    const { markdown, missingHere } = renderReport({ ours, shas: { ours: shas.ours } });
    expect(markdown).toMatch(/\| `gpt-5.5` \| ✓ \| — \| — \|/);
    expect(missingHere).toEqual([]);
    expect(markdown).toMatch(/None — or no comparison refs supplied\./);
  });
});

describe("comparisonReport", () => {
  it("errors cleanly when a comparison ref is missing", async () => {
    await expect(comparisonReport("definitely-not-a-ref-xyz", null)).rejects.toThrow(/ref not found/);
  });

  // The live-tree path spawns Git and extracts the full provider catalog. It is
  // normally fast in isolation but can slow sharply while the complete suite
  // is saturating workers, so keep a bounded 30 s integration budget.
  it("renders pinned HEAD SHA and table header against the live tree", async () => {
    const md = await comparisonReport(null, null);
    expect(md).toMatch(/# Model Catalog Report/);
    expect(md).toMatch(/ours \(HEAD\): `[0-9a-f]{40}`/);
    expect(md).toMatch(/\| model id \| ours \| upstream \| omniroute \|/);
    expect(md).toContain("| `gpt-5.6-sol` | ✓ | — | — |");
    expect(md).not.toContain("not-a-committed-model");
  }, 30_000);
});

// These committed fixtures exercise the real report in a private repository.
// Every provider and extra bucket has a unique positive row, so losing any input
// fails even when another provider still contains a commonly repeated model id.
describe("committed catalog reader controls", () => {
  function fixture({ large = false } = {}) {
    const root = mkdtempSync(join(tmpdir(), "catalog-reader-"));
    const repo = fileURLToPath(new URL("../../", import.meta.url));
    const env = {
      PATH: process.env.PATH,
      HOME: root,
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_AUTHOR_NAME: "Catalog fixture",
      GIT_AUTHOR_EMAIL: "fixture@example.invalid",
      GIT_COMMITTER_NAME: "Catalog fixture",
      GIT_COMMITTER_EMAIL: "fixture@example.invalid",
    };
    const write = (path, text) => {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), text);
    };
    const git = (...args) => execFileSync("git", args, { cwd: root, env, encoding: "utf8" });
    for (const path of [
      "scripts/model-catalog-diff.mjs",
      "scripts/lib/is-main-module.mjs",
      "src/shared/utils/typeChecks.js",
      "open-sse/config/catalogAllowlist.js",
    ]) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      copyFileSync(join(repo, path), join(root, path));
    }
    write("package.json", '{"type":"module"}');
    const count = large ? 76 : 3;
    for (let i = 0; i < count; i++) {
      // Multibyte content in the first blob must not shift the following header.
      let text = `// café 🐉\nexport default { models: [{ id: "fixture-model-${i}" }] };\n`;
      if (large) text += `/*${"x".repeat(900_000 - Buffer.byteLength(text) - 4)}*/`;
      write(`open-sse/providers/registry/fixture-${String(i).padStart(2, "0")}.js`, text);
    }
    write("open-sse/providers/registry/empty.js", "");
    write("open-sse/providers/pricing.js", 'export const MODEL_PRICING = {\n  "fixture-price-only": { input: 1 },\n};');
    write("open-sse/providers/capabilities.js", 'export const CAPABILITIES = {\n  "fixture-capability-only": {},\n};');
    write("open-sse/providers/thinkingLevels.js", 'export const LEVELS = {\n  "fixture-thinking-only": {},\n};');
    git("init", "--quiet");
    git("add", ".");
    git("commit", "--quiet", "-m", "test: committed catalog fixture");
    const sha = git("rev-parse", "HEAD").trim();

    // Reference output uses the pre-batch committed per-file reader, including
    // its per-file catch/null semantics, rather than a second batch decoder.
    const source = readFileSync(join(root, "scripts/model-catalog-diff.mjs"), "utf8");
    const start = source.indexOf("function showFiles(");
    const end = source.indexOf("// ── local audit", start);
    assert.ok(start >= 0 && end > start);
    write("scripts/catalog-old-reader.mjs", source.slice(0, start) +
      "function showFiles(ref, paths) { return new Map(paths.map((path) => [path, showFile(ref, path)])); }\n\n" +
      source.slice(end));
    const report = (old = false, reportEnv = env) => execFileSync(process.execPath, [
      "--input-type=module", "-e",
      `import { comparisonReport } from "./scripts/${old ? "catalog-old-reader" : "model-catalog-diff"}.mjs"; process.stdout.write(await comparisonReport(null, null));`,
    ], { cwd: root, env: reportEnv, encoding: "utf8", timeout: 20_000 });
    const verify = (markdown) => {
      assert.ok(markdown.includes(`ours (HEAD): \`${sha}\``));
      for (let i = 0; i < count; i++) {
        assert.ok(markdown.includes(`## fixture-${String(i).padStart(2, "0")}\n`));
        assert.ok(markdown.includes(`| \`fixture-model-${i}\` | ✓ | — | — |`));
      }
      for (const [bucket, id] of [
        ["__pricing__", "fixture-price-only"],
        ["__capabilities__", "fixture-capability-only"],
        ["__thinking-levels__", "fixture-thinking-only"],
      ]) {
        assert.ok(markdown.includes(`## ${bucket}\n`));
        assert.ok(markdown.includes(`| \`${id}\` | ✓ | — | — |`));
      }
      assert.ok(!markdown.includes("## empty\n"));
    };
    return { root, env, write, git, report, verify };
  }

  it("preserves every committed row, Unicode framing and output after a real working-tree edit", () => {
    const f = fixture();
    try {
      const expected = f.report(true);
      f.verify(expected);
      assert.equal(f.report(), expected);
      // Replace an actually present committed row. Reading the working tree
      // would both lose this positive row and introduce the changed row.
      f.write("open-sse/providers/registry/fixture-00.js",
        'export default { models: [{ id: "working-tree-replacement" }] };');
      f.write("open-sse/providers/pricing.js",
        'export const MODEL_PRICING = {\n "working-tree-price": {},\n};');
      assert.match(f.git("diff", "--name-only"), /fixture-00\.js/);
      assert.equal(f.report(), expected);
    } finally {
      rmSync(f.root, { recursive: true, force: true });
    }
  }, 30_000);

  it("keeps individually readable entries when the real batch exceeds 64 MiB", () => {
    const f = fixture({ large: true });
    try {
      // 76 * 900000 = 68400000 bytes, before Git framing or the extra sources.
      // This is an aggregate stress fixture, not the ordinary catalog size.
      assert.throws(() => execFileSync("git", ["cat-file", "--batch"], {
        cwd: f.root, env: f.env,
        input: Array.from({ length: 76 }, (_, i) =>
          `HEAD:open-sse/providers/registry/fixture-${String(i).padStart(2, "0")}.js\n`).join(""),
        maxBuffer: 64 * 1024 * 1024,
        timeout: 20_000,
      }), (error) => error.code === "ENOBUFS");
      const expected = f.report(true);
      f.verify(expected);
      assert.equal(f.report(), expected);
    } finally {
      rmSync(f.root, { recursive: true, force: true });
    }
  }, 30_000);

  it("falls back on Git failure and skips an unreadable committed extra source", () => {
    const f = fixture();
    try {
      const realGit = execFileSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).trim();
      // Only this fixture's child processes use the fault-injecting Git wrapper.
      const bin = join(f.root, "bin");
      mkdirSync(bin);
      writeFileSync(join(bin, "git"), `#!${process.execPath}
import { spawnSync } from "node:child_process";
const args = process.argv.slice(2);
if (args[0] === "cat-file" || (args[0] === "show" && args[1].endsWith(":open-sse/providers/pricing.js"))) process.exit(1);
const result = spawnSync(${JSON.stringify(realGit)}, args, { stdio: "inherit" });
process.exit(result.status ?? 1);
`, { mode: 0o755 });
      const env = { ...f.env, PATH: `${bin}:${f.env.PATH}` };
      const expected = f.report(true, env);
      assert.ok(expected.includes("| `fixture-model-0` | ✓ | — | — |"));
      assert.ok(expected.includes("| `fixture-capability-only` | ✓ | — | — |"));
      assert.ok(expected.includes("| `fixture-thinking-only` | ✓ | — | — |"));
      assert.ok(!expected.includes("fixture-price-only"));
      assert.equal(f.report(false, env), expected);
    } finally {
      rmSync(f.root, { recursive: true, force: true });
    }
  }, 30_000);
});
