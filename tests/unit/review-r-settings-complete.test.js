import { describe, expect, it, vi } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { resolve, relative } from "node:path";
import { parseExpression } from "@babel/parser";
import { SETTINGS_SCHEMA, validateSettingsPatch } from "../../src/lib/settings/settingsSchema.js";

const mocks = vi.hoisted(() => ({ updateSettings: vi.fn(), getSettings: vi.fn() }));
vi.mock("@/lib/localDb", () => ({ getSettings: mocks.getSettings, updateSettings: mocks.updateSettings }));
vi.mock("@/lib/network/outboundProxy", () => ({ applyOutboundProxyEnv: vi.fn() }));
vi.mock("open-sse/services/combo.js", () => ({ resetComboRotation: vi.fn(), resetComboScoring: vi.fn() }));
vi.mock("@/lib/settings/settingsPatchAuth", async (importOriginal) => ({
  ...await importOriginal(), canModifySecurityCriticalSettings: vi.fn(async () => true),
}));
import { PATCH } from "../../src/app/api/settings/route.js";

const root = resolve(import.meta.dirname, "../..");
// These names refer to external tool configs, API responses, filenames, or derived GET fields.
const allowlist = {
  agents: "OpenClaw configuration", attemptedAt: "quota response metadata", data: "HTTP response data",
  debug: "third-party configuration", env: "third-party configuration", excerpt_settings: "search request settings",
  id: "third-party configuration", json: "settings.json filename", location: "search request settings",
  model: "third-party configuration", models: "OpenClaw configuration", ok: "HTTP response status",
  openAiBaseUrl: "third-party configuration", openAiModelId: "third-party configuration",
  organization_id: "Claude usage response", organization_name: "Claude usage response", plan: "Claude usage response",
  secrets: "masking example", source_policy: "search request settings", stream: "third-party configuration",
  usage: "third-party configuration", customModels: "Droid configuration", hasPassword: "derived GET field",
  mfaBackupCodesRemaining: "derived GET field", oidcConfigured: "derived GET field", error: "HTTP error response",
  // deepseekStatus.settings.providers.openai -- confbox [providers.openai] TOML
  // from the DeepSeek TUI status endpoint (DeepSeekTuiToolCard.js:58).
  providers: "DeepSeek TUI status configuration",
  // The "@/lib/entra/settings.js" module specifier, not a settings-row read.
  js: "settings.js module specifier",
  // createMultiFileSettingsRoute(...) adapter methods over the external Cline /
  // Kilo Code config files (cline-settings/route.js:39, kilo-settings/route.js:39).
  readFile: "CLI-tool multi-file settings adapter",
  writeFiles: "CLI-tool multi-file settings adapter",
  // A local `readConfig(config)` result in entraPrincipalsRepo.js:101, not the
  // settings row; groupMappings is a nested entraInference field parseEntraConfig owns.
  groupMappings: "parsed Entra config (readConfig)",
};
function files(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = resolve(dir, entry.name);
    return entry.isDirectory() ? files(path) : /\.[cm]?[jt]sx?$/.test(entry.name) ? [path] : [];
  });
}

// Parse literal payloads so every top-level key is checked, including shorthand keys.
function literalKeys(source, start) {
  let depth = 0;
  let quote = null;
  for (let i = start; i < source.length; i++) {
    const char = source[i];
    if (quote) {
      if (char === "\\") i++;
      else if (char === quote) quote = null;
    } else if (char === "\"" || char === "'" || char === "`") quote = char;
    else if (char === "{") depth++;
    else if (char === "}" && --depth === 0) {
      try {
        return parseExpression(source.slice(start, i + 1)).properties
          .filter((property) => property.type === "ObjectProperty" && !property.computed)
          .map((property) => property.key.name ?? property.key.value);
      } catch (error) { throw new Error(`Cannot parse settings payload: ${error.message}`); }
    }
  }
  return [];
}

describe("settings schema coverage", () => {
  it("covers static settings reads and literal API patch bodies", () => {
    const missing = [];
    for (const path of ["src", "open-sse", "cli/src"].flatMap((dir) => files(resolve(root, dir)))) {
      const source = readFileSync(path, "utf8");
      const keys = [...source.matchAll(/\bsettings(?:Data)?\??\.([A-Za-z_$][\w$]*)/g)].map((m) => m[1]);
      for (const match of source.matchAll(/(?:const|let)\s*(\{[^{}]*\})\s*=\s*(?:await\s+)?getSettings(?:Sync)?\s*\(/g)) {
        keys.push(...literalKeys(match[1], 0));
      }
      const payloads = /(?:fetch|requestJSON)\(\s*["']\/api\/settings["'][\s\S]{0,300}?method:\s*["'](?:PATCH|POST)["'][\s\S]{0,300}?JSON\.stringify\(\s*(?=\{)|\b(?:patchSettings|updateSettings)\(\s*(?=\{)/g;
      for (const match of source.matchAll(payloads)) keys.push(...literalKeys(source, match.index + match[0].length));
      for (const key of keys) if (!Object.hasOwn(SETTINGS_SCHEMA, key) && !Object.hasOwn(allowlist, key)) missing.push(`${relative(root, path)}: ${key}`);
    }
    expect(missing).toEqual([]);
  });
  it("accepts the Claude naming toggle and provider thinking map", async () => {
    expect(validateSettingsPatch({ ccFilterNaming: true, providerThinking: { openai: { mode: "off" } } })).toEqual([]);
    expect(validateSettingsPatch({ ccFilterNaming: "true", providerThinking: [] })).toEqual(["ccFilterNaming", "providerThinking"]);
    mocks.getSettings.mockResolvedValue({});
    mocks.updateSettings.mockImplementation(async (patch) => patch);
    for (const patch of [{ ccFilterNaming: true }, { providerThinking: { openai: { mode: "off" } } }]) {
      const response = await PATCH(new Request("http://localhost/api/settings", {
        method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(patch),
      }));
      expect(response.status).toBe(200);
      expect(mocks.updateSettings).toHaveBeenCalledWith(expect.objectContaining(patch));
    }
  });
  it("registers Entra inference without opening a generic write path", async () => {
    // Coverage registration only: the declared type documents the stored shape,
    // and the authority lists stay exactly as pinned (no secret, auth-critical,
    // scoped or redaction flag is added for this key).
    expect(SETTINGS_SCHEMA.entraInference).toEqual({
      type: "object", default: undefined, secret: false, authCritical: false,
      scoped: false, redactOnGet: false, merge: null,
    });
    // #1113: the gated /api/auth/entra-settings route owns this key, so every
    // value -- well-formed or not -- stays invalid on the mass-assignment path.
    for (const entraInference of [{ enabled: false }, { enabled: true, tenantId: "11111111-1111-1111-1111-111111111111", groupMappings: [] }, [], "enabled", 1, null, true]) {
      expect(validateSettingsPatch({ entraInference })).toEqual(["entraInference"]);
    }
    // The mock grants auth-critical rights, so this proves the refusal is the
    // schema guard itself and not merely a stripped auth-critical key.
    mocks.getSettings.mockResolvedValue({});
    mocks.updateSettings.mockClear();
    const response = await PATCH(new Request("http://localhost/api/settings", {
      method: "PATCH", headers: { "content-type": "application/json" },
      body: JSON.stringify({
        entraInference: { enabled: true, tenantId: "11111111-1111-1111-1111-111111111111", groupMappings: [] },
        ccFilterNaming: true,
      }),
    }));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Invalid settings", keys: ["entraInference"] });
    expect(mocks.updateSettings).not.toHaveBeenCalled();
  });
});
