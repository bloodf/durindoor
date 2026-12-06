"use server";

/**
 * Hermes Agent settings route — ported from decolua/9router#3235.
 *
 * `~/.hermes/config.yaml` carries a `model:` block. Apply replaces that block and keeps every
 * other section; the key itself never enters the YAML — the block points at the companion
 * `OPENAI_API_KEY` environment variable, and the secret is written to a private `~/.hermes/.env`.
 */

import fs from "fs/promises";
import path from "path";
import os from "os";
import { isString } from "../../../../shared/utils/typeChecks.js";
import { assertWriterOwnsTarget } from "@/lib/cliTools/readExistingConfig";
import { createSettingsRoute } from "@/lib/cliTools/settingsRoute";
import { CLI_SETTINGS_DESCRIPTORS } from "@/lib/cliTools/settingsDescriptors";

const descriptor = CLI_SETTINGS_DESCRIPTORS.hermes;

const PROVIDER_NAME = "9router";
const API_KEY_ENV = "OPENAI_API_KEY";

// Include unindented comments only when followed by another model field.
const MODEL_BLOCK_RE = /^model:[ \t]*\r?\n((?:[ \t]+[^ \t\r\n][^\r\n]*(?:\r?\n|$)|[ \t]*\r?\n|(?:#[^\r\n]*\r?\n(?:[ \t]*\r?\n)*)+(?=[ \t]+[^ \t\r\n]))*)/m;

const getHermesDir = () => path.join(os.homedir(), ".hermes");
const getHermesConfigPath = () => path.join(getHermesDir(), "config.yaml");
const getHermesEnvPath = () => path.join(getHermesDir(), ".env");

const escapeYamlString = (value) => String(value).
  replace(/\\/g, "\\\\").
  replace(/"/g, '\\"').
  replace(/\r/g, "\\r").
  replace(/\n/g, "\\n").
  replace(/\t/g, "\\t");

const validateInput = (value, field) => {
  if (!value.trim()) return { error: `${field} must not be blank` };
  if (/[\p{Cc}\p{Cf}]/u.test(value)) return { error: `${field} must not contain control characters` };
  return null;
};

const buildModelBlock = (model, baseUrl) => {
  const safeModel = escapeYamlString(model);
  const safeBaseUrl = escapeYamlString(baseUrl);
  return `model:\n  default: "${safeModel}"\n  provider: "custom"\n  base_url: "${safeBaseUrl}"\n  api_key: \${OPENAI_API_KEY}\n`;
};

// Parse current model block back to fields (best-effort, simple key:value)
const parseModelBlock = (yaml) => {
  const match = yaml.match(MODEL_BLOCK_RE);
  if (!match) return null;
  const body = match[1] || "";
  const get = (key) => {
    const m = body.match(new RegExp(`^[ \\t]+${key}:[ \\t]*["']?([^"'\\r\\n]+)["']?`, "m"));
    return m ? m[1].trim() : null;
  };
  return {
    default: get("default"),
    provider: get("provider"),
    base_url: get("base_url")
  };
};

const upsertModelBlock = (yaml, newBlock) => {
  if (MODEL_BLOCK_RE.test(yaml)) return yaml.replace(MODEL_BLOCK_RE, newBlock);
  return yaml.length > 0 ? `${newBlock}\n${yaml}` : newBlock;
};

const removeModelBlock = (yaml) => yaml.replace(MODEL_BLOCK_RE, "").replace(/^\n+/, "");

// .env helpers — upsert/remove single KEY=VALUE line
const upsertEnvVar = (envText, key, value) => {
  const re = new RegExp(`^${key}=.*$`, "m");
  const line = `${key}=${value}`;
  if (re.test(envText)) return envText.replace(re, line);
  return envText.length > 0 && !envText.endsWith("\n") ? `${envText}\n${line}\n` : `${envText}${line}\n`;
};

const readEnvFile = async () => {
  const envPath = getHermesEnvPath();
  try {
    if ((await fs.lstat(envPath)).isSymbolicLink()) {
      throw new Error("Hermes environment file must not be a symlink");
    }
    return await fs.readFile(envPath, "utf-8");
  } catch (error) {
    if (error.code === "ENOENT") return "";
    throw error;
  }
};

const writeHermesEnvFile = async (envText) => {
  const envPath = getHermesEnvPath();
  const dir = path.dirname(envPath);
  const tempDir = await fs.mkdtemp(path.join(dir, ".env.tmp-"));
  const tempPath = path.join(tempDir, ".env");
  try {
    await fs.writeFile(tempPath, envText, { mode: 0o600, flag: "wx" });
    await fs.rename(tempPath, envPath);
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
  }
};

/** Read the YAML the way this route always has: a missing file is "nothing to reset". */
const readHermesConfig = async (configPath, parse) => {
  try {
    return parse(await fs.readFile(configPath, "utf-8"));
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
};

// Detect 9router by base_url containing localhost/127.0.0.1 or matching tunnel URL
const has9RouterConfig = (modelCfg) => {
  if (!modelCfg?.base_url) return false;
  return modelCfg.provider === "custom" && /localhost|127\.0\.0\.1|0\.0\.0\.0/.test(modelCfg.base_url);
};

const route = createSettingsRoute({
  ...descriptor,
  requiresBaseUrl: false,
  read: readHermesConfig,
  validate: (body) => {
    const { baseUrl, apiKey, model } = body || {};
    if (!isString(baseUrl) || !isString(model)) {
      return { error: "baseUrl and model are required" };
    }
    if (apiKey != null && !isString(apiKey)) {
      return { error: "apiKey must be a non-empty string when provided" };
    }
    const invalidBaseUrl = validateInput(baseUrl, "baseUrl");
    const invalidModel = validateInput(model, "model");
    const invalidApiKey = apiKey == null
      ? null
      : validateInput(apiKey, "apiKey") || (/\s/u.test(apiKey) ? { error: "apiKey must not contain whitespace" } : null);
    if (invalidBaseUrl || invalidModel || invalidApiKey) {
      return invalidBaseUrl || invalidModel || invalidApiKey;
    }
    return null;
  },
  errorMessages: {
    update: () => "Failed to update hermes settings",
    reset: () => "Failed to reset hermes settings",
  },
  // A request body can carry the secret; the failure must never repeat it.
  log: {
    check: () => console.log("Hermes settings read failed"),
    update: () => console.log("Hermes settings update failed"),
    reset: () => console.log("Hermes settings reset failed"),
  },
  messages: {
    ...descriptor.messages,
    applied: "Hermes settings applied successfully!",
    reset: `${PROVIDER_NAME} model block removed`,
    noConfig: "No config file to reset",
  },
  transformConfig: (config) => ({ model: parseModelBlock(config ?? "") }),
  isConfigured: (_raw, config) => has9RouterConfig(parseModelBlock(config ?? "")),
  /**
   * The YAML is written first, the private environment file second. The ownership of the
   * environment file is checked before anything is written, so a foreign `.env` cannot
   * leave a half-applied config behind.
   */
  write: async ({ body, writeText }, next) => {
    const apiKey = body?.apiKey;
    if (apiKey) await assertWriterOwnsTarget(getHermesEnvPath());
    await writeText(next);
    if (apiKey) {
      const existingEnv = await readEnvFile();
      await writeHermesEnvFile(upsertEnvVar(existingEnv, API_KEY_ENV, apiKey));
    }
  },
  apply: (existing, { baseUrl, model }) => {
    const normalizedBaseUrl = baseUrl.endsWith("/v1") ? baseUrl : `${baseUrl}/v1`;
    return upsertModelBlock(existing, buildModelBlock(model, normalizedBaseUrl));
  },
  reset: (existing) => removeModelBlock(existing),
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
