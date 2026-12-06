/**
 * One GET/POST/DELETE handler for every CLI tool settings route (#2287).
 *
 * A route supplies a declarative descriptor:
 *
 * - `id`: lowercase tool id, used for `which <id>` and in log/error text ("<id> settings").
 * - `displayName`: shown in user messages ("<displayName> settings applied successfully!").
 * - `resolvePath()`: async or sync; the config file to read and write.
 * - `format`: one of the FORMATS keys ("json", "jsonc", "json-tolerant-status", ...).
 * - `providerKey`: dotted path to the provider entry DurinDoor owns inside the config.
 * - `secretFields`: config keys holding credentials; always redacted in GET.
 * - `isConfigured(raw, config)`: whether the file already points at DurinDoor.
 * - `apply(existing, body)`: async or sync; returns the full object to write.
 * - `reset(existing)`: returns the object to write, or null when nothing changes.
 * - `resetOnlyWhenConfigured`: refuse to touch a file `isConfigured` does not claim.
 * - `removeWhenEmpty`: delete the file instead of writing `{}` on reset.
 * - `messages`: optional overrides for `notInstalled`, `applied`, `reset` and `noConfig`.
 *
 * Reads go through readExistingConfig (refuses to overwrite an unparseable file) and writes
 * through writeConfigAtomic (refuses a file owned by another uid, CLI_CONFIG_FOREIGN_OWNER).
 * Both failures surface as a 500 carrying the error message, as the per-route copies did.
 *
 * Every tool owns its own merge policy; this module owns the parts that must not drift:
 * install detection, config parsing (one JSONC stripper, see ./jsonc), atomic writes,
 * secret redaction and the response envelope.
 */

import { NextResponse } from "next/server";
import fs from "fs/promises";
import path from "path";
import os from "os";
import { exec } from "child_process";
import { promisify } from "util";
import { parseTOML, stringifyTOML } from "confbox";
import { parse as parseJsoncTree } from "jsonc-parser";
import { redactSecrets, REDACTED_SECRET } from "@/shared/utils/secretRedaction";
import { isFunction, isObject } from "@/shared/utils/typeChecks";
import { readExistingConfig, writeConfigAtomic } from "@/lib/cliTools/readExistingConfig";
import { parseJsonc } from "@/lib/cliTools/jsonc";

const execAsync = promisify(exec);

export const isPlainObject = (value) => value !== null && isObject(value) && !Array.isArray(value);

const asObject = (parsed) => {
  if (!isPlainObject(parsed)) throw new Error("expected an object");
  return parsed;
};

const asArray = (parsed) => {
  if (!Array.isArray(parsed)) throw new Error("expected an array");
  return parsed;
};

const jsonStringify = (value) => JSON.stringify(value, null, 2);

/**
 * Parse JSONC with comments and trailing commas (jsonc-parser). Any reported error, or a
 * non-object root, refuses the file instead of rewriting it.
 */
const parseJsoncTreeObject = (raw) => {
  const errors = [];
  const parsed = parseJsoncTree(raw, errors, { allowTrailingComma: true, disallowComments: false });
  if (errors.length > 0 || !isPlainObject(parsed)) {
    throw new Error("Invalid JSONC config; refusing to overwrite it");
  }
  return parsed;
};

/**
 * `parseStatus` feeds GET only: JSON status reads accept any JSON value, TOML reads require
 * a table. `parse` guards writes and must yield a plain object (or the shape the route
 * declares). `empty` is the value a missing file contributes.
 *
 * The `*-tolerant-status` entries read a status leniently (trailing commas) but still refuse
 * a lenient file on the write path, which is what the per-route copies did.
 */
const FORMATS = {
  json: {
    parseStatus: (raw) => JSON.parse(raw),
    parse: (raw) => asObject(JSON.parse(raw)),
    stringify: jsonStringify,
    empty: () => ({}),
  },
  jsonc: {
    parseStatus: (raw) => parseJsonc(raw),
    parse: (raw) => asObject(parseJsonc(raw)),
    stringify: jsonStringify,
    empty: () => ({}),
  },
  "json-tolerant-status": {
    parseStatus: (raw) => parseJsonc(raw),
    parse: (raw) => asObject(JSON.parse(raw)),
    stringify: jsonStringify,
    empty: () => ({}),
  },
  "json-value": {
    parseStatus: (raw) => JSON.parse(raw),
    parse: (raw) => JSON.parse(raw),
    stringify: jsonStringify,
    empty: () => [],
  },
  "json-value-tolerant-status": {
    parseStatus: (raw) => parseJsonc(raw),
    parse: (raw) => JSON.parse(raw),
    stringify: jsonStringify,
    empty: () => [],
  },
  "json-array": {
    parseStatus: (raw) => JSON.parse(raw),
    parse: (raw) => asArray(JSON.parse(raw)),
    stringify: jsonStringify,
    empty: () => [],
  },
  "json-array-tolerant-status": {
    parseStatus: (raw) => parseJsonc(raw),
    parse: (raw) => asArray(JSON.parse(raw)),
    stringify: jsonStringify,
    empty: () => [],
  },
  "jsonc-comments": {
    parseStatus: (raw) => parseJsoncTreeObject(raw),
    parse: (raw) => parseJsoncTreeObject(raw),
    stringify: jsonStringify,
    empty: () => ({}),
  },
  toml: {
    parseStatus: (raw) => asObject(parseTOML(raw)),
    parse: (raw) => asObject(parseTOML(raw)),
    stringify: (value) => stringifyTOML(value),
    empty: () => ({}),
  },
  text: {
    parseStatus: (raw) => raw,
    parse: (raw) => raw,
    stringify: (value) => String(value),
    empty: () => "",
  },
};

/** Append `/v1` unless the base URL already ends with it. */
export const withV1 = (baseUrl) => (baseUrl.endsWith("/v1") ? baseUrl : `${baseUrl}/v1`);

const redactFields = (value, fields) => {
  if (Array.isArray(value)) return value.map((child) => redactFields(child, fields));
  if (!isPlainObject(value)) return value;
  return Object.fromEntries(Object.entries(value).map(([key, child]) => [
    key,
    fields.has(key) && child != null && child !== "" ? REDACTED_SECRET : redactFields(child, fields),
  ]));
};

/** Read a dotted path such as `models.providers.9router` out of a parsed config. */
const readPath = (value, dottedKey) => {
  let current = value;
  for (const key of String(dottedKey).split(".")) {
    if (current == null || !isObject(current)) return undefined;
    current = current[key];
  }
  return current;
};

/**
 * @param {object} descriptor see the module comment
 * @returns {{ GET: () => Promise<Response>, POST: (request: Request) => Promise<Response>, DELETE: () => Promise<Response> }}
 */
export function createSettingsRoute(descriptor) {
  const {
    id,
    displayName,
    resolvePath,
    format: formatName = "json",
    header = "",
    secretFields = [],
    redact: redactor = redactSecrets,
    providerKey,
    isConfigured: isConfiguredHook,
    apply,
    reset,
    resetOnlyWhenConfigured = false,
    removeWhenEmpty = false,
    messages = {},
    configKey = "config",
    pathKey = "configPath",
    requiresBaseUrl = true,
    includePathInPost = true,
    omitConfigWhenMissing = false,
    resetOnMissing = false,
    tolerantStatus = true,
    read: readConfig = readExistingConfig,
    errorMessages = {},
    errorStatuses = {},
    log = {},
    validate,
    transformConfig,
    getExtras,
    postExtras,
    deleteExtras,
    isInstalled: isInstalledHook,
    installFallbackPaths = [],
    binary,
    write,
    patch,
  } = descriptor;
  const format = FORMATS[formatName];
  if (!format) throw new Error(`Unknown CLI config format: ${formatName}`);
  const secrets = new Set(secretFields);

  // Per-route error text. The default keeps the message of the failure, which is what
  // the shared handler always did; a route may narrow it to its own wording.
  const errorText = {
    check: (error) => `Failed to check ${id} settings`,
    update: (error) => error.message || `Failed to update ${id} settings`,
    reset: (error) => error.message || `Failed to reset ${id} settings`,
    ...errorMessages,
  };
  const errorStatus = {
    check: () => 500,
    update: () => 500,
    reset: () => 500,
    ...errorStatuses,
  };
  // A route that must not echo a failure (a request body can carry a secret) owns its own
  // log line; the default keeps the message of the failure.
  const logFailure = {
    check: (error) => console.log(`Error checking ${id} settings:`, error),
    update: (error) => console.log(`Error updating ${id} settings:`, error.message),
    reset: (error) => console.log(`Error resetting ${id} settings:`, error.message),
    ...log,
  };

  const isConfigured = isConfiguredHook
    ?? ((_raw, config) => (providerKey ? Boolean(readPath(config, providerKey)) : false));

  /**
   * Write the config file. A route may take over the exact bytes (a JSONC file whose
   * comments must survive, or a document this tool writes itself) through the `write` hook;
   * everything else is encoded with the file's format.
   *
   * The hook receives two writers, so the contract stays explicit: `writeValue` encodes a
   * config value with the file's format, `writeText` writes the exact bytes it is given.
   */
  const writeConfig = async (ctx, next) => {
    const writeText = async (text) => {
      await fs.mkdir(path.dirname(ctx.path), { recursive: true });
      await writeConfigAtomic(ctx.path, text, "utf-8");
    };
    const writeValue = async (value) => writeText(format.stringify(value));
    if (isFunction(write)) {
      await write({ ...ctx, writeText, writeValue, stringify: (value) => format.stringify(value) }, next);
      return;
    }
    // The header belongs to an applied file only; a reset rewrites the file as it was.
    const content = ctx.stage === "reset" ? format.stringify(next) : header + format.stringify(next);
    await writeText(content);
  };

  const isInstalled = async () => {
    if (isFunction(isInstalledHook)) return isInstalledHook();
    try {
      await execAsync(os.platform() === "win32" ? `where ${binary || id}` : `which ${binary || id}`, { windowsHide: true });
      return true;
    } catch {
      // No binary on PATH: the tool still counts as installed when one of its own
      // directories or config files is present.
      for (const candidate of [...installFallbackPaths, await resolvePath()]) {
        try {
          await fs.access(candidate);
          return true;
        } catch {
          /* try the next candidate */
        }
      }
      return false;
    }
  };

  /** GET — report install state, redacted config, and whether DurinDoor is configured. */
  async function GET() {
    try {
      if (!(await isInstalled())) {
        const configFields = omitConfigWhenMissing ? {} : { [configKey]: null };
        return NextResponse.json({
          installed: false,
          ...configFields,
          message: messages.notInstalled ?? `${displayName} CLI is not installed`,
        });
      }
      const configPath = await resolvePath();
      if (configPath === null || configPath === undefined) {
        const extras = isFunction(getExtras) ? await getExtras(null, null, { path: null }) : {};
        return NextResponse.json({
          installed: true,
          [configKey]: null,
          has9Router: false,
          [pathKey]: null,
          ...extras,
        });
      }
      let raw = null;
      let config = null;
      if (!tolerantStatus) {
        // A strict status read reports an unparseable config instead of hiding it.
        config = await readConfig(configPath, (content) => {
          raw = content;
          return format.parse(content);
        });
        if (config === null || config === undefined) raw = null;
      } else {
        try {
          raw = await fs.readFile(configPath, "utf-8");
        } catch {
          /* an absent config reads as unconfigured */
        }
        if (raw !== null) {
          try {
            config = format.parseStatus(raw);
          } catch {
            /* an unparseable config reads as unconfigured */
          }
        }
      }
      const display = isFunction(transformConfig) ? transformConfig(config, raw) : config;
      const extras = isFunction(getExtras) ? await getExtras(config, raw, { path: configPath }) : {};
      return NextResponse.json({
        installed: true,
        [configKey]: redactFields(redactor(display), secrets),
        has9Router: isConfigured(raw, config),
        [pathKey]: configPath,
        ...extras,
      });
    } catch (error) {
      logFailure.check(error);
      return NextResponse.json({ error: errorText.check(error) }, { status: errorStatus.check(error) });
    }
  }

  /** POST — merge DurinDoor settings; refuses to overwrite an unparseable or foreign-owned file. */
  async function POST(request) {
    let body;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
    }

    const input = body || {};
    if (requiresBaseUrl && !input.baseUrl) {
      return NextResponse.json({ error: "baseUrl is required" }, { status: 400 });
    }
    if (isFunction(validate)) {
      const invalid = validate(input);
      if (invalid) return NextResponse.json({ error: invalid.error }, { status: invalid.status ?? 400 });
    }

    try {
      const configPath = await resolvePath();
      let raw = null;
      const existing = configPath === null || configPath === undefined
        ? format.empty()
        : (await readConfig(configPath, (content) => {
          raw = content;
          return format.parse(content);
        })) ?? format.empty();
      // The apply step and the write step share one context, so a route can hand the
      // files it prepared to the writer.
      const ctx = { path: configPath, raw, body: input, stage: "apply" };
      const updated = await apply(existing, input, ctx);

      await writeConfig(ctx, updated);

      const pathFields = includePathInPost ? { [pathKey]: configPath } : {};
      const extras = isFunction(postExtras) ? await postExtras(ctx) : {};
      return NextResponse.json({
        success: true,
        message: messages.applied ?? `${displayName} settings applied successfully!`,
        ...pathFields,
        ...extras,
      });
    } catch (error) {
      logFailure.update(error);
      return NextResponse.json({ error: errorText.update(error) }, { status: errorStatus.update(error) });
    }
  }

  /** DELETE — remove only what DurinDoor wrote; keep everything else. */
  async function DELETE(request) {
    try {
      const configPath = await resolvePath();
      if (configPath === null || configPath === undefined) {
        return NextResponse.json({ success: true, message: messages.noConfig ?? "No config file to reset" });
      }
      let raw = "";
      const existing = await readConfig(configPath, (content) => {
        raw = content;
        return format.parse(content);
      });
      // Only a missing file counts as "nothing to reset"; an existing file that holds an
      // empty value is still reset (and rewritten) by the route.
      if ((existing === null || existing === undefined) && !resetOnMissing) {
        return NextResponse.json({ success: true, message: messages.noConfig ?? "No config file to reset" });
      }
      if (resetOnlyWhenConfigured && !isConfigured(raw, existing)) {
        return NextResponse.json({ success: true, message: `${displayName} is not configured for DurinDoor` });
      }

      const ctx = { path: configPath, raw, request, message: null };
      const next = await reset(existing ?? format.empty(), ctx);
      if (next && removeWhenEmpty && Object.keys(next).length === 0) {
        await fs.rm(configPath, { force: true });
      } else if (next) {
        await writeConfig({ ...ctx, existing, stage: "reset" }, next);
      }

      const extras = isFunction(deleteExtras) ? await deleteExtras(ctx) : {};
      return NextResponse.json({
        success: true,
        message: ctx.message ?? messages.reset ?? `DurinDoor removed from ${displayName}`,
        ...extras,
      });
    } catch (error) {
      logFailure.reset(error);
      return NextResponse.json({ error: errorText.reset(error) }, { status: errorStatus.reset(error) });
    }
  }

  // A tool may own a second write verb (a partial update) next to GET/POST/DELETE.
  const PATCH = isFunction(patch) ? (request) => patch(request) : undefined;

  return PATCH ? { GET, POST, DELETE, PATCH } : { GET, POST, DELETE };
}
