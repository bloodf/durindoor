"use server";

/**
 * Codex settings route.
 *
 * `~/.codex/config.toml` points Codex at a model provider, `auth.json` holds the key and
 * `.durindoor-backup.json` remembers the values DurinDoor replaced, so a reset can give the
 * user's own model and provider back. The generated model catalog is best-effort: a failure
 * there is a warning, not a failed apply.
 *
 * The three files are written as one transaction: a failure restores the earlier bytes.
 */

import fs from "fs/promises";
import path from "path";
import { parseTOML, stringifyTOML } from "confbox";
import { migrateCodexFeatureFlags } from "@/shared/utils/codexConfig";
import { isRecord } from "../../../../shared/utils/typeChecks.js";
import { assertWriterOwnsTarget, readExistingConfig, writeConfigAtomic } from "@/lib/cliTools/readExistingConfig";
import { createFileTransaction } from "@/lib/cliTools/fileTransaction";
import { buildCodexModelCatalog, loadBundledCodexCatalog } from "@/lib/cliTools/codexModelCatalog";
import { parseContextWindow, applyCatalogContext } from "@/lib/cliTools/codexContext";
import { redactSecrets } from "@/shared/utils/secretRedaction";
import { createSettingsRoute } from "@/lib/cliTools/settingsRoute";
import { CLI_SETTINGS_DESCRIPTORS, CODEX_SETTINGS_PATHS } from "@/lib/cliTools/settingsDescriptors";

const descriptor = CLI_SETTINGS_DESCRIPTORS.codex;

const PROVIDER_ID = "9router";

const captureField = (obj, key) =>
  isRecord(obj) && Object.hasOwn(obj, key)
    ? { had: true, value: obj[key] }
    : { had: false };

const restoreField = (obj, key, backupEntry) => {
  if (backupEntry?.had) {
    obj[key] = backupEntry.value;
  } else {
    delete obj[key];
  }
};

// Flatten confbox-parsed TOML into a writable object, preserving nested tables
const parsedToWritable = (obj) => obj ?? {};

const redactCodexTokens = (value) => {
  if (Array.isArray(value)) return value.map(redactCodexTokens);
  if (!value || !isRecord(value)) return value;
  return Object.fromEntries(Object.entries(value).map(([key, child]) => [
    key,
    /token$/i.test(key) && child != null && child !== ""
      ? "[REDACTED]"
      : redactCodexTokens(child),
  ]));
};

/**
 * Parse a config that must remain a keyed object when merged and serialized.
 * Arrays, primitives, and null are valid JSON values but invalid Codex auth/config shapes.
 */
const parseConfigObject = (raw, parse) => {
  const parsed = parse(raw);
  if (!isRecord(parsed)) {
    throw new Error("expected an object");
  }
  return parsed;
};

// Set a nested key from a flat dotted path, creating intermediate objects as needed
const setNestedSection = (obj, dottedKey, value) => {
  const keys = dottedKey.split(".");
  let cur = obj;
  for (let i = 0; i < keys.length - 1; i++) {
    if (!isRecord(cur[keys[i]])) {
      cur[keys[i]] = {};
    }
    cur = cur[keys[i]];
  }
  cur[keys[keys.length - 1]] = value;
};

// Delete a nested key from a flat dotted path
const deleteNestedSection = (obj, dottedKey) => {
  const keys = dottedKey.split(".");
  let cur = obj;
  for (let i = 0; i < keys.length - 1; i++) {
    cur = cur?.[keys[i]];
    if (cur == null) return;
  }
  delete cur[keys[keys.length - 1]];
};

/**
 * Write the DurinDoor model catalog so Codex's /model picker lists routable
 * (prefixed) ids instead of bare bundled slugs. Fail-open: returns a warning
 * instead of throwing so Apply still succeeds without the catalog.
 */
const writeModelCatalog = async (selectedModels, files, contextWindow) => {
  let bundled;
  try {
    bundled = await loadBundledCodexCatalog();
  } catch (error) {
    console.log("Codex bundled catalog unavailable:", error.message);
    return { warning: "Could not read Codex's bundled model catalog; /model picker was not updated" };
  }

  let models = [];
  try {
    const { buildModelsList } = await import("@/app/api/v1/models/buildModelsList.js");
    models = await buildModelsList(["llm"]);
  } catch (error) {
    console.log("Could not build DurinDoor model list:", error.message);
  }
  // Selected models may be custom ids absent from /v1/models; list them too
  const knownIds = new Set(models.map((m) => m.id));
  for (const id of selectedModels) {
    if (id && !knownIds.has(id)) {
      models.push({ id });
      knownIds.add(id);
    }
  }
  if (models.length === 0) {
    return { warning: "No DurinDoor models available; /model picker was not updated" };
  }

  const catalog = applyCatalogContext(buildCodexModelCatalog(bundled, models), selectedModels[0], contextWindow);
  const count = catalog.models.filter((m) => m.visibility === "list").length;
  if (count === 0) {
    return { warning: "Codex bundled catalog has no usable template; /model picker was not updated" };
  }

  const catalogPath = CODEX_SETTINGS_PATHS.getCatalogPath();
  try {
    const content = JSON.stringify(catalog);
    const current = await fs.readFile(catalogPath, "utf-8").catch(() => null);
    // An equal catalog is left untouched; a new one replaces the old by rename.
    if (current !== content) await files.write(catalogPath, content);
  } catch (error) {
    console.log("Could not write Codex model catalog:", error.message);
    return { warning: "Could not write Codex model catalog; /model picker was not updated" };
  }
  return { catalogPath, count };
};

const route = createSettingsRoute({
  ...descriptor,
  requiresBaseUrl: false,
  resetOnMissing: true,
  tolerantStatus: false,
  validate: (body) => {
    try {
      parseContextWindow(body?.contextWindow);
    } catch (error) {
      return { error: error.message };
    }
    if (!body?.baseUrl || !body?.apiKey || !body?.model) {
      return { error: "baseUrl, apiKey and model are required" };
    }
    return null;
  },
  errorMessages: {
    check: () => "Failed to check codex settings",
    update: (error) => {
      const refusedToClobber = error?.code === "CLI_CONFIG_FOREIGN_OWNER"
        || String(error?.message || "").includes("refusing to overwrite it");
      return refusedToClobber ? error.message : "Failed to update codex settings";
    },
    reset: (error) => {
      const refusedToClobber = error?.code === "CLI_CONFIG_FOREIGN_OWNER"
        || String(error?.message || "").includes("refusing to overwrite it");
      return refusedToClobber ? error.message : "Failed to reset codex settings";
    },
  },
  messages: {
    ...descriptor.messages,
    applied: "Codex settings applied successfully!",
    reset: "DurinDoor settings removed successfully",
    noConfig: "No config file to reset",
  },
  // The status reports the redacted config as the tool stores it.
  transformConfig: (config) => (config
    ? stringifyTOML(redactSecrets(redactCodexTokens(config)))
    : config),
  isConfigured: (raw) => {
    if (!raw) return false;
    return raw.includes("model_provider = \"9router\"") || raw.includes("[model_providers.9router]");
  },
  /**
   * The config, the auth file and the backup are written as one transaction: a failure
   * restores the earlier bytes of every file the transaction touched.
   */
  apply: async (existingConfig, { baseUrl, apiKey, model, subagentModel, contextWindow }, ctx) => {
    const context = parseContextWindow(contextWindow);
    const authPath = CODEX_SETTINGS_PATHS.getAuthPath();
    const backupPath = CODEX_SETTINGS_PATHS.getBackupPath();
    const files = createFileTransaction();
    ctx.files = files;
    // Ensure the Codex directory exists before the first write.
    await fs.mkdir(CODEX_SETTINGS_PATHS.getDir(), { recursive: true });
    ctx.authPath = authPath;
    ctx.backupPath = backupPath;

    // Parse existing files before any write. Otherwise a bad auth.json
    // could reject the request only after config.toml had already been replaced.
    const [existingAuth, existingBackup] = await Promise.all([
      readExistingConfig(authPath, (raw) => parseConfigObject(raw, JSON.parse)),
      readExistingConfig(backupPath, (raw) => parseConfigObject(raw, JSON.parse)),
    ]);
    const parsed = migrateCodexFeatureFlags(existingConfig ?? {});
    const authData = existingAuth ?? {};
    if (context === null) delete parsed.model_context_window;
    else if (context !== undefined) parsed.model_context_window = context;
    // Codex now derives output limits; never remove limits in unrelated tables.
    delete parsed.model_max_output_tokens;

    const effectiveSubagentModel = subagentModel || model;

    // Remember user-owned values on first apply so reset restores them instead of deleting them.
    const backupBase = existingBackup ?? (
      existingConfig?.model_provider === PROVIDER_ID
        ? {
            config: {
              model: { had: false },
              model_provider: { had: false },
              subagentModel: { had: false },
              model_catalog_json: { had: false },
            },
            auth: {
              OPENAI_API_KEY: { had: false },
              auth_mode: { had: false },
            },
          }
        : {
            config: {
              model: captureField(existingConfig, "model"),
              model_provider: captureField(existingConfig, "model_provider"),
              subagentModel: captureField(existingConfig?.agents?.subagent, "model"),
              model_catalog_json: captureField(existingConfig, "model_catalog_json"),
            },
            auth: {
              OPENAI_API_KEY: captureField(existingAuth, "OPENAI_API_KEY"),
              auth_mode: captureField(existingAuth, "auth_mode"),
            },
          }
    );

    // Point Codex at the DurinDoor catalog; leave any previous value alone on failure
    const catalog = await writeModelCatalog([model, subagentModel], files, parsed.model_context_window);
    const writtenCatalogPath = catalog.catalogPath ?? existingBackup?.written?.model_catalog_json;

    const written = {
      model,
      model_provider: PROVIDER_ID,
      subagentModel: effectiveSubagentModel,
      OPENAI_API_KEY: apiKey,
      auth_mode: "apikey",
    };
    if (writtenCatalogPath) written.model_catalog_json = writtenCatalogPath;

    ctx.nextBackup = {
      config: backupBase.config,
      auth: backupBase.auth,
      written,
    };

    // Update only DurinDoor related fields (api_key goes to auth.json, not config.toml)
    parsed.model = model;
    parsed.model_provider = PROVIDER_ID;
    if (catalog.catalogPath) parsed.model_catalog_json = catalog.catalogPath;

    // Update or create 9router provider section (display name DurinDoor) (no api_key - Codex reads from auth.json)
    // Normalize trailing slashes so we always end with a single /v1
    const trimmedBaseUrl = baseUrl.replace(/\/+$/, "");
    const normalizedBaseUrl = trimmedBaseUrl.endsWith("/v1") ? trimmedBaseUrl : `${trimmedBaseUrl}/v1`;
    setNestedSection(parsed, "model_providers.9router", {
      name: "DurinDoor",
      base_url: normalizedBaseUrl,
      wire_api: "responses"
    });

    // Add subagent configuration while preserving unrelated keys under [agents.subagent]
    const existingSubagent = isRecord(parsed.agents?.subagent) ? parsed.agents.subagent : {};
    setNestedSection(parsed, "agents.subagent", {
      ...existingSubagent,
      model: effectiveSubagentModel
    });

    // Force apikey mode (keep existing tokens untouched for ChatGPT login reuse)
    authData.OPENAI_API_KEY = apiKey;
    authData.auth_mode = "apikey";
    ctx.authData = authData;
    ctx.catalog = catalog;

    return parsed;
  },
  write: async (ctx, next) => {
    if (ctx.stage === "reset") {
      // The auth file is restored first, then the config, then the generated files go.
      if (ctx.authAction) await ctx.authAction();
      await writeConfigAtomic(ctx.path, stringifyTOML(next));
      await fs.unlink(ctx.backupPath).catch((err) => {
        if (err?.code !== "ENOENT") throw err;
      });
      await fs.unlink(CODEX_SETTINGS_PATHS.getCatalogPath()).catch((err) => {
        if (err?.code !== "ENOENT") throw err;
      });
      return;
    }

    const files = ctx.files;
    try {
      // Persist backup first, then write the merged config.toml and auth.json
      await files.write(ctx.backupPath, JSON.stringify(ctx.nextBackup, null, 2), (target, content) =>
        fs.writeFile(target, content, { mode: 0o600 }));
      await files.write(ctx.path, stringifyTOML(next));
      await files.write(ctx.authPath, JSON.stringify(ctx.authData, null, 2));
    } catch (error) {
      await files.rollback();
      throw error;
    }
  },
  postExtras: (ctx) => (ctx.catalog?.catalogPath
    ? { catalogPath: ctx.catalog.catalogPath, catalogModelCount: ctx.catalog.count }
    : { catalogWarning: ctx.catalog?.warning }),
  /**
   * Remove DurinDoor settings only (restore backed-up user values, keep other settings)
   */
  reset: async (existingConfig, ctx) => {
    const configPath = ctx.path;
    const authPath = CODEX_SETTINGS_PATHS.getAuthPath();
    const backupPath = CODEX_SETTINGS_PATHS.getBackupPath();
    const catalogPath = CODEX_SETTINGS_PATHS.getCatalogPath();
    const legacyCatalogPath = CODEX_SETTINGS_PATHS.getLegacyCatalogPath();
    ctx.backupPath = backupPath;

    // Read and parse existing config, auth, and backup safely
    const [existingAuth, existingBackup] = await Promise.all([
      readExistingConfig(authPath, (raw) => parseConfigObject(raw, JSON.parse)),
      readExistingConfig(backupPath, (raw) => parseConfigObject(raw, JSON.parse)),
    ]);

    // Check every reset target before changing any file.
    await Promise.all([configPath, authPath, backupPath, catalogPath].map(assertWriterOwnsTarget));

    if (!existingConfig) {
      await fs.unlink(catalogPath).catch((err) => {
        if (err?.code !== "ENOENT") throw err;
      });
      ctx.message = "No config file to reset";
      return null;
    }

    const parsed = migrateCodexFeatureFlags(existingConfig);
    if (parsed.model_provider === PROVIDER_ID) delete parsed.model_context_window;

    // Remove 9router provider section and clean up empty [model_providers]
    deleteNestedSection(parsed, "model_providers.9router");
    if (isRecord(parsed.model_providers) && Object.keys(parsed.model_providers).length === 0) {
      delete parsed.model_providers;
    }

    if (existingBackup) {
      const written = isRecord(existingBackup.written) ? existingBackup.written : {};

      if (parsed.model === written.model || parsed.model_provider === PROVIDER_ID) {
        restoreField(parsed, "model", existingBackup.config?.model);
      }
      if (parsed.model_provider === (written.model_provider || PROVIDER_ID)) {
        restoreField(parsed, "model_provider", existingBackup.config?.model_provider);
      }
      if (
        parsed.model_catalog_json &&
        (parsed.model_catalog_json === written.model_catalog_json ||
          parsed.model_catalog_json === catalogPath ||
          parsed.model_catalog_json === legacyCatalogPath)
      ) {
        restoreField(parsed, "model_catalog_json", existingBackup.config?.model_catalog_json);
      }

      if (isRecord(parsed.agents?.subagent) && parsed.agents.subagent.model === written.subagentModel) {
        restoreField(parsed.agents.subagent, "model", existingBackup.config?.subagentModel);
        if (Object.keys(parsed.agents.subagent).length === 0) {
          delete parsed.agents.subagent;
        }
      }
      if (isRecord(parsed.agents) && Object.keys(parsed.agents).length === 0) {
        delete parsed.agents;
      }

      if (existingAuth) {
        if (existingAuth.OPENAI_API_KEY === written.OPENAI_API_KEY) {
          restoreField(existingAuth, "OPENAI_API_KEY", existingBackup.auth?.OPENAI_API_KEY);
        }
        if (existingAuth.auth_mode === written.auth_mode) {
          restoreField(existingAuth, "auth_mode", existingBackup.auth?.auth_mode);
        }

        ctx.authAction = async () => {
          if (Object.keys(existingAuth).length === 0) {
            await fs.unlink(authPath);
          } else {
            await writeConfigAtomic(authPath, JSON.stringify(existingAuth, null, 2));
          }
        };
      }

    } else {
      // No backup (legacy or user-only config): only remove fields when DurinDoor owns model_provider.
      const ownedByDurinDoor = parsed.model_provider === PROVIDER_ID;
      if (ownedByDurinDoor) {
        delete parsed.model;
        delete parsed.model_provider;
        deleteNestedSection(parsed, "agents.subagent");
        if (isRecord(parsed.agents) && Object.keys(parsed.agents).length === 0) {
          delete parsed.agents;
        }

        if (existingAuth) {
          delete existingAuth.OPENAI_API_KEY;
          delete existingAuth.auth_mode;
          ctx.authAction = async () => {
            if (Object.keys(existingAuth).length === 0) {
              await fs.unlink(authPath);
            } else {
              await writeConfigAtomic(authPath, JSON.stringify(existingAuth, null, 2));
            }
          };
        }
      }
      if (parsed.model_catalog_json === catalogPath || parsed.model_catalog_json === legacyCatalogPath) {
        delete parsed.model_catalog_json;
      }
    }

    return parsed;
  },
});

export async function GET() {
  return route.GET();
}

export async function POST(request) {
  return route.POST(request);
}

export async function DELETE() {
  return route.DELETE();
}
