"use server";

/**
 * Claude Code settings route.
 *
 * `~/.claude/settings.json` carries an `env` block. Apply merges the caller's env into the
 * existing one, normalizes `ANTHROPIC_BASE_URL` to a single `/v1` suffix and strips the
 * DurinDoor provider prefix (`cc/`) from the `ANTHROPIC_DEFAULT_*_MODEL` values, which
 * Claude Code forwards verbatim to Anthropic. Reset removes exactly the keys DurinDoor owns.
 *
 * The shared handler owns the parse, the atomic write, the redaction and the response
 * envelope; this file owns the merge policy.
 */

import { isObject, isString } from "../../../../shared/utils/typeChecks.js";
import { redactSecrets } from "@/shared/utils/secretRedaction";
import { createSettingsRoute } from "@/lib/cliTools/settingsRoute";
import { CLI_SETTINGS_DESCRIPTORS } from "@/lib/cliTools/settingsDescriptors";

const descriptor = CLI_SETTINGS_DESCRIPTORS.claude;

// Fields to remove when resetting
const RESET_ENV_KEYS = [
  "ANTHROPIC_BASE_URL",
  "ANTHROPIC_AUTH_TOKEN",
  "ANTHROPIC_DEFAULT_OPUS_MODEL",
  "ANTHROPIC_DEFAULT_SONNET_MODEL",
  "ANTHROPIC_DEFAULT_HAIKU_MODEL",
  "ANTHROPIC_DEFAULT_FABLE_MODEL",
  "API_TIMEOUT_MS",
  "CLAUDE_CODE_MAX_CONTEXT_TOKENS"];

// Strip the DurinDoor provider prefix (e.g. "cc/") from the ANTHROPIC_DEFAULT_*_MODEL
// values. These vars are read by Claude Code and embedded verbatim into the Task tool /
// subagent schema's `model` field, which is forwarded straight to Anthropic. A
// "cc/claude-opus-4-8" value is rejected by Anthropic with a 400 (#2642). The bare model id
// ("claude-opus-4-8") still routes correctly through DurinDoor, so the prefix must not be
// persisted into Claude Code's settings.
const MODEL_ENV_KEYS = [
  "ANTHROPIC_DEFAULT_OPUS_MODEL",
  "ANTHROPIC_DEFAULT_SONNET_MODEL",
  "ANTHROPIC_DEFAULT_HAIKU_MODEL",
  "ANTHROPIC_DEFAULT_FABLE_MODEL"];

const refusedToClobber = (error) => String(error?.message || "").includes("refusing to overwrite it");

const route = createSettingsRoute({
  ...descriptor,
  // The status response returns this tool's config tree; it is redacted here.
  redact: (value) => redactSecrets(value),
  requiresBaseUrl: false,
  includePathInPost: false,
  validate: (body) => (body?.env && isObject(body.env) ? null : { error: "Invalid env object" }),
  errorMessages: {
    update: (error) => (refusedToClobber(error) ? error.message : "Failed to update claude settings"),
    reset: (error) => (refusedToClobber(error) ? error.message : "Failed to reset claude settings"),
  },
  messages: {
    ...descriptor.messages,
    applied: "Settings updated successfully",
    reset: "Settings reset successfully",
    noConfig: "No settings file to reset",
  },
  apply: (currentSettings, { env, maxContextTokens }) => {
    const nextEnv = { ...env };

    // Normalize ANTHROPIC_BASE_URL to ensure a single /v1 suffix
    if (nextEnv.ANTHROPIC_BASE_URL) {
      const trimmedBaseUrl = nextEnv.ANTHROPIC_BASE_URL.replace(/\/+$/, "");
      nextEnv.ANTHROPIC_BASE_URL = trimmedBaseUrl.endsWith("/v1")
        ? trimmedBaseUrl
        : `${trimmedBaseUrl}/v1`;
    }

    for (const key of MODEL_ENV_KEYS) {
      if (isString(nextEnv[key])) {
        nextEnv[key] = nextEnv[key].replace(/^cc\//, "");
      }
    }

    // Keep an existing token (real key or earlier config); only add when absent — Reset clears it.
    if (currentSettings.env?.ANTHROPIC_AUTH_TOKEN) {
      delete nextEnv.ANTHROPIC_AUTH_TOKEN;
    }

    // Merge new env with existing settings
    const newSettings = {
      ...currentSettings,
      hasCompletedOnboarding: true,
      env: {
        ...(currentSettings.env || {}),
        ...nextEnv
      }
    };

    // CLAUDE_CODE_MAX_CONTEXT_TOKENS — only set when a concrete value is chosen;
    // "Default" removes the key so Claude Code falls back to the model's window.
    if (maxContextTokens) {
      newSettings.env.CLAUDE_CODE_MAX_CONTEXT_TOKENS = String(maxContextTokens);
    } else {
      delete newSettings.env.CLAUDE_CODE_MAX_CONTEXT_TOKENS;
    }

    return newSettings;
  },
  reset: (currentSettings) => {
    const next = { ...currentSettings };
    if (next.env) {
      RESET_ENV_KEYS.forEach((key) => {
        delete next.env[key];
      });

      // Clean up empty env object
      if (Object.keys(next.env).length === 0) {
        delete next.env;
      }
    }
    return next;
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
