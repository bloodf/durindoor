"use server";

/**
 * OpenCode settings route.
 *
 * `$XDG_CONFIG_HOME/opencode/opencode.jsonc` (or `opencode.json`) holds the provider list.
 * Apply writes the DurinDoor provider, reset removes it (or one of its models), and a
 * partial update clears the active model. The file is JSONC, so every write edits the
 * existing document and its comments survive.
 */

import { NextResponse } from "next/server";
import fs from "fs/promises";
import { ALIAS_TO_ID } from "@/shared/constants/providers";
import { getThinkingLevels } from "open-sse/providers/thinkingLevels.js";
import { getModelsByProviderId } from "open-sse/config/providerModels.js";
import { isEffortSuffixedVariantOfListedId } from "@/shared/utils/effortSuffixedId.js";
import { isString } from "../../../../shared/utils/typeChecks.js";
import { resolveModelDisplayName } from "@/shared/utils/modelDisplayName";
import { modifyOpenCodeConfig, parseOpenCodeConfig } from "@/shared/services/opencodeConfig";
import { writeConfigAtomic } from "@/lib/cliTools/readExistingConfig";
import { redactSecrets } from "@/shared/utils/secretRedaction";
import { createSettingsRoute } from "@/lib/cliTools/settingsRoute";
import { CLI_SETTINGS_DESCRIPTORS } from "@/lib/cliTools/settingsDescriptors";

const descriptor = CLI_SETTINGS_DESCRIPTORS.opencode;

const PROVIDER_ID = "9router";

/** Read the config the way this route always has: a missing file is "nothing to reset". */
const readOpenCodeConfig = async (configPath, parse) => {
  let raw;
  try {
    raw = await fs.readFile(configPath, "utf-8");
  } catch (error) {
    if (error?.code === "ENOENT") return null;
    throw error;
  }
  // An empty file is an empty config, not a broken one.
  if (!raw.trim()) return parse("{}");
  return parse(raw);
};

const route = createSettingsRoute({
  ...descriptor,
  // The status response returns this tool's config tree; it is redacted here.
  redact: (value) => redactSecrets(value),
  requiresBaseUrl: false,
  tolerantStatus: false,
  read: readOpenCodeConfig,
  validate: (body) => {
    const modelsArray = Array.isArray(body?.models) ? body.models : (isString(body?.model) ? [body.model] : []);
    if (!body?.baseUrl || modelsArray.length === 0) {
      return { error: "baseUrl and at least one model are required" };
    }
    return null;
  },
  errorMessages: {
    check: () => "Failed to check opencode settings",
    update: (error) => {
      const message = String(error?.message || "");
      return message.includes("invalid JSONC") || message.includes("refusing to overwrite")
        ? message
        : "Failed to apply settings";
    },
    reset: () => "Failed to reset opencode settings",
  },
  messages: {
    ...descriptor.messages,
    applied: "OpenCode settings applied successfully!",
    reset: "DurinDoor settings removed from OpenCode",
    noConfig: "No config file to reset",
  },
  getExtras: (config) => {
    const providerConfig = config?.provider?.[PROVIDER_ID];
    const modelMap = providerConfig?.models || {};
    return {
      opencode: {
        models: Object.keys(modelMap),
        activeModel: config?.model?.startsWith(`${PROVIDER_ID}/`) ? config.model.replace(/^9router\//, "") : null,
        baseURL: providerConfig?.options?.baseURL || null
      }
    };
  },
  /** The config is edited in place, so its comments and formatting survive. */
  write: ({ writeText }, next) => writeText(next),
  /**
   * Apply DurinDoor as openai-compatible provider (multi-model support)
   */
  apply: (existing, { baseUrl, apiKey, model, models, activeModel, subagentModel }, { raw }) => {
    const modelsArray = Array.isArray(models) ? models.slice() : isString(model) ? [model] : [];

    let next = raw ?? "{}";
    const normalizedBaseUrl = baseUrl.endsWith("/v1") ? baseUrl : `${baseUrl}/v1`;
    const effectiveSubagentModel = subagentModel || modelsArray[0];
    const existingProvider = existing?.provider?.[PROVIDER_ID] || {};
    const keyToUse = apiKey || existingProvider.options?.apiKey || "sk_durindoor";

    next = modifyOpenCodeConfig(next, ["provider", PROVIDER_ID, "npm"], existingProvider.npm || "@ai-sdk/openai-compatible");
    next = modifyOpenCodeConfig(next, ["provider", PROVIDER_ID, "options", "baseURL"], normalizedBaseUrl);
    next = modifyOpenCodeConfig(next, ["provider", PROVIDER_ID, "options", "apiKey"], keyToUse);
    for (const m of modelsArray) {
      if (!m || !isString(m)) continue;
      const saved = Object.hasOwn(existingProvider.models || {}, m) ? existingProvider.models[m] : null;
      const modelPath = ["provider", PROVIDER_ID, "models", m];
      if (!saved) {
        next = modifyOpenCodeConfig(next, modelPath, {
          name: resolveModelDisplayName(m),
          modalities: { input: ["text", "image"], output: ["text"] }
        });
      }
      if (saved) {
        // Preserve curated names and metadata; replace only absent/raw-ID labels.
        next = modifyOpenCodeConfig(next, [...modelPath, "name"], resolveModelDisplayName(m, saved.name));
      }
      const separator = m.indexOf("/");
      if (separator <= 0 || Object.hasOwn(saved || {}, "variants")) continue;
      const alias = m.slice(0, separator);
      // An effort alias (`cx/gpt-5.4-high`) takes no variants: its id fixes the effort.
      const knownIds = new Set([...modelsArray, ...getModelsByProviderId(alias).map((row) => `${alias}/${row.id}`)]);
      if (isEffortSuffixedVariantOfListedId(m, knownIds)) continue;
      const provider = Object.hasOwn(ALIAS_TO_ID, alias) ? ALIAS_TO_ID[alias] : alias;
      const levels = getThinkingLevels(provider, m.slice(separator + 1));
      if (levels?.length) {
        const variants = Object.fromEntries(levels.map((level) => [level, { reasoningEffort: level }]));
        next = modifyOpenCodeConfig(next, [...modelPath, "variants"], variants);
      }
    }
    if (activeModel === "") {
      next = modifyOpenCodeConfig(next, ["model"], "");
    } else {
      const finalActive = activeModel || modelsArray[0];
      if (finalActive) next = modifyOpenCodeConfig(next, ["model"], `${PROVIDER_ID}/${finalActive}`);
    }
    next = modifyOpenCodeConfig(next, ["agent", "explorer"], {
      description: "Fast explorer subagent for codebase exploration",
      mode: "subagent",
      model: `${PROVIDER_ID}/${effectiveSubagentModel}`
    });

    return next;
  },
  /**
   * Remove the 9Router provider, or one specific model from it.
   */
  reset: (existing, ctx) => {
    const source = ctx.raw ?? "";
    if (!source) return null;
    const config = existing;

    const { searchParams } = new URL(ctx.request?.url ?? "http://localhost/");
    const modelToRemove = searchParams.get("model");

    let next = source;
    let mutated = false;
    const provider = config?.provider?.[PROVIDER_ID];
    if (modelToRemove) {
      if (provider?.models?.[modelToRemove]) {
        const remaining = Object.keys(provider.models).filter((model) => model !== modelToRemove);
        if (remaining.length === 0) {
          next = modifyOpenCodeConfig(next, ["provider", PROVIDER_ID], undefined);
          if (config.model?.startsWith(`${PROVIDER_ID}/`)) next = modifyOpenCodeConfig(next, ["model"], undefined);
          mutated = true;
        } else {
          next = modifyOpenCodeConfig(next, ["provider", PROVIDER_ID, "models", modelToRemove], undefined);
          if (config.model === `${PROVIDER_ID}/${modelToRemove}`) {
            next = modifyOpenCodeConfig(next, ["model"], `${PROVIDER_ID}/${remaining[0]}`);
          }
          mutated = true;
        }
      }
    } else {
      next = modifyOpenCodeConfig(next, ["provider", PROVIDER_ID], undefined);
      if (config?.model?.startsWith(`${PROVIDER_ID}/`)) next = modifyOpenCodeConfig(next, ["model"], undefined);
      if (config?.agent?.explorer?.model?.startsWith(`${PROVIDER_ID}/`)) {
        next = modifyOpenCodeConfig(next, ["agent", "explorer"], undefined);
        if (Object.keys(config.agent).length === 1) next = modifyOpenCodeConfig(next, ["agent"], undefined);
      }
      mutated = true;
    }

    if (!mutated) {
      ctx.message = "Nothing to remove";
      return null;
    }

    ctx.message = modelToRemove ? `Model "${modelToRemove}" removed` : "DurinDoor settings removed from OpenCode";
    return next;
  },
  /** PATCH — update specific settings (e.g., clear active model) */
  patch: async (request) => {
    try {
      const { clearActiveModel } = await request.json();
      const configPath = await descriptor.resolvePath();
      let source = "";
      try {
        source = await fs.readFile(configPath, "utf-8");
      } catch (error) {
        if (error?.code !== "ENOENT") throw error;
      }
      if (!source) return NextResponse.json({ success: true, message: "No config file found" });

      if (clearActiveModel === true) {
        const config = parseOpenCodeConfig(source);
        if (config.model?.startsWith(`${PROVIDER_ID}/`)) {
          const next = modifyOpenCodeConfig(source, ["model"], "");
          await writeConfigAtomic(configPath, next);
        }
      }

      return NextResponse.json({ success: true, message: "Settings updated" });
    } catch (error) {
      console.log("Error patching opencode settings:", error);
      return NextResponse.json({ error: "Failed to patch settings" }, { status: 500 });
    }
  },
});

export async function GET() {
  return route.GET();
}

export async function POST(request) {
  return route.POST(request);
}

export async function PATCH(request) {
  return route.PATCH(request);
}

export async function DELETE(request) {
  return route.DELETE(request);
}
