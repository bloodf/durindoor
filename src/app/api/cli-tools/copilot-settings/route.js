"use server";

/**
 * GitHub Copilot (VS Code chat language models) settings route.
 *
 * `chatLanguageModels.json` is a list of provider entries. Apply replaces (or appends) the
 * single "DurinDoor" entry and leaves every other entry alone; reset removes only that
 * entry. The file is read leniently for the status response and strictly before a write,
 * so an unreadable or non-array file is never replaced.
 */

import { redactSecrets } from "@/shared/utils/secretRedaction";
import { createSettingsRoute } from "@/lib/cliTools/settingsRoute";
import { CLI_SETTINGS_DESCRIPTORS } from "@/lib/cliTools/settingsDescriptors";

const descriptor = CLI_SETTINGS_DESCRIPTORS.copilot;

const PROVIDER_NAME = "DurinDoor";

const refusedToClobber = (error) => String(error?.message || "").includes("refusing to overwrite it");

const route = createSettingsRoute({
  ...descriptor,
  // The status response returns this tool's config tree; it is redacted here.
  redact: (value) => redactSecrets(value),
  requiresBaseUrl: false,
  // VS Code owns this file; there is no Copilot CLI to look for.
  isInstalled: async () => true,
  validate: (body) => (body?.baseUrl && body?.models?.length ? null : { error: "baseUrl and models are required" }),
  errorMessages: {
    update: (error) => (refusedToClobber(error) ? error.message : "Failed to update copilot settings"),
    reset: () => "Failed to reset copilot settings",
  },
  messages: {
    ...descriptor.messages,
    applied: "Copilot settings applied! Reload VS Code to take effect.",
    reset: "DurinDoor removed from Copilot config",
    noConfig: "No config file to reset",
  },
  isConfigured: (_raw, config) => Array.isArray(config) && config.some((entry) => entry.name === PROVIDER_NAME),
  getExtras: (config) => {
    const entry = Array.isArray(config) ? config.find((item) => item.name === PROVIDER_NAME) || null : null;
    return {
      currentModel: entry?.models?.[0]?.id || null,
      currentUrl: entry?.models?.[0]?.url || null,
    };
  },
  apply: (existing, { baseUrl, apiKey, models }, { path }) => {
    // Existing bytes must be readable and structurally valid before this route
    // replaces its DurinDoor entry and writes the complete provider array back.
    if (!Array.isArray(existing)) {
      throw new Error(`${path} is not a provider array; refusing to overwrite it`);
    }
    const config = existing;

    const endpointUrl = `${baseUrl}/chat/completions#models.ai.azure.com`;
    const idx = config.findIndex((entry) => entry.name === PROVIDER_NAME);
    const keyToUse = apiKey || (idx >= 0 ? config[idx]?.apiKey : null) || "sk_durindoor";

    const newEntry = {
      name: PROVIDER_NAME,
      vendor: "azure",
      apiKey: keyToUse,
      models: models.map((id) => ({
        id,
        name: id,
        url: endpointUrl,
        toolCalling: true,
        vision: false,
        maxInputTokens: 128000,
        maxOutputTokens: 16000,
      })),
    };

    // Replace existing entry or append
    if (idx >= 0) {
      config[idx] = newEntry;
    } else {
      config.push(newEntry);
    }

    return config;
  },
  reset: (existing) => (Array.isArray(existing)
    ? existing.filter((entry) => entry.name !== PROVIDER_NAME)
    : []),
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
