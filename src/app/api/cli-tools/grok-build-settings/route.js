"use server";

/**
 * Grok Build (xAI CLI) settings route — ported from decolua/9router#2571.
 *
 * Writes a `[model.9router]` custom-model slot into `~/.grok/config.toml` and
 * points `[models].default` at it so `grok` routes through the DurinDoor
 * gateway. The TOML slot id stays `9router` for config compatibility with the
 * upstream tool convention (`/model 9router` inside grok). Apply remembers the
 * previous default in a `# durindoor-prev-default` marker comment so Reset can
 * restore it (falling back to the built-in `grok-build` model).
 *
 * Security: `model`/`apiKey` must not contain `"` or newlines (TOML injection)
 * and `baseUrl` must be http(s); GET never returns the saved `api_key`.
 *
 * The config is edited as text: a TOML round-trip would drop the marker comment
 * and any table this route does not own.
 */

import { isString } from "../../../../shared/utils/typeChecks.js";
import { createSettingsRoute } from "@/lib/cliTools/settingsRoute";
import { CLI_SETTINGS_DESCRIPTORS } from "@/lib/cliTools/settingsDescriptors";

const descriptor = CLI_SETTINGS_DESCRIPTORS["grok-build"];

const PROVIDER_NAME = "DurinDoor";
const MODEL_SLOT = "9router";
const BUILTIN_DEFAULT = "grok-build";

// [model.9router] or [model."9router"] ... until next [section] header or EOF
const MODEL_SECTION_RE = new RegExp(
  `^\\[model\\.(?:${MODEL_SLOT}|"${MODEL_SLOT}")\\][ \\t]*\\r?\\n(?:(?!\\[)[^\\r\\n]*\\r?\\n?)*`,
  "m"
);

const MODELS_SECTION_RE = /^\[models\][ \t]*\r?\n((?:(?!\[)[^\r\n]*\r?\n?)*)/m;

// Marker written on Apply so Reset can restore the previous [models].default
const PREV_DEFAULT_RE = /^# durindoor-prev-default = "([^"]*)"[ \t]*\r?\n?/m;

const getTomlField = (body, key) => {
  const m = body.match(new RegExp(`^[ \\t]*${key}[ \\t]*=[ \\t]*"([^"]*)"`, "m"));
  return m ? m[1] : null;
};

const parseModelSection = (toml) => {
  const match = toml.match(MODEL_SECTION_RE);
  if (!match) return null;
  const body = match[0].replace(/^\[model\.[^\]]+\][ \t]*\r?\n/, "");
  return {
    model: getTomlField(body, "model"),
    base_url: getTomlField(body, "base_url"),
    name: getTomlField(body, "name"),
    api_backend: getTomlField(body, "api_backend")
  };
};

const getExistingApiKey = (toml) => {
  const match = toml.match(MODEL_SECTION_RE);
  if (!match) return null;
  const body = match[0].replace(/^\[model\.[^\]]+\][ \t]*\r?\n/, "");
  return getTomlField(body, "api_key");
};

const parseModelsDefault = (toml) => {
  const match = toml.match(MODELS_SECTION_RE);
  if (!match) return null;
  const body = match[1] || "";
  const m = body.match(/^[ \t]*default[ \t]*=[ \t]*"([^"]*)"|^[ \t]*default[ \t]*=[ \t]*'([^']*)'/m);
  return m ? m[1] ?? m[2] : null;
};

const buildModelSection = (model, baseUrl, apiKey) => {
  const lines = [
  `[model.${MODEL_SLOT}]`,
  `model = "${model}"`,
  `base_url = "${baseUrl}"`,
  `name = "${PROVIDER_NAME}"`,
  `description = "Routed via ${PROVIDER_NAME} gateway"`,
  `api_backend = "chat_completions"`];

  if (apiKey) lines.push(`api_key = "${apiKey}"`);
  return `${lines.join("\n")}\n`;
};

const upsertModelSection = (toml, section) => {
  if (MODEL_SECTION_RE.test(toml)) return toml.replace(MODEL_SECTION_RE, section);
  const needsNl = toml.length > 0 && !toml.endsWith("\n");
  return `${toml}${needsNl ? "\n" : ""}\n${section}`;
};

const removeModelSection = (toml) =>
  toml.replace(MODEL_SECTION_RE, "").replace(/\n{3,}/g, "\n\n");

// Set or insert default = "..." inside existing [models], or create the section
const setModelsDefault = (toml, value) => {
  const match = toml.match(MODELS_SECTION_RE);
  if (match) {
    const body = match[1] || "";
    let newBody;
    if (/^[ \t]*default[ \t]*=/m.test(body)) {
      newBody = body.replace(/^[ \t]*default[ \t]*=[ \t]*(?:"[^"]*"|'[^']*')/m, `default = "${value}"`);
    } else {
      newBody = `default = "${value}"\n${body}`;
    }
    return toml.replace(match[0], `[models]\n${newBody}`);
  }
  const block = `[models]\ndefault = "${value}"\n\n`;
  return toml.length > 0 ? block + toml : block;
};

// Remember the pre-Apply [models].default once, so Reset can restore it
const rememberPrevDefault = (toml) => {
  if (PREV_DEFAULT_RE.test(toml)) return toml; // keep the original value on re-Apply
  const current = parseModelsDefault(toml);
  if (!current || current === MODEL_SLOT) return toml;
  const marker = `# durindoor-prev-default = "${current}"\n`;
  // Prefer placing the marker just above [model.9router] if present, else at EOF
  if (MODEL_SECTION_RE.test(toml)) {
    return toml.replace(MODEL_SECTION_RE, (section) => marker + section);
  }
  const needsNl = toml.length > 0 && !toml.endsWith("\n");
  return `${toml}${needsNl ? "\n" : ""}${marker}`;
};

// If default points at our slot, restore previous (or built-in) default and drop marker
const clearModelsDefaultIfOurs = (toml) => {
  const prevMatch = toml.match(PREV_DEFAULT_RE);
  const restoreTo = prevMatch?.[1] || BUILTIN_DEFAULT;
  let next = toml.replace(PREV_DEFAULT_RE, "");
  const current = parseModelsDefault(next);
  if (current === MODEL_SLOT) {
    next = setModelsDefault(next, restoreTo);
  }
  return next;
};

// Reject values that could break out of (or mutate) their quoted TOML string:
// quotes, backslashes (escape the closing quote / inject escapes), control chars.
const isSafeTomlString = (value) => !/[\\"\x00-\x1F\x7F]/.test(value);

const normalizeBaseUrl = (baseUrl) => {
  let parsed;
  try {
    parsed = new URL(baseUrl);
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  const normalized = parsed.toString().replace(/\/+$/, "");
  return normalized.endsWith("/v1") ? normalized : `${normalized}/v1`;
};

const hasRouterConfig = (modelCfg, defaultModel) => {
  if (!modelCfg?.base_url) return false;
  if (defaultModel !== MODEL_SLOT) return false;
  return true;
};

const route = createSettingsRoute({
  ...descriptor,
  requiresBaseUrl: false,
  validate: (body) => {
    const { baseUrl, apiKey, model } = body || {};
    if (!baseUrl || !model) return { error: "baseUrl and model are required" };
    if (!isString(baseUrl)) return { error: "baseUrl must be a string" };
    if (!isString(model) || !isSafeTomlString(model)) {
      return { error: "model contains characters unsafe for TOML" };
    }
    if (apiKey != null && (!isString(apiKey) || !isSafeTomlString(apiKey))) {
      return { error: "apiKey contains characters unsafe for TOML" };
    }
    if (!normalizeBaseUrl(baseUrl)) return { error: "baseUrl must be a valid http(s) URL" };
    return null;
  },
  errorMessages: {
    update: () => "Failed to update grok-build settings",
    reset: () => "Failed to reset grok-build settings",
  },
  messages: {
    ...descriptor.messages,
    applied: "Grok Build settings applied successfully!",
    reset: `${PROVIDER_NAME} model slot removed from Grok Build`,
    noConfig: "No config file to reset",
  },
  transformConfig: (config) => ({
    model: parseModelSection(config ?? ""),
    default: parseModelsDefault(config ?? ""),
  }),
  isConfigured: (raw) => {
    const toml = raw ?? "";
    return hasRouterConfig(parseModelSection(toml), parseModelsDefault(toml));
  },
  apply: (existing, { baseUrl, apiKey, model }) => {
    const normalizedBaseUrl = normalizeBaseUrl(baseUrl);
    const existingKey = getExistingApiKey(existing);
    const keyToWrite = apiKey?.trim() || existingKey || "sk_durindoor";

    let toml = rememberPrevDefault(existing);
    toml = upsertModelSection(toml, buildModelSection(model, normalizedBaseUrl, keyToWrite));
    toml = setModelsDefault(toml, MODEL_SLOT);
    return toml;
  },
  reset: (existing) => {
    let toml = removeModelSection(existing);
    toml = clearModelsDefaultIfOurs(toml);
    return toml;
  },
  postExtras: () => ({ modelSlot: MODEL_SLOT }),
  deleteExtras: ({ path }) => ({ configPath: path }),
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
