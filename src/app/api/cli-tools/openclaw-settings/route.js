"use server";

import { NextResponse } from "next/server";
import { exec } from "child_process";
import { promisify } from "util";
import fs from "fs/promises";
import { readExistingConfig, writeConfigAtomic } from "@/lib/cliTools/readExistingConfig";
import { parseJsonc } from "@/lib/cliTools/jsonc";
import path from "path";
import os from "os";
import { redactSecrets } from "@/shared/utils/secretRedaction";
import { isObject, isString } from "../../../../shared/utils/typeChecks.js";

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

// Apply and Reset share parseJsonc with the read guard. Trailing commas are
// accepted and string literals stay intact. A missing file is still created.
// An unreadable, malformed, or non-object file fails before any directory or
// config write. Per-agent models.json files follow the same rule, and a
// stored apiKey stays when the request omits one.
const parseOpenClawObject = (raw) => {
  const parsed = parseJsonc(raw);
  if (!isObject(parsed) || parsed === null || Array.isArray(parsed)) {
    throw new Error("expected a JSON object");
  }
  return parsed;
};

const configFailureResponse = (error, fallback) => NextResponse.json(
  { error: error?.code === "CLI_CONFIG_PARSE_ERROR" ? error.message : fallback },
  { status: 500 }
);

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

// Read current settings.json. Parse failures stay a status miss: this path
// does not write, and a 500 would look like the CLI is missing.
const readSettings = async () => {
  try {
    return await readExistingConfig(getOpenClawSettingsPath(), parseOpenClawObject);
  } catch {
    return null;
  }
};

// Check if settings has DurinDoor config
const has9RouterConfig = (settings) => {
  if (!settings || !settings.models || !settings.models.providers) return false;
  return !!settings.models.providers["9router"];
};

// Read per-agent models.json and return current model id (without "9router/" prefix)
const readAgentModel = async (agentDir) => {
  try {
    const data = await readExistingConfig(path.join(agentDir, "models.json"), parseOpenClawObject);
    const models = data?.providers?.["9router"]?.models;
    return models?.[0]?.id || null;
  } catch {
    return null;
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

    return NextResponse.json({
      installed: true,
      settings: redactSecrets(settings),
      agents: enrichedAgents,
      has9Router: has9RouterConfig(settings),
      settingsPath: getOpenClawSettingsPath()
    });
  } catch (error) {
    console.log("Error checking openclaw settings:", error);
    return NextResponse.json({ error: "Failed to check openclaw settings" }, { status: 500 });
  }
}

// Write per-agent models.json
const writeAgentModels = async (agentDir, model, baseUrl, apiKey, existingModels) => {
  await fs.mkdir(agentDir, { recursive: true });
  const modelsPath = path.join(agentDir, "models.json");
  const existing = existingModels ?? {};

  if (!existing.providers) existing.providers = {};
  const keyToUse = apiKey || existing.providers["9router"]?.apiKey || "your_api_key";
  existing.providers["9router"] = {
    baseUrl,
    apiKey: keyToUse,
    api: "openai-completions",
    models: [{ id: model, name: model.split("/").pop() || model }]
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

    // Collect per-agent writes here and flush them only after every read succeeds.
    const pendingAgentModels = [];
    const loadedSettings = await readExistingConfig(settingsPath, parseOpenClawObject);
    const settings = loadedSettings ?? {};

    if (!settings.agents) settings.agents = {};
    if (!settings.agents.defaults) settings.agents.defaults = {};
    if (!settings.agents.defaults.model) settings.agents.defaults.model = {};
    if (!settings.agents.defaults.models) settings.agents.defaults.models = {};
    if (!settings.models) settings.models = {};
    if (!settings.models.providers) settings.models.providers = {};

    const normalizedBaseUrl = baseUrl.endsWith("/v1") ? baseUrl : `${baseUrl}/v1`;
    const fullModelId = `9router/${model}`;
    const keyToUse = apiKey || settings.models.providers["9router"]?.apiKey || "your_api_key";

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
      models: [...allModelIds].map((m) => ({ id: m, name: m.split("/").pop() || m }))
    };

    // Set per-agent model in agents.list and write models.json
    if (settings.agents.list) {
      settings.agents.list = settings.agents.list.map((agent) => {
        const agentModel = agentModels[agent.id];
        if (agentModel) return { ...agent, model: `9router/${agentModel}` };
        return agent;
      });

      // Read every models.json before creating a directory or writing a file.
      for (const agent of settings.agents.list) {
        if (!agent.agentDir) continue;
        const existingModels = await readExistingConfig(path.join(agent.agentDir, "models.json"), parseOpenClawObject);
        const agentModel = agentModels[agent.id];
        const modelToWrite = agentModel || model; // fallback to default
        const storedAgentKey = existingModels?.providers?.["9router"]?.apiKey;
        pendingAgentModels.push({
          agentDir: agent.agentDir,
          modelToWrite,
          existingModels: existingModels ?? {},
          apiKey: apiKey || storedAgentKey || keyToUse,
        });
      }
    }

    await fs.mkdir(openclawDir, { recursive: true });
    await Promise.all(pendingAgentModels.map((entry) => writeAgentModels(
      entry.agentDir,
      entry.modelToWrite,
      normalizedBaseUrl,
      entry.apiKey,
      entry.existingModels
    )));

    await writeConfigAtomic(settingsPath, JSON.stringify(settings, null, 2));

    return NextResponse.json({
      success: true,
      message: "Open Claw settings applied successfully!",
      settingsPath
    });
  } catch (error) {
    console.log("Error updating openclaw settings:", error);
    return configFailureResponse(error, "Failed to update openclaw settings");
  }
}

// DELETE - Remove DurinDoor settings only (keep other settings)
export async function DELETE() {
  try {
    const settingsPath = getOpenClawSettingsPath();

    // Refuse an unreadable, malformed, or non-object file before replacing it.
    const settings = await readExistingConfig(settingsPath, parseOpenClawObject);
    if (!settings) {
      return NextResponse.json({
        success: true,
        message: "No settings file to reset"
      });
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
    console.log("Error resetting openclaw settings:", error);
    return configFailureResponse(error, "Failed to reset openclaw settings");
  }
}