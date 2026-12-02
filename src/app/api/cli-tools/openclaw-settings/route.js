"use server";

import { NextResponse } from "next/server";
import { exec } from "child_process";
import { promisify } from "util";
import fs from "fs/promises";
import { writeConfigAtomic } from "@/lib/cliTools/readExistingConfig";
import path from "path";
import os from "os";
import { redactSecrets } from "@/shared/utils/secretRedaction";
import { parse as parseJsoncTree } from "jsonc-parser";
import { isRecord, isObject, isString } from "../../../../shared/utils/typeChecks.js";

import { resolveModelDisplayName } from "@/shared/utils/modelDisplayName";

const execAsync = promisify(exec);

// OpenClaw 2026.5.x writes agents[].model as either a plain string
// (legacy) or as an object `{ primary, fallbacks }`. Normalize to the
// string id so downstream consumers can call `.startsWith()` safely.
const resolveAgentModel = (m) => {
  if (isString(m)) return m;
  if (m && isObject(m)) return m.primary ?? "";
  return "";
};

const getOpenClawDir = () => path.join(os.homedir(), ".openclaw");
const getOpenClawSettingsPath = () => path.join(getOpenClawDir(), "openclaw.json");

// Check if openclaw CLI is installed (via which/where or config file exists)
const checkOpenClawInstalled = async () => {
  try {
    const isWindows = os.platform() === "win32";
    const command = isWindows ? "where openclaw" : "which openclaw";
    // On Windows, inject %APPDATA%\npm into PATH so npm global packages are found
    const env = isWindows ?
    { ...process.env, PATH: `${process.env.APPDATA}\\npm;${process.env.PATH}` } :
    process.env;
    await execAsync(command, { windowsHide: true, env });
    return true;
  } catch {
    try {
      await fs.access(getOpenClawSettingsPath());
      return true;
    } catch {
      return false;
    }
  }
};

const KEY_PLACEHOLDER = "your_api_key";
// A "real" stored key is any non-empty value other than the placeholder; no format checks.
const isRealKey = (key) => key != null && key !== "" && key !== KEY_PLACEHOLDER;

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
    if (models.providers && Object.hasOwn(models.providers, "9router")) {
      const owned = models.providers["9router"];
      record(owned);
      if (Object.hasOwn(owned, "models")) {
        if (!Array.isArray(owned.models)) throw new Error("Invalid OpenClaw provider models");
        owned.models.forEach(record);
      }
    }
  }
  return data;
};

const readSettings = () => readConfig(getOpenClawSettingsPath());

// Check if settings has DurinDoor config
const has9RouterConfig = (settings) => {
  if (!settings || !settings.models || !settings.models.providers) return false;
  return !!settings.models.providers["9router"];
};

// Read per-agent models.json and return current model id (without "9router/" prefix)
const readAgentModel = async (agentDir) => {
  try {
    const modelsPath = path.join(agentDir, "models.json");
    const data = await readConfig(modelsPath, true);
    const models = data?.providers?.["9router"]?.models;
    return models?.[0]?.id || null;
  } catch {
    throw new Error("Failed to read OpenClaw agent config");
  }
};

// GET - Check openclaw CLI and read current settings
export async function GET() {
  try {
    const isInstalled = await checkOpenClawInstalled();

    if (!isInstalled) {
      return NextResponse.json({
        installed: false,
        settings: null,
        message: "Open Claw CLI is not installed"
      });
    }

    const settings = await readSettings();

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

    return NextResponse.json({
      installed: true,
      settings: redactSecrets(settings),
      agents: redactSecrets(enrichedAgents),
      has9Router: has9RouterConfig(settings),
      settingsPath: getOpenClawSettingsPath()
    });
  } catch (error) {
    console.log("Error checking openclaw settings");
    return NextResponse.json({ error: "Failed to check openclaw settings" }, { status: 500 });
  }
}

/**
 * Write per-agent models.json from its preflighted `existing` config.
 * Key precedence: an explicitly supplied replacement key wins; otherwise the agent's own
 * existing real key is preserved; otherwise the existing real global key; the placeholder
 * only when no real key exists anywhere.
 */
const writeAgentModels = async (agentDir, model, baseUrl, suppliedKey, globalRealKey, existing) => {
  await fs.mkdir(agentDir, { recursive: true });
  const modelsPath = path.join(agentDir, "models.json");
  if (!existing.providers) existing.providers = {};
  const agentKey = existing.providers["9router"]?.apiKey;
  const keyToUse = suppliedKey ?? (isRealKey(agentKey) ? agentKey : globalRealKey ?? KEY_PLACEHOLDER);
  existing.providers["9router"] = {
    baseUrl,
    apiKey: keyToUse,
    api: "openai-completions",
    models: [{ id: model, name: resolveModelDisplayName(model, existing.providers["9router"]?.models?.find((entry) => entry.id === model)?.name) }]
  };
  await writeConfigAtomic(modelsPath, JSON.stringify(existing, null, 2));
};

// POST - Update DurinDoor settings (merge with existing settings)
export async function POST(request) {
  try {
    // agentModels: { [agentId]: modelId } for per-agent override
    const { baseUrl, apiKey, model, agentModels = {} } = await request.json();

    if (!baseUrl || !model) {
      return NextResponse.json({ error: "baseUrl and model are required" }, { status: 400 });
    }

    const openclawDir = getOpenClawDir();
    const settingsPath = getOpenClawSettingsPath();

    const settings = await readSettings() ?? {};
    // Preflight ALL affected files before starting any sibling or main write.
    const agentConfigs = new Map();
    for (const agent of settings.agents?.list ?? []) {
      if (agent.agentDir) {
        agentConfigs.set(agent.agentDir, await readConfig(path.join(agent.agentDir, "models.json"), true) ?? {});
      }
    }
    await fs.mkdir(openclawDir, { recursive: true });

    if (!settings.agents) settings.agents = {};
    if (!settings.agents.defaults) settings.agents.defaults = {};
    if (!settings.agents.defaults.model) settings.agents.defaults.model = {};
    if (!settings.agents.defaults.models) settings.agents.defaults.models = {};
    if (!settings.models) settings.models = {};
    if (!settings.models.providers) settings.models.providers = {};

    const normalizedBaseUrl = baseUrl.endsWith("/v1") ? baseUrl : `${baseUrl}/v1`;
    const fullModelId = `9router/${model}`;
    // Keep the caller-supplied replacement separate from the computed global fallback so a
    // synthesized placeholder/global key never overwrites an existing per-agent real key.
    const suppliedKey = apiKey || null;
    const existingGlobalKey = settings.models.providers["9router"]?.apiKey;
    const globalRealKey = isRealKey(existingGlobalKey) ? existingGlobalKey : null;
    const keyToUse = suppliedKey ?? globalRealKey ?? KEY_PLACEHOLDER;

    // Remove all old 9router/* entries from agents.defaults.models
    Object.keys(settings.agents.defaults.models).
    filter((k) => k.startsWith("9router/")).
    forEach((k) => {delete settings.agents.defaults.models[k];});

    // Update default model
    settings.agents.defaults.model.primary = fullModelId;

    // Collect all unique models (default + per-agent)
    const allModelIds = new Set([model]);
    Object.values(agentModels).forEach((m) => {if (m) allModelIds.add(m);});

    // Add fresh 9router models to allowlist
    allModelIds.forEach((m) => {
      settings.agents.defaults.models[`9router/${m}`] = {};
    });

    // Remove old 9router model from each agent in agents.list. The
    // model field may be a plain string or `{ primary, fallbacks }`.
    if (settings.agents.list) {
      settings.agents.list = settings.agents.list.map((agent) => {
        if (resolveAgentModel(agent.model).startsWith("9router/")) {
          const { model: _, ...rest } = agent;
          return rest;
        }
        return agent;
      });
    }

    // Update models.providers.9router with all models
    settings.models.providers["9router"] = {
      baseUrl: normalizedBaseUrl,
      apiKey: keyToUse,
      api: "openai-completions",
      models: [...allModelIds].map((m) => ({
        id: m,
        name: resolveModelDisplayName(m, settings.models.providers["9router"]?.models?.find((entry) => entry.id === m)?.name)
      }))
    };

    // Set per-agent model in agents.list and write models.json
    if (settings.agents.list) {
      settings.agents.list = settings.agents.list.map((agent) => {
        const agentModel = agentModels[agent.id];
        if (agentModel) return { ...agent, model: `9router/${agentModel}` };
        return agent;
      });

      // Write per-agent models.json for agents with agentDir
      await Promise.all(
        settings.agents.list.map(async (agent) => {
          if (!agent.agentDir) return;
          const agentModel = agentModels[agent.id];
          const modelToWrite = agentModel || model; // fallback to default
          await writeAgentModels(agent.agentDir, modelToWrite, normalizedBaseUrl, suppliedKey, globalRealKey, agentConfigs.get(agent.agentDir));
        })
      );
    }

    await writeConfigAtomic(settingsPath, JSON.stringify(settings, null, 2));

    return NextResponse.json({
      success: true,
      message: "Open Claw settings applied successfully!",
      settingsPath
    });
  } catch (error) {
    console.log("Error updating openclaw settings");
    return NextResponse.json({ error: "Failed to update openclaw settings" }, { status: 500 });
  }
}

// DELETE - Remove DurinDoor settings only (keep other settings)
export async function DELETE() {
  try {
    const settingsPath = getOpenClawSettingsPath();

    const settings = await readSettings();
    if (settings === null) {
      return NextResponse.json({ success: true, message: "No settings file to reset" });
    }

    // Remove 9Router from models.providers
    if (settings.models && settings.models.providers) {
      delete settings.models.providers["9router"];

      // Remove providers object if empty
      if (Object.keys(settings.models.providers).length === 0) {
        delete settings.models.providers;
      }
    }

    // Remove 9router models from agents.defaults.models allowlist
    if (settings.agents?.defaults?.models) {
      const keysToRemove = Object.keys(settings.agents.defaults.models).filter((k) => k.startsWith("9router/"));
      for (const key of keysToRemove) {
        delete settings.agents.defaults.models[key];
      }
      if (Object.keys(settings.agents.defaults.models).length === 0) {
        delete settings.agents.defaults.models;
      }
    }

    // Reset agents.defaults.model.primary if it uses 9router
    if (settings.agents?.defaults?.model?.primary?.startsWith("9router/")) {
      delete settings.agents.defaults.model.primary;
    }

    // Write updated settings
    await writeConfigAtomic(settingsPath, JSON.stringify(settings, null, 2));

    return NextResponse.json({
      success: true,
      message: "DurinDoor settings removed successfully"
    });
  } catch (error) {
    console.log("Error resetting openclaw settings");
    return NextResponse.json({ error: "Failed to reset openclaw settings" }, { status: 500 });
  }
}