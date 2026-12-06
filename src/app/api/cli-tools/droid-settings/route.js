"use server";

/**
 * Factory Droid settings route.
 *
 * `~/.factory/settings.json` lists `customModels`. Apply replaces DurinDoor's own entries
 * (and only those) and keeps every user entry; reset removes them again. The file is JSONC,
 * so the write edits the existing document in place and its comments survive.
 */

import { applyEdits, modify } from "jsonc-parser";
import { isDurinDoorDroidModel } from "@/shared/utils/droidConfig";
import { isString } from "../../../../shared/utils/typeChecks.js";
import { redactSecrets } from "@/shared/utils/secretRedaction";
import { createSettingsRoute } from "@/lib/cliTools/settingsRoute";
import { CLI_SETTINGS_DESCRIPTORS } from "@/lib/cliTools/settingsDescriptors";

const descriptor = CLI_SETTINGS_DESCRIPTORS.droid;

const JSONC_FORMAT_OPTIONS = { insertSpaces: true, tabSize: 2 };

const refusedToClobber = (error) => String(error?.message || "").includes("refusing to overwrite it");

/**
 * Rewrite `customModels` inside the existing document. An existing file keeps its comments
 * and formatting; a new file is written as plain JSON.
 */
const writeCustomModels = ({ path, raw, writeText }, next) => {
  const customModels = Array.isArray(next?.customModels) ? next.customModels : undefined;
  const content = raw !== null && raw !== undefined
    ? applyEdits(raw, modify(raw, ["customModels"], customModels, { formattingOptions: JSONC_FORMAT_OPTIONS }))
    : JSON.stringify(next, null, 2);
  return writeText(content);
};

const route = createSettingsRoute({
  ...descriptor,
  // The status response returns this tool's config tree; it is redacted here.
  redact: (value) => redactSecrets(value),
  requiresBaseUrl: false,
  validate: (body) => {
    const models = Array.isArray(body?.models) ? body.models : (isString(body?.model) ? [body.model] : []);
    if (!body?.baseUrl || models.length === 0) {
      return { error: "baseUrl and at least one model are required" };
    }
    return null;
  },
  errorMessages: {
    update: (error) => (refusedToClobber(error) ? error.message : "Failed to update droid settings"),
    reset: (error) => (refusedToClobber(error) ? error.message : "Failed to reset droid settings"),
  },
  messages: {
    ...descriptor.messages,
    applied: "Factory Droid settings applied successfully!",
    reset: "DurinDoor settings removed successfully",
    noConfig: "No settings file to reset",
  },
  // Mark the DurinDoor entries so the dashboard can tell them from the user's own models.
  transformConfig: (config) => (config && Array.isArray(config.customModels)
    ? {
      ...config,
      customModels: config.customModels.map((model) => (isDurinDoorDroidModel(model)
        ? { ...model, durinDoorManaged: true }
        : model)),
    }
    : config),
  isConfigured: (_raw, config) => Boolean(
    config?.customModels && config.customModels.some((model) => isDurinDoorDroidModel(model)),
  ),
  write: writeCustomModels,
  /**
   * Update DurinDoor customModels (merge with existing settings).
   * Accepts either `model` (string, legacy single-model) or `models` (array of strings,
   * multi-model). Also accepts `activeModel` to set which model is active/primary.
   */
  apply: (settings, { baseUrl, apiKey, model, models, activeModel }) => {
    // Accept either `models` (array) or `model` (string, legacy)
    const modelsArray = Array.isArray(models) ? models.slice() : isString(model) ? [model] : [];

    const existingCustomModels = Array.isArray(settings.customModels) ? settings.customModels : [];
    const managedModels = existingCustomModels.filter(isDurinDoorDroidModel);
    const existingKey = managedModels.find((m) => m.apiKey && m.apiKey !== "sk_9router")?.apiKey || managedModels[0]?.apiKey;

    // Remove all existing DurinDoor configs while keeping the user's own customModels
    const preservedModels = existingCustomModels.filter((m) => !isDurinDoorDroidModel(m));

    // Normalize baseUrl to ensure a single /v1 suffix
    const trimmedBaseUrl = baseUrl.replace(/\/+$/, "");
    const normalizedBaseUrl = trimmedBaseUrl.endsWith("/v1") ? trimmedBaseUrl : `${trimmedBaseUrl}/v1`;
    const keyToUse = apiKey || existingKey || "your_api_key";

    const addedEntries = [];
    for (let i = 0; i < modelsArray.length; i++) {
      const m = modelsArray[i];
      if (!m || !isString(m)) continue;
      addedEntries.push({
        model: m,
        id: `custom:DurinDoor-${i}`,
        index: i,
        baseUrl: normalizedBaseUrl,
        apiKey: keyToUse,
        displayName: m,
        maxOutputTokens: 131072,
        noImageSupport: false,
        provider: "generic-chat-completion-api"
      });
    }

    settings.customModels = [...preservedModels, ...addedEntries];

    // Determine default model by ID among DurinDoor's entries; activeModel === "" leaves order unchanged.
    if (!(isString(activeModel) && activeModel === "") && addedEntries.length > 0) {
      const targetEntry = (isString(activeModel) && addedEntries.find((e) => e.model === activeModel)) || addedEntries[0];
      const targetIdx = settings.customModels.findIndex((m) => m.id === targetEntry.id);
      if (targetIdx >= 0) {
        const [defaultEntry] = settings.customModels.splice(targetIdx, 1);
        settings.customModels.unshift({ ...defaultEntry, index: 0 });
      }
    }
    settings.customModels.forEach((m, i) => { m.index = i; });

    return settings;
  },
  // Remove DurinDoor customModels only (keep other settings)
  reset: (settings) => {
    if (!Array.isArray(settings.customModels)) return null;
    const remaining = settings.customModels.filter((m) => !isDurinDoorDroidModel(m));
    return { ...settings, customModels: remaining.length > 0 ? remaining : undefined };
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
