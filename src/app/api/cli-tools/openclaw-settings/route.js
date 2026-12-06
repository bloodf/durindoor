"use server";

/**
 * OpenClaw settings route.
 *
 * `~/.openclaw/openclaw.json` holds the global provider list, the default model allowlist and
 * the agent list. Every agent with an `agentDir` owns a `models.json` next to it. Apply writes
 * the global provider, the allowlist and the per-agent providers; reset removes the provider
 * and the allowlist entries DurinDoor added.
 *
 * Every affected file is read and validated before the first write, so a broken per-agent
 * config never leaves a half-applied global config behind.
 */

import fs from "fs/promises";
import path from "path";
import os from "os";
import { parse as parseJsoncTree } from "jsonc-parser";
import { isRecord, isObject, isString } from "../../../../shared/utils/typeChecks.js";
import { resolveModelDisplayName } from "@/shared/utils/modelDisplayName";
import { redactSecrets } from "@/shared/utils/secretRedaction";
import { writeConfigAtomic } from "@/lib/cliTools/readExistingConfig";
import { createSettingsRoute } from "@/lib/cliTools/settingsRoute";
import { CLI_SETTINGS_DESCRIPTORS } from "@/lib/cliTools/settingsDescriptors";

const descriptor = CLI_SETTINGS_DESCRIPTORS.openclaw;

const PROVIDER_ID = "9router";
const KEY_PLACEHOLDER = "your_api_key";
// A "real" stored key is any non-empty value other than the placeholder; no format checks.
const isRealKey = (key) => key != null && key !== "" && key !== KEY_PLACEHOLDER;

// OpenClaw 2026.5.x writes agents[].model as either a plain string
// (legacy) or as an object `{ primary, fallbacks }`. Normalize to the
// string id so downstream consumers can call `.startsWith()` safely.
const resolveAgentModel = (m) => {
  if (isString(m)) return m;
  if (m && isObject(m)) return m.primary ?? "";
  return "";
};

/**
 * Read one OpenClaw config file (main `openclaw.json` or a per-agent `models.json`).
 *
 * Boundary:
 * - Only ENOENT permits creation (returns null). Any other read error fails closed.
 * - Content is parsed with the already-installed `jsonc-parser` (comments and trailing
 *   commas allowed); any reported parse error, or a non-object root, fails closed. String
 *   literals are never rewritten. Comments are not preserved on rewrite (JSON.stringify).
 * - Only containers this route actually reads or mutates are validated: `agents`,
 *   `agents.defaults(.model/.models)`, `agents.list[]`, `models`, `models.providers` and the
 *   owned `providers["9router"]` (+ its `models[]`). Foreign providers and any other subtree
 *   are opaque and pass through parse/stringify unchanged.
 * Callers preflight every affected file through this before any mkdir or write.
 */
const readConfig = async (filePath, agentFile = false) => {
  let content;
  try {
    content = await fs.readFile(filePath, "utf-8");
  } catch (error) {
    if (error?.code === "ENOENT") return null;
    throw new Error("Existing OpenClaw config is unreadable");
  }
  const errors = [];
  const data = parseJsoncTree(content, errors, { allowTrailingComma: true, disallowComments: false });
  if (errors.length > 0) throw new Error("Existing OpenClaw config is malformed");
  const record = (value) => {
    if (!isRecord(value)) throw new Error("Invalid OpenClaw config container");
  };
  const optionalRecord = (parent, key) => {
    if (Object.hasOwn(parent, key)) record(parent[key]);
  };
  record(data);
  if (!agentFile) {
    optionalRecord(data, "agents");
    optionalRecord(data, "models");
    if (data.agents) {
      optionalRecord(data.agents, "defaults");
      if (Object.hasOwn(data.agents, "list")) {
        if (!Array.isArray(data.agents.list)) throw new Error("Invalid OpenClaw agents list");
        data.agents.list.forEach(record);
      }
      if (data.agents.defaults) {
        optionalRecord(data.agents.defaults, "model");
        optionalRecord(data.agents.defaults, "models");
        const primary = data.agents.defaults.model?.primary;
        if (primary !== undefined && !isString(primary)) throw new Error("Invalid OpenClaw primary model");
      }
    }
  }
  const models = agentFile ? data : data.models;
  if (models) {
    optionalRecord(models, "providers");
    if (models.providers && Object.hasOwn(models.providers, PROVIDER_ID)) {
      const owned = models.providers[PROVIDER_ID];
      record(owned);
      if (Object.hasOwn(owned, "models")) {
        if (!Array.isArray(owned.models)) throw new Error("Invalid OpenClaw provider models");
        owned.models.forEach(record);
      }
    }
  }
  return data;
};

// Read per-agent models.json and return current model id (without "9router/" prefix)
const readAgentModel = async (agentDir) => {
  try {
    const modelsPath = path.join(agentDir, "models.json");
    const data = await readConfig(modelsPath, true);
    const models = data?.providers?.[PROVIDER_ID]?.models;
    return models?.[0]?.id || null;
  } catch {
    throw new Error("Failed to read OpenClaw agent config");
  }
};

/**
 * Build the per-agent provider entry.
 * Key precedence: an explicitly supplied replacement key wins; otherwise the agent's own
 * existing real key is preserved; otherwise the existing real global key; the placeholder
 * only when no real key exists anywhere.
 */
const buildAgentModels = (existing, model, baseUrl, suppliedKey, globalRealKey) => {
  const agentConfig = existing ?? {};
  if (!agentConfig.providers) agentConfig.providers = {};
  const agentKey = agentConfig.providers[PROVIDER_ID]?.apiKey;
  const keyToUse = suppliedKey ?? (isRealKey(agentKey) ? agentKey : globalRealKey ?? KEY_PLACEHOLDER);
  agentConfig.providers[PROVIDER_ID] = {
    baseUrl,
    apiKey: keyToUse,
    api: "openai-completions",
    models: [{
      id: model,
      name: resolveModelDisplayName(model, agentConfig.providers[PROVIDER_ID]?.models?.find((entry) => entry.id === model)?.name),
    }],
  };
  return agentConfig;
};

const route = createSettingsRoute({
  ...descriptor,
  requiresBaseUrl: false,
  tolerantStatus: false,
  read: (configPath) => readConfig(configPath),
  // The status response returns this tool's config tree; it is redacted here.
  redact: (value) => redactSecrets(value),
  validate: (body) => (body?.baseUrl && body?.model ? null : { error: "baseUrl and model are required" }),
  errorMessages: {
    check: () => "Failed to check openclaw settings",
    update: () => "Failed to update openclaw settings",
    reset: () => "Failed to reset openclaw settings",
  },
  // A config may carry a secret; the failure must not repeat it.
  log: {
    check: () => console.log("Error checking openclaw settings"),
    update: () => console.log("Error updating openclaw settings"),
    reset: () => console.log("Error resetting openclaw settings"),
  },
  messages: {
    ...descriptor.messages,
    applied: "Open Claw settings applied successfully!",
    reset: "DurinDoor settings removed successfully",
    noConfig: "No settings file to reset",
  },
  isConfigured: (_raw, settings) => Boolean(settings?.models?.providers?.[PROVIDER_ID]),
  getExtras: async (settings) => {
    // Enrich agents list with current per-agent model from models.json.
    // Coerce agent.model to its string id when OpenClaw stores it as
    // `{ primary, fallbacks }` so downstream `.startsWith()` calls work.
    const agentList = settings?.agents?.list || [];
    const enrichedAgents = await Promise.all(
      agentList.map(async (agent) => {
        const agentModel = agent.agentDir ? await readAgentModel(agent.agentDir) : null;
        return { ...agent, model: resolveAgentModel(agent.model), currentModel: agentModel };
      })
    );
    // Agent records are user-owned and may carry nested secrets (env, apiKey, headers...).
    return { agents: redactSecrets(enrichedAgents) };
  },
  /**
   * Update DurinDoor settings (merge with existing settings).
   * Every affected file is read before the first write.
   */
  apply: async (existing, { baseUrl, apiKey, model, agentModels = {} }, ctx) => {
    const settings = existing ?? {};

    // Preflight ALL affected files before starting any sibling or main write.
    const agentConfigs = new Map();
    for (const agent of settings.agents?.list ?? []) {
      if (agent.agentDir) {
        agentConfigs.set(agent.agentDir, await readConfig(path.join(agent.agentDir, "models.json"), true) ?? {});
      }
    }

    if (!settings.agents) settings.agents = {};
    if (!settings.agents.defaults) settings.agents.defaults = {};
    if (!settings.agents.defaults.model) settings.agents.defaults.model = {};
    if (!settings.agents.defaults.models) settings.agents.defaults.models = {};
    if (!settings.models) settings.models = {};
    if (!settings.models.providers) settings.models.providers = {};

    const normalizedBaseUrl = baseUrl.endsWith("/v1") ? baseUrl : `${baseUrl}/v1`;
    const fullModelId = `${PROVIDER_ID}/${model}`;
    // Keep the caller-supplied replacement separate from the computed global fallback so a
    // synthesized placeholder/global key never overwrites an existing per-agent real key.
    const suppliedKey = apiKey || null;
    const existingGlobalKey = settings.models.providers[PROVIDER_ID]?.apiKey;
    const globalRealKey = isRealKey(existingGlobalKey) ? existingGlobalKey : null;
    const keyToUse = suppliedKey ?? globalRealKey ?? KEY_PLACEHOLDER;

    // Remove all old 9router/* entries from agents.defaults.models
    Object.keys(settings.agents.defaults.models).
    filter((k) => k.startsWith(`${PROVIDER_ID}/`)).
    forEach((k) => {delete settings.agents.defaults.models[k];});

    // Update default model
    settings.agents.defaults.model.primary = fullModelId;

    // Collect all unique models (default + per-agent)
    const allModelIds = new Set([model]);
    Object.values(agentModels).forEach((m) => {if (m) allModelIds.add(m);});

    // Add fresh 9router models to allowlist
    allModelIds.forEach((m) => {
      settings.agents.defaults.models[`${PROVIDER_ID}/${m}`] = {};
    });

    // Remove old 9router model from each agent in agents.list. The
    // model field may be a plain string or `{ primary, fallbacks }`.
    if (settings.agents.list) {
      settings.agents.list = settings.agents.list.map((agent) => {
        if (resolveAgentModel(agent.model).startsWith(`${PROVIDER_ID}/`)) {
          const { model: _dropped, ...rest } = agent;
          return rest;
        }
        return agent;
      });
    }

    // Update models.providers.9router with all models
    settings.models.providers[PROVIDER_ID] = {
      baseUrl: normalizedBaseUrl,
      apiKey: keyToUse,
      api: "openai-completions",
      models: [...allModelIds].map((m) => ({
        id: m,
        name: resolveModelDisplayName(m, settings.models.providers[PROVIDER_ID]?.models?.find((entry) => entry.id === m)?.name)
      }))
    };

    // Set per-agent model in agents.list and prepare the per-agent models.json
    const agentWrites = [];
    if (settings.agents.list) {
      settings.agents.list = settings.agents.list.map((agent) => {
        const agentModel = agentModels[agent.id];
        if (agentModel) return { ...agent, model: `${PROVIDER_ID}/${agentModel}` };
        return agent;
      });

      for (const agent of settings.agents.list) {
        if (!agent.agentDir) continue;
        const agentModel = agentModels[agent.id];
        const modelToWrite = agentModel || model; // fallback to default
        agentWrites.push({
          dir: agent.agentDir,
          file: path.join(agent.agentDir, "models.json"),
          value: buildAgentModels(
            agentConfigs.get(agent.agentDir),
            modelToWrite,
            normalizedBaseUrl,
            suppliedKey,
            globalRealKey,
          ),
        });
      }
    }

    ctx.agentWrites = agentWrites;
    return settings;
  },
  /**
   * The per-agent providers are written first, the global config second, so the global
   * config never points at an agent config that is not written yet.
   */
  write: async ({ agentWrites, writeValue }, next) => {
    for (const agent of agentWrites ?? []) {
      await fs.mkdir(agent.dir, { recursive: true });
      await writeConfigAtomic(agent.file, JSON.stringify(agent.value, null, 2));
    }
    await writeValue(next);
  },
  /** Remove DurinDoor settings only (keep other settings) */
  reset: (settings) => {
    // Remove 9Router from models.providers
    if (settings.models && settings.models.providers) {
      delete settings.models.providers[PROVIDER_ID];

      // Remove providers object if empty
      if (Object.keys(settings.models.providers).length === 0) {
        delete settings.models.providers;
      }
    }

    // Remove 9router models from agents.defaults.models allowlist
    if (settings.agents?.defaults?.models) {
      const keysToRemove = Object.keys(settings.agents.defaults.models).filter((k) => k.startsWith(`${PROVIDER_ID}/`));
      for (const key of keysToRemove) {
        delete settings.agents.defaults.models[key];
      }
      if (Object.keys(settings.agents.defaults.models).length === 0) {
        delete settings.agents.defaults.models;
      }
    }

    // Reset agents.defaults.model.primary if it uses 9router
    if (settings.agents?.defaults?.model?.primary?.startsWith(`${PROVIDER_ID}/`)) {
      delete settings.agents.defaults.model.primary;
    }

    return settings;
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
