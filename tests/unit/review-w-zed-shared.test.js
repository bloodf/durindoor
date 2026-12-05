/**
 * Boundary guard for the open-sse shared auth layer.
 *
 * The shared layer carries provider credential helpers that have to keep
 * working outside the gateway egress stack, so it may not depend on gateway
 * runtime services, transport handlers, the dashboard app or its DB layer.
 *
 * Exactly one gateway-relative import stays allowed: the canonical pure type
 * predicate helper `open-sse/utils/typeChecks.js`. The exemption is granted
 * per module - not per directory and not per offending file - and it only
 * holds while that helper stays a pure leaf whose predicates the shared layer
 * binds by identity. Each of those properties is re-checked on every run.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, relative, resolve, sep } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchZedAuthenticatedUser } from "../../open-sse/shared/zedHostedAuth.js";

const root = resolve(import.meta.dirname, "../..");
const sharedDir = resolve(root, "open-sse/shared");
const canonicalTypeChecksPath = resolve(root, "open-sse/utils/typeChecks.js");

// Gateway runtime areas the shared layer must never reach into: `open-sse/utils`
// holds the transport, credential and session helpers, `open-sse/handlers` the
// HTTP transport, `open-sse/services` the provider services and `src` the
// dashboard app together with its DB layer (`src/lib/db`).
//
// `open-sse/providers` stays reachable on purpose: `open-sse/config/` is the
// curated re-export surface the shared layer is meant to use, and the
// transitive check below keeps whatever arrives through it free of runtime
// primitives.
const gatewayRuntimeRoots = [
  resolve(root, "open-sse/utils"),
  resolve(root, "open-sse/handlers"),
  resolve(root, "open-sse/services"),
  resolve(root, "src"),
];

// Runtime primitives a shared-layer dependency must not pull in: network
// transport, filesystem access, process spawning and the database layer.
const runtimePrimitivePatterns = [
  { name: "node runtime primitive", pattern: /\bnode:(?:fs|fs\/promises|net|http|https|http2|child_process|tls|dgram|worker_threads|sqlite|sqlite3)\b/ },
  { name: "outbound fetch", pattern: /\bfetch\s*\(/ },
  { name: "global fetch fallback", pattern: /\bglobalThis\.fetch\b/ },
];

const databasePathPattern = /(^|\/)db(\/|$)/;

// Import statements only: a leading `import`/`export` keeps prose in comments
// from being read as a dependency edge.
const importPatterns = [
  /^[ \t]*import\s+[^;]*?\bfrom\s*["']([^"']+)["']/gm,
  /^[ \t]*export\s+[^;]*?\bfrom\s*["']([^"']+)["']/gm,
  /^[ \t]*import\s*["']([^"']+)["']/gm,
  /\brequire\(\s*["']([^"']+)["']\s*\)/g,
];

function importSpecifiers(source) {
  const specifiers = new Set();
  for (const pattern of importPatterns) {
    for (const match of source.matchAll(pattern)) specifiers.add(match[1]);
  }
  return [...specifiers];
}

function isJavaScript(file) {
  return /\.(?:js|mjs|cjs)$/.test(file);
}

function resolveImport(fromFile, specifier) {
  const target = resolve(dirname(fromFile), specifier);
  if (existsSync(target) && statSync(target).isDirectory()) return resolve(target, "index.js");
  return target;
}

function isGatewayRuntime(target) {
  return gatewayRuntimeRoots.some((dir) => target === dir || target.startsWith(`${dir}${sep}`));
}

/** "external" for packages and node builtins, otherwise allowed or banned. */
function sharedImportVerdict(fromFile, specifier) {
  if (!specifier.startsWith(".")) return "external";
  const target = resolveImport(fromFile, specifier);
  if (!isGatewayRuntime(target)) return "allowed";
  return target === canonicalTypeChecksPath ? "allowed" : "banned";
}

function sharedLayerFiles() {
  return readdirSync(sharedDir)
    .filter((name) => name.endsWith(".js"))
    .sort()
    .map((name) => resolve(sharedDir, name));
}

/** Every module reachable from `entry` through relative imports. */
function transitiveClosure(entry) {
  const seen = new Set();
  const queue = [entry];
  while (queue.length > 0) {
    const file = queue.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    if (!isJavaScript(file) || !existsSync(file)) continue;
    for (const specifier of importSpecifiers(readFileSync(file, "utf8"))) {
      if (!specifier.startsWith(".")) continue;
      queue.push(resolveImport(file, specifier));
    }
  }
  return seen;
}

/** Predicate bindings the shared layer takes from the canonical helper. */
function typeCheckBindings() {
  const bindings = new Map();
  for (const file of sharedLayerFiles()) {
    const source = readFileSync(file, "utf8");
    for (const match of source.matchAll(/import\s*\{([^}]*)\}\s*from\s*["']([^"']+)["']/g)) {
      if (resolveImport(file, match[2]) !== canonicalTypeChecksPath) continue;
      const names = match[1].split(",").map((name) => name.trim()).filter(Boolean);
      bindings.set(file, [...(bindings.get(file) ?? []), ...names]);
    }
  }
  return bindings;
}

function declaresTopLevel(source, name) {
  return new RegExp(`^(?:export\\s+)?(?:async\\s+)?(?:function\\*?|const|let|var|class)\\s+${name}\\b`, "m")
    .test(source);
}

/**
 * One probe per shared module that takes predicates from the canonical helper.
 * The probe exercises the predicates the module imports, so a spy on the
 * canonical module proves the shared module calls the canonical function and
 * not a look-alike of its own.
 */
const sharedPredicateProbes = [
  {
    file: "awsCredentials.js",
    predicates: ["isObject", "isString"],
    run: (module) => module.detectBedrockCredentialMode({ providerSpecificData: { accessKeyId: "AKIAEXAMPLE" } }),
  },
  {
    file: "clineAuth.js",
    predicates: ["isString"],
    run: (module) => module.getClineAccessToken("synthetic-token"),
  },
  {
    file: "codexAccountId.js",
    predicates: ["isString"],
    run: (module) => module.resolveCodexAccountId({ workspaceId: "workspace-id" }),
  },
  {
    file: "codexQuotaWindow.js",
    predicates: ["isNumber", "isObject", "isString"],
    run: (module) => {
      module.classifyCodexQuotaWindow({ limit_window_seconds: "604800" }, "primary");
      module.codexBillingQuotaCode({ error: { code: "insufficient_quota" } });
    },
  },
  {
    file: "codexSparkRateLimit.js",
    predicates: ["isObject", "isString"],
    run: (module) => module.resolveCodexSparkRateLimit({
      additional_rate_limits: [{ limit_name: "gpt-5.3-codex-spark" }],
    }),
  },
  {
    file: "context7LibraryId.js",
    predicates: ["isString"],
    run: (module) => module.isValidContext7LibraryId("/owner/repo"),
  },
  {
    file: "firecrawlConfig.js",
    predicates: ["isObject", "isString"],
    run: (module) => {
      module.validateFirecrawlHeaders({ "X-Custom": "value" });
      module.validateFirecrawlApiKey("synthetic-key");
    },
  },
  {
    file: "gitlabDirectAccess.js",
    predicates: ["isNumber", "isRecord", "isString"],
    run: (module) => module.parseGitLabDirectAccess({
      token: "synthetic-token",
      base_url: "https://gateway.example.test",
      expires_at: 1893456000,
      headers: { "x-gitlab-model": "value" },
    }, "https://gitlab.example.test"),
  },
  {
    file: "kimiIdentity.js",
    predicates: ["isString"],
    run: (module) => module.deriveKimiDeviceIdFromRefreshToken("synthetic-refresh-token"),
  },
  {
    file: "zedHostedAuth.js",
    predicates: ["isFunction", "isObject", "isString"],
    run: async (module) => {
      const fetch = vi.fn(async () => new Response(JSON.stringify({ id: "zed-user" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }));
      await module.fetchZedAuthenticatedUser(
        { accessToken: "synthetic-token", providerSpecificData: { userId: "zed-user" } },
        { fetch },
      );
      module.mapZedModel({ id: { id: "zed-model" } });
    },
  },
];

// Literal specifiers: a computed specifier cannot be resolved by the bundler.
const sharedModuleLoaders = {
  "awsCredentials.js": () => import("../../open-sse/shared/awsCredentials.js"),
  "clineAuth.js": () => import("../../open-sse/shared/clineAuth.js"),
  "codexAccountId.js": () => import("../../open-sse/shared/codexAccountId.js"),
  "codexQuotaWindow.js": () => import("../../open-sse/shared/codexQuotaWindow.js"),
  "codexSparkRateLimit.js": () => import("../../open-sse/shared/codexSparkRateLimit.js"),
  "context7LibraryId.js": () => import("../../open-sse/shared/context7LibraryId.js"),
  "firecrawlConfig.js": () => import("../../open-sse/shared/firecrawlConfig.js"),
  "gitlabDirectAccess.js": () => import("../../open-sse/shared/gitlabDirectAccess.js"),
  "kimiIdentity.js": () => import("../../open-sse/shared/kimiIdentity.js"),
  "zedHostedAuth.js": () => import("../../open-sse/shared/zedHostedAuth.js"),
};

describe("Zed shared auth layer", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("does not import gateway utilities or services", () => {
    const offenders = [];
    for (const file of sharedLayerFiles()) {
      const source = readFileSync(file, "utf8");
      for (const specifier of importSpecifiers(source)) {
        if (sharedImportVerdict(file, specifier) !== "banned") continue;
        offenders.push(`${relative(root, file)} -> ${specifier}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("allows only the audited type helper and rejects look-alike gateway imports", () => {
    const probe = resolve(sharedDir, "probe.js");
    const verdict = (specifier) => sharedImportVerdict(probe, specifier);

    // The audited pure helper is the single gateway-relative import allowed.
    expect(verdict("../utils/typeChecks.js")).toBe("allowed");
    // Not a directory allowance: the rest of the gateway utilities stay banned.
    expect(verdict("../utils/typeChecks.cjs")).toBe("banned");
    expect(verdict("../utils/typeChecksExtra.js")).toBe("banned");
    expect(verdict("../utils/proxyFetch.js")).toBe("banned");
    expect(verdict("../services/accountFallback.js")).toBe("banned");
    expect(verdict("../handlers/chatCore.js")).toBe("banned");
    expect(verdict("../../src/lib/db/index.js")).toBe("banned");
    // Pure configuration and external packages remain usable.
    expect(verdict("../config/kiroClient.js")).toBe("allowed");
    expect(verdict("node:crypto")).toBe("external");
  });

  it("keeps the audited type helper a pure leaf without gateway runtime dependencies", () => {
    const source = readFileSync(canonicalTypeChecksPath, "utf8");

    // A pure leaf: the helper reaches for nothing at all.
    expect(importSpecifiers(source)).toEqual([]);

    // Transitive purity: no module reachable from the helper may sit in the
    // gateway runtime, the app or its DB layer.
    const runtime = [...transitiveClosure(canonicalTypeChecksPath)]
      .filter((file) => file !== canonicalTypeChecksPath && isGatewayRuntime(file));
    expect(runtime).toEqual([]);
  });

  it("keeps the shared layer's dependencies free of transport, filesystem and database primitives", () => {
    const sharedPrefix = `${sharedDir}${sep}`;
    const dependencies = new Set();
    for (const file of sharedLayerFiles()) {
      for (const dependency of transitiveClosure(file)) {
        if (dependency.startsWith(sharedPrefix)) continue;
        dependencies.add(dependency);
      }
    }

    const offenders = [];
    for (const dependency of [...dependencies].sort()) {
      if (!isJavaScript(dependency)) continue;
      const dependencyPath = relative(root, dependency);
      if (dependency.startsWith(`${resolve(root, "src")}${sep}`)) {
        offenders.push(`${dependencyPath} reaches into the app`);
        continue;
      }
      if (databasePathPattern.test(dependencyPath)) {
        offenders.push(`${dependencyPath} reaches into the database layer`);
        continue;
      }
      const source = readFileSync(dependency, "utf8");
      for (const { name, pattern } of runtimePrimitivePatterns) {
        if (!pattern.test(source)) continue;
        offenders.push(`${dependencyPath} pulls in a ${name}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("binds the canonical type predicates by identity", async () => {
    const canonical = await import("../../open-sse/utils/typeChecks.js");
    const bindings = typeCheckBindings();

    expect(bindings.size).toBeGreaterThan(0);
    for (const [file, names] of bindings) {
      const source = readFileSync(file, "utf8");
      for (const name of names) {
        expect(typeof canonical[name], `${relative(root, file)} binds unknown predicate ${name}`).toBe("function");
        expect(
          declaresTopLevel(source, name),
          `${relative(root, file)} shadows the canonical predicate ${name}`,
        ).toBe(false);
      }
    }

    // Every module that takes the exemption is probed, so a new shared module
    // cannot join the exemption without an identity probe of its own.
    expect([...bindings.keys()].map((file) => basename(file)).sort())
      .toEqual(sharedPredicateProbes.map((probe) => probe.file).sort());

    for (const probe of sharedPredicateProbes) {
      const spies = probe.predicates.map((name) => [name, vi.spyOn(canonical, name)]);
      const module = await sharedModuleLoaders[probe.file]();
      await probe.run(module);
      for (const [name, spy] of spies) {
        expect(spy, `${probe.file} must call the canonical ${name}`).toHaveBeenCalled();
      }
    }
  });

  it("uses an injected fetch transport", async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ id: "zed-user" }), {
      status: 200,
      headers: { "content-type": "application/json" },
    }));
    const result = await fetchZedAuthenticatedUser(
      { accessToken: "synthetic-token", providerSpecificData: { userId: "zed-user" } },
      { fetch }
    );
    expect(result).toEqual({ id: "zed-user" });
    expect(fetch).toHaveBeenCalledOnce();
    expect(fetch.mock.calls[0][0]).toBe("https://cloud.zed.dev/client/users/me");
  });
});
