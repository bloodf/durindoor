"use server";

/**
 * DeepSeek TUI settings route.
 *
 * `~/.deepseek/config.toml` selects an active provider. Apply points it at the OpenAI-compatible
 * provider DurinDoor manages and keeps every unrelated table; reset only switches the active
 * provider back to DeepSeek, because nothing records which `providers.openai` values DurinDoor
 * owns.
 */

import fs from "fs/promises";
import { isObject, isString } from "@/shared/utils/typeChecks";
import { redactSecrets } from "@/shared/utils/secretRedaction";
import { createSettingsRoute } from "@/lib/cliTools/settingsRoute";
import { CLI_SETTINGS_DESCRIPTORS } from "@/lib/cliTools/settingsDescriptors";

const descriptor = CLI_SETTINGS_DESCRIPTORS["deepseek-tui"];

const PROVIDER_NAME = "9router";

const containsControlCharacters = (value) => /[\x00-\x1F\x7F]/.test(value);

/**
 * Read the config the way this route always has: a missing file is "nothing to reset",
 * a malformed one is an error that must stop the write.
 */
const readDeepSeekConfig = async (configPath, parse) => {
  let raw;
  try {
    raw = await fs.readFile(configPath, "utf-8");
  } catch (error) {
    if (error?.code === "ENOENT") return null;
    throw error;
  }
  return parse(raw);
};

// Detect DurinDoor by checking if provider is "openai" and base_url points to localhost/127.0.0.1
const has9RouterConfig = (config) => {
  if (!config) return false;
  const provider = config.provider;
  if (provider !== "openai") return false;
  // confbox parses [providers.openai] as nested providers.openai, matching POST.
  const openaiSection = config.providers?.openai;
  if (!openaiSection?.base_url) return false;
  return /localhost|127\.0\.0\.1|0\.0\.0\.0/.test(openaiSection.base_url);
};

const route = createSettingsRoute({
  ...descriptor,
  // The status response returns this tool's config tree; it is redacted here.
  redact: (value) => redactSecrets(value),
  requiresBaseUrl: false,
  tolerantStatus: false,
  read: readDeepSeekConfig,
  validate: (body) => {
    const { baseUrl, apiKey, model } = body || {};
    if (!isString(baseUrl) || !baseUrl || !isString(model) || !model) {
      return { error: "baseUrl and model are required" };
    }
    if ([baseUrl, model, ...(apiKey == null ? [] : [apiKey])]
      .some((value) => !isString(value) || containsControlCharacters(value))) {
      return { error: "Settings must not contain control characters" };
    }
    return null;
  },
  errorMessages: {
    update: () => "Failed to update deepseek-tui settings",
    reset: () => "Failed to reset deepseek-tui settings",
  },
  messages: {
    ...descriptor.messages,
    applied: "DeepSeek TUI settings applied successfully!",
    reset: `${PROVIDER_NAME} config reset to DeepSeek defaults`,
    noConfig: "No config file to reset",
  },
  // An absent config file reads as an empty table, exactly as the route always reported it.
  transformConfig: (config) => config ?? {},
  isConfigured: (_raw, config) => has9RouterConfig(config),
  /** Merge the managed provider into valid TOML and serialize every value safely. */
  apply: (existing, { baseUrl, apiKey, model }) => {
    const providers = isObject(existing.providers) && !Array.isArray(existing.providers) ? existing.providers : {};
    const existingProvider = isObject(providers.openai) && !Array.isArray(providers.openai) ? providers.openai : {};
    return {
      ...existing,
      provider: "openai",
      providers: {
        ...providers,
        openai: {
          ...existingProvider,
          base_url: baseUrl.endsWith("/v1") ? baseUrl : `${baseUrl}/v1`,
          api_key: apiKey || existingProvider.api_key || "sk_durindoor",
          model,
        },
      },
    };
  },
  // Reset only switches the active provider back to DeepSeek. Nothing records which
  // providers.openai values DurinDoor owns, so every other key and table is kept as-is.
  reset: (existing) => ({ ...existing, provider: "deepseek" }),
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
