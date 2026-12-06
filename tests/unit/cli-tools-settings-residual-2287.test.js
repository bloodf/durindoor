// Tests for the residual CLI-tool settings routes (#2287).
//
// Every `*-settings` route under `src/app/api/cli-tools` now goes through the shared
// handler in `@/lib/cliTools/settingsRoute` (or the shared multi-file adapter) with the
// declarative descriptor table in `@/lib/cliTools/settingsDescriptors`. The tests below
// prove that: the routes share the handler, the JSONC tolerance lives in one place, and
// GET/POST/DELETE still behave the same for a config inside a temporary directory.
//
// Isolation: `os.homedir()` points at a per-test temp dir and `which <tool>` always fails,
// so a route only ever touches files inside that temp dir.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "fs/promises";
import path from "path";
import os from "os";
import { fileURLToPath } from "url";
import { parse as parseJsonc } from "jsonc-parser";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const cliToolsDir = path.join(repoRoot, "src", "app", "api", "cli-tools");

// The one JSONC tolerance the routes are allowed to carry: a trailing comma before a
// closing brace or bracket.
const INLINE_JSONC_STRIPPER = "/,(\\s*[}\\]])/g";

/** Every route file below `src/app/api/cli-tools`, with its source. */
const readRouteFiles = async () => {
  const entries = await fs.readdir(cliToolsDir, { withFileTypes: true });
  const routes = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const file = path.join(cliToolsDir, entry.name, "route.js");
    try {
      await fs.access(file);
    } catch {
      continue;
    }
    routes.push({ name: entry.name, file, source: await fs.readFile(file, "utf-8") });
  }
  return routes;
};

let tmpHome;

const loadRoute = async (name) => import(`@/app/api/cli-tools/${name}-settings/route.js`);
const post = (route, body) => route.POST({ json: async () => body });
const read = async (res) => ({ status: res.status, body: await res.json() });
const seed = async (rel, content) => {
  const file = path.join(tmpHome, rel);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, content);
  return file;
};
const readFile = (rel) => fs.readFile(path.join(tmpHome, rel), "utf-8");

beforeEach(async () => {
  vi.resetModules();
  tmpHome = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "cli-tools-residual-2287-")));
  vi.doMock("os", async (importOriginal) => {
    const actual = await importOriginal();
    return { ...actual, default: { ...actual, homedir: () => tmpHome }, homedir: () => tmpHome };
  });
  vi.doMock("child_process", () => ({
    exec: (_cmd, opts, cb) => (typeof opts === "function" ? opts : cb)(new Error("not found")),
  }));
  vi.doMock("next/server", () => ({
    NextResponse: { json: (data, init = {}) => ({ status: init.status ?? 200, json: async () => data }) },
  }));
});

afterEach(async () => {
  vi.doUnmock("os");
  vi.doUnmock("child_process");
  vi.doUnmock("next/server");
  vi.resetModules();
  await fs.rm(tmpHome, { recursive: true, force: true });
});

describe("shared handler coverage", () => {
  it("routes every *-settings route through the shared handler", async () => {
    const routes = (await readRouteFiles()).filter((route) => route.name.endsWith("-settings"));
    expect(routes.length).toBeGreaterThanOrEqual(18);

    for (const route of routes) {
      expect(route.source, route.name).toMatch(/@\/lib\/cliTools\/(settingsRoute|multiFileSettingsRoute)/);
    }
  });

  it("declares every *-settings route in the descriptor table", async () => {
    const { CLI_SETTINGS_DESCRIPTORS } = await import("@/lib/cliTools/settingsDescriptors");
    const routes = (await readRouteFiles()).filter((route) => route.name.endsWith("-settings"));

    for (const route of routes) {
      const id = route.name.replace(/-settings$/, "");
      const descriptor = CLI_SETTINGS_DESCRIPTORS[id];
      expect(descriptor, route.name).toBeDefined();
      expect(typeof descriptor.resolvePath, route.name).toBe("function");
      expect(typeof descriptor.format, route.name).toBe("string");
      expect(Array.isArray(descriptor.secretFields), route.name).toBe(true);
    }
  });

  it("keeps the JSONC tolerance in the shared module instead of a per-route copy", async () => {
    for (const route of await readRouteFiles()) {
      expect(route.source, route.name).not.toContain(INLINE_JSONC_STRIPPER);
    }

    const shared = await fs.readFile(path.join(repoRoot, "src", "lib", "cliTools", "jsonc.js"), "utf-8");
    expect(shared).toContain("stripJsoncTrailingCommas");
  });
});

describe("claude-settings", () => {
  it("keeps GET, POST and DELETE unchanged and redacts the token", async () => {
    await seed(".claude/settings.json", JSON.stringify({
      env: { ANTHROPIC_BASE_URL: "http://localhost:20128/v1", ANTHROPIC_AUTH_TOKEN: "sk-secret" },
    }));

    const route = await loadRoute("claude");

    const status = await read(await route.GET());
    expect(status.status).toBe(200);
    expect(status.body.installed).toBe(true);
    expect(status.body.has9Router).toBe(true);
    expect(status.body.settingsPath).toBe(path.join(tmpHome, ".claude", "settings.json"));
    expect(JSON.stringify(status.body)).not.toContain("sk-secret");

    const applied = await read(await post(route, { env: { ANTHROPIC_BASE_URL: "http://localhost:20128" } }));
    expect(applied.status).toBe(200);
    expect(applied.body.success).toBe(true);
    const settings = JSON.parse(await readFile(".claude/settings.json"));
    expect(settings.env.ANTHROPIC_BASE_URL).toBe("http://localhost:20128/v1");

    const reset = await read(await route.DELETE());
    expect(reset.status).toBe(200);
    expect(reset.body.success).toBe(true);
    expect(JSON.parse(await readFile(".claude/settings.json")).env).toBeUndefined();
  });
});

describe("copilot-settings", () => {
  it("keeps GET, POST and DELETE unchanged for the provider list", async () => {
    await seed(".config/Code/User/chatLanguageModels.json", JSON.stringify([
      { name: "DurinDoor", apiKey: "sk-secret", models: [{ id: "cc/model", url: "http://old" }] },
      { name: "Other", apiKey: "sk-other" },
    ]));

    const route = await loadRoute("copilot");

    const status = await read(await route.GET());
    expect(status.status).toBe(200);
    expect(status.body.installed).toBe(true);
    expect(status.body.has9Router).toBe(true);
    expect(status.body.currentModel).toBe("cc/model");
    expect(JSON.stringify(status.body)).not.toContain("sk-secret");

    const applied = await read(await post(route, { baseUrl: "http://localhost:20128", apiKey: "sk-new", models: ["cc/new"] }));
    expect(applied.status).toBe(200);
    const saved = JSON.parse(await readFile(".config/Code/User/chatLanguageModels.json"));
    expect(saved).toHaveLength(2);
    expect(saved[0]).toMatchObject({ name: "DurinDoor", apiKey: "sk-new" });
    expect(saved[0].models[0].id).toBe("cc/new");

    const reset = await read(await route.DELETE());
    expect(reset.status).toBe(200);
    const after = JSON.parse(await readFile(".config/Code/User/chatLanguageModels.json"));
    expect(after.map((entry) => entry.name)).toEqual(["Other"]);
  });
});

describe("droid-settings", () => {
  it("keeps the JSONC comments and the user models while the DurinDoor models come and go", async () => {
    await seed(".factory/settings.json", [
      "{",
      "  // keep this comment",
      '  "customModels": [{ "model": "user-model", "id": "custom:User-0", "index": 0 }]',
      "}",
      "",
    ].join("\n"));

    const route = await loadRoute("droid");

    const status = await read(await route.GET());
    expect(status.status).toBe(200);
    expect(status.body.installed).toBe(true);
    expect(status.body.has9Router).toBe(false);
    expect(status.body.settings.theme).toBeUndefined();

    const applied = await read(await post(route, {
      baseUrl: "http://localhost:20128",
      apiKey: "sk-secret",
      models: ["cc/model"],
    }));
    expect(applied.status).toBe(200);
    const raw = await readFile(".factory/settings.json");
    expect(raw).toContain("// keep this comment");
    const saved = parseJsonc(raw);
    // The applied model becomes the active one and therefore leads the list.
    expect(saved.customModels.map((model) => model.model)).toEqual(["cc/model", "user-model"]);

    const afterApply = await read(await route.GET());
    expect(JSON.stringify(afterApply.body)).not.toContain("sk-secret");
    expect(afterApply.body.settings.customModels.find((model) => model.model === "cc/model").durinDoorManaged).toBe(true);

    const reset = await read(await route.DELETE());
    expect(reset.status).toBe(200);
    expect(parseJsonc(await readFile(".factory/settings.json")).customModels.map((model) => model.model))
      .toEqual(["user-model"]);
  });
});

describe("deepseek-tui-settings", () => {
  it("keeps GET, POST and DELETE unchanged for the TOML config", async () => {
    await seed(".deepseek/config.toml", 'provider = "deepseek"\n[ui]\ntheme = "dark"\n');

    const route = await loadRoute("deepseek-tui");

    const status = await read(await route.GET());
    expect(status.status).toBe(200);
    expect(status.body.installed).toBe(true);
    expect(status.body.has9Router).toBe(false);
    expect(status.body.settings.ui.theme).toBe("dark");

    const applied = await read(await post(route, { baseUrl: "http://localhost:20128", model: "cc/model" }));
    expect(applied.status).toBe(200);
    const saved = await readFile(".deepseek/config.toml");
    expect(saved).toContain('base_url = "http://localhost:20128/v1"');
    expect(saved).toContain("theme = \"dark\"");

    const reset = await read(await route.DELETE());
    expect(reset.status).toBe(200);
    expect(await readFile(".deepseek/config.toml")).toContain('provider = "deepseek"');
  });
});

describe("grok-build-settings", () => {
  it("keeps GET, POST and DELETE unchanged and never returns the api key", async () => {
    await seed(".grok/config.toml", '[models]\ndefault = "grok-build"\n');

    const route = await loadRoute("grok-build");

    const status = await read(await route.GET());
    expect(status.status).toBe(200);
    expect(status.body.installed).toBe(true);
    expect(status.body.has9Router).toBe(false);

    const applied = await read(await post(route, {
      baseUrl: "http://localhost:20128",
      model: "cc/model",
      apiKey: "sk-secret",
    }));
    expect(applied.status).toBe(200);
    expect(applied.body.modelSlot).toBe("9router");
    expect(await readFile(".grok/config.toml")).toContain('api_key = "sk-secret"');

    const afterApply = await read(await route.GET());
    expect(afterApply.body.has9Router).toBe(true);
    expect(JSON.stringify(afterApply.body)).not.toContain("sk-secret");

    const reset = await read(await route.DELETE());
    expect(reset.status).toBe(200);
    const raw = await readFile(".grok/config.toml");
    expect(raw).not.toContain("[model.9router]");
    expect(raw).toContain('[models]\ndefault = "grok-build"');
  });
});
