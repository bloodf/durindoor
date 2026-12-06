"use server";

/**
 * jcode settings route.
 *
 * `~/.jcode/config.toml` lists providers. Apply writes the DurinDoor provider profile and
 * stores the key in the companion `provider-9router.env` file, which jcode reads through
 * `api_key_env`. Reset removes the profile and the key again.
 */

import fs from "fs/promises";
import path from "path";
import os from "os";
import { writeConfigAtomic } from "@/lib/cliTools/readExistingConfig";
import { createSettingsRoute } from "@/lib/cliTools/settingsRoute";
import { CLI_SETTINGS_DESCRIPTORS } from "@/lib/cliTools/settingsDescriptors";

const descriptor = CLI_SETTINGS_DESCRIPTORS.jcode;

const PROVIDER_ID = "9router";
const API_KEY_ENV = "JCODE_9ROUTER_API_KEY";
const PROVIDER_ENV_FILE = "provider-9router.env";

const getJcodeDir = () => path.join(os.homedir(), ".jcode");
const getConfigPath = () => path.join(getJcodeDir(), "config.toml");

const getProviderEnvPath = () => {
  const configDir = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config");
  return path.join(configDir, "jcode", PROVIDER_ENV_FILE);
};

const readProviderEnv = async () => {
  try {
    const envPath = getProviderEnvPath();
    const content = await fs.readFile(envPath, "utf-8");
    const env = {};

    for (const line of content.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;

      const eqIndex = trimmed.indexOf("=");
      if (eqIndex > 0) {
        const key = trimmed.slice(0, eqIndex).trim();
        let value = trimmed.slice(eqIndex + 1).trim();

        if ((value.startsWith('"') && value.endsWith('"')) ||
            (value.startsWith("'") && value.endsWith("'"))) {
          value = value.slice(1, -1);
        }

        env[key] = value;
      }
    }

    return env;
  } catch {
    return {};
  }
};

const buildProviderEnv = (env) => {
  let content = "# jcode provider environment variables\n";

  for (const [key, value] of Object.entries(env)) {
    content += `${key}="${value}"\n`;
  }

  return content;
};

const has9RouterConfig = (config) => {
  if (!config || !config.providers) return false;

  const providers = config.providers;

  if (providers[PROVIDER_ID]) return true;

  for (const [name, provider] of Object.entries(providers)) {
    if (provider.base_url && provider.base_url.includes("localhost:20128")) {
      return true;
    }
  }

  return false;
};

const parseErrorStatus = (error) => (error?.code === "CLI_CONFIG_PARSE_ERROR" ? 409 : 500);

const route = createSettingsRoute({
  ...descriptor,
  requiresBaseUrl: false,
  omitConfigWhenMissing: true,
  tolerantStatus: false,
  validate: (body) => (body?.baseUrl && body?.apiKey ? null : { error: "baseUrl and apiKey are required" }),
  errorStatuses: {
    check: parseErrorStatus,
    update: parseErrorStatus,
    reset: parseErrorStatus,
  },
  // A provider environment file can hold a secret; the failure must not repeat it.
  log: {
    check: () => console.error("Error reading jcode settings"),
    update: () => console.error("Error configuring jcode"),
    reset: () => console.error("Error removing jcode configuration"),
  },
  messages: {
    ...descriptor.messages,
    applied: "jcode configured successfully. Use: jcode --provider-profile 9router",
    reset: "durindoor configuration removed from jcode",
    noConfig: "No configuration to remove",
  },
  transformConfig: (config) => config ?? { providers: {} },
  isConfigured: (_raw, config) => has9RouterConfig(config),
  /**
   * The provider profile is written first, the companion environment file second, so a
   * profile never points at a key that is not stored yet.
   */
  write: async ({ body, stage, writeValue }, next) => {
    await writeValue(next);
    const env = await readProviderEnv();
    if (stage === "apply") env[API_KEY_ENV] = body?.apiKey;
    else delete env[API_KEY_ENV];
    const envPath = getProviderEnvPath();
    await fs.mkdir(path.dirname(envPath), { recursive: true });
    await writeConfigAtomic(envPath, buildProviderEnv(env), "utf-8");
  },
  apply: (existing, { baseUrl, apiKey, models }) => {
    const normalizedBaseUrl = baseUrl.endsWith("/v1") ? baseUrl : `${baseUrl}/v1`;
    const providers = existing.providers ? { ...existing.providers } : {};

    providers[PROVIDER_ID] = {
      type: "openai-compatible",
      base_url: normalizedBaseUrl,
      auth: "bearer",
      api_key_env: API_KEY_ENV,
      env_file: PROVIDER_ENV_FILE,
      default_model: models && models.length > 0 ? models[0] : "cc/claude-opus-4-7",
      requires_api_key: true,
    };

    return { ...existing, providers };
  },
  reset: (existing) => {
    if (!existing.providers) return null;
    const providers = { ...existing.providers };
    delete providers[PROVIDER_ID];
    return { ...existing, providers };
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
