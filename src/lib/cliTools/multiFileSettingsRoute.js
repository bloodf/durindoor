import fs from "fs/promises";
import path from "path";
import { parseTOML, stringifyTOML } from "confbox";
import { isFunction, isRecord, isString } from "@/shared/utils/typeChecks";
import { parseJsonc } from "./jsonc";
import { assertWriterOwnsTarget, readExistingConfig, writeConfigAtomic } from "./readExistingConfig";

const plainObject = (value) => isRecord(value) &&
  [Object.prototype, null].includes(Object.getPrototypeOf(value));

const parseObject = (raw) => {
  const value = parseJsonc(raw);
  if (!plainObject(value)) throw new Error("Expected a JSON object");
  return value;
};

const asArray = (raw) => {
  const value = JSON.parse(raw);
  if (!Array.isArray(value)) throw new Error("Expected a JSON array");
  return value;
};

const jsonStringify = (value) => JSON.stringify(value, null, 2);

/**
 * Per-file encodings. The default ("jsonc") keeps the historic behaviour: a JSON object
 * that tolerates trailing commas. A file may also be strict JSON, a JSON array, TOML or
 * plain text.
 */
const FILE_FORMATS = {
  json: {
    parse: (raw) => {
      const value = JSON.parse(raw);
      if (!plainObject(value)) throw new Error("Expected a JSON object");
      return value;
    },
    parseStatus: (raw) => JSON.parse(raw),
    stringify: jsonStringify,
  },
  jsonc: {
    parse: parseObject,
    parseStatus: (raw) => parseJsonc(raw),
    stringify: jsonStringify,
  },
  "json-array": {
    parse: asArray,
    parseStatus: (raw) => JSON.parse(raw),
    stringify: jsonStringify,
  },
  "json-array-tolerant-status": {
    parse: asArray,
    parseStatus: (raw) => parseJsonc(raw),
    stringify: jsonStringify,
  },
  toml: {
    parse: (raw) => {
      const value = parseTOML(raw);
      if (!plainObject(value)) throw new Error("Expected a TOML table");
      return value;
    },
    parseStatus: (raw) => parseTOML(raw),
    stringify: (value) => stringifyTOML(value),
  },
  text: {
    parse: (raw) => raw,
    parseStatus: (raw) => raw,
    stringify: (value) => String(value),
  },
};

// Ordinary write-stage I/O codes tolerated for bestEffort entries only.
const OPTIONAL_WRITE_STAGE_CODES = new Set([
  "EACCES", "EPERM", "EROFS", "ENOSPC", "EDQUOT", "EIO", "EBUSY", "ENOENT", "ENOTDIR", "EISDIR",
]);

/**
 * Shared file adapter for multi-file CLI settings routes (#2287).
 * GET/POST/DELETE responses, redaction and config mutations remain caller-owned.
 * Paths resolve on each call. Reads return null only for missing files; malformed
 * JSONC and other read failures refuse replacement. All entries are preflighted
 * before directory creation or ordered atomic writes. This is not a transaction:
 * a required write failure may leave earlier writes applied; its original error
 * is propagated. No config values or error payloads are logged here.
 * A bestEffort entry is optional at the write stage only: after every entry passes
 * read/parse/ownership/serialization preflight, its mkdir/atomic write may fail with
 * an ordinary I/O code (including late ENOENT/ENOTDIR/EISDIR, such as a dangling
 * symlink to a missing folder) and later entries continue. Preflight failures,
 * ELOOP, ownership/parse refusals and required-entry errors always propagate.
 *
 * Each file declares its own `format` ("jsonc" by default) and may set `createParent: false`
 * to forbid creating the parent directory. A write entry carries either `value` (encoded
 * with the file's format) or `content` (exact bytes, used where a tool's own writer owns
 * the formatting).
 *
 * @param {{files: Object<string, {resolvePath: Function, format?: string, createParent?: boolean}>}} options
 * @returns {{readFile: (key: string) => Promise<object|null>, readStatus: (key: string) => Promise<{raw: string|null, parsed: unknown|null}>, writeFiles: (entries: Array<{key: string, value?: object, content?: string, bestEffort?: boolean}>) => Promise<void>, path: (key: string) => Promise<string>}}
 */
export function createMultiFileSettingsRoute({ files }) {
  if (!plainObject(files)) throw new Error("Expected file descriptors");
  const descriptors = new Map(Object.entries(files).map(([key, descriptor]) => {
    if (!plainObject(descriptor) || !isFunction(descriptor.resolvePath) ||
        (descriptor.createParent !== undefined && ![true, false].includes(descriptor.createParent))) {
      throw new Error("Invalid file descriptor");
    }
    const format = FILE_FORMATS[descriptor.format ?? "jsonc"];
    if (!format) throw new Error("Unknown settings file format");
    return [key, { ...descriptor, format }];
  }));
  const descriptorFor = (key) => {
    if (!isString(key) || !descriptors.has(key)) throw new Error("Unknown settings file key");
    return descriptors.get(key);
  };
  const resolve = async (descriptor) => {
    const filePath = await descriptor.resolvePath();
    if (!isString(filePath) || !filePath) throw new Error("Invalid settings file path");
    return filePath;
  };

  return {
    async readFile(key) {
      const descriptor = descriptorFor(key);
      return readExistingConfig(await resolve(descriptor), descriptor.format.parse);
    },
    /**
     * Read a file for a status response: a missing file and an unparseable file both read
     * as "no value", while any other read failure still propagates.
     */
    async readStatus(key) {
      const descriptor = descriptorFor(key);
      const filePath = await resolve(descriptor);
      let raw;
      try {
        raw = await fs.readFile(filePath, "utf-8");
      } catch (error) {
        if (error?.code === "ENOENT") return { raw: null, parsed: null };
        throw error;
      }
      try {
        return { raw, parsed: descriptor.format.parseStatus(raw) };
      } catch {
        return { raw, parsed: null };
      }
    },
    async path(key) {
      return resolve(descriptorFor(key));
    },
    async writeFiles(entries) {
      if (!Array.isArray(entries)) throw new Error("Expected settings entries");
      const seen = new Set();
      // Validate bindings before invoking any resolver.
      const bound = entries.map((entry) => {
        if (!plainObject(entry)) throw new Error("Invalid settings entry");
        const descriptor = descriptorFor(entry.key);
        if (seen.has(entry.key)) throw new Error("Duplicate settings file key");
        seen.add(entry.key);
        if (entry.bestEffort !== undefined && ![true, false].includes(entry.bestEffort)) {
          throw new Error("Invalid settings value or write policy");
        }
        const hasContent = isString(entry.content);
        const hasValue = Object.hasOwn(entry, "value");
        if (hasContent === hasValue) throw new Error("Invalid settings value or write policy");
        if (hasValue && !plainObject(entry.value)) throw new Error("Invalid settings value or write policy");
        return { ...entry, descriptor, hasContent };
      });
      const prepared = [];
      for (const entry of bound) {
        const filePath = await resolve(entry.descriptor);
        await readExistingConfig(filePath, entry.descriptor.format.parse);
        await assertWriterOwnsTarget(filePath);
        let target;
        try {
          target = await fs.realpath(filePath);
        } catch (error) {
          if (error?.code !== "ENOENT") throw error;
        }
        if (target !== undefined) await assertWriterOwnsTarget(target);
        // Serialization failures also precede every mutation.
        const content = entry.hasContent === false
          ? entry.descriptor.format.stringify(entry.value)
          : entry.content;
        if (entry.hasContent === false) entry.descriptor.format.parse(content);
        prepared.push({ ...entry, filePath, content });
      }
      for (const entry of prepared) {
        try {
          if (entry.descriptor.createParent !== false) {
            await fs.mkdir(path.dirname(entry.filePath), { recursive: true });
          }
          await writeConfigAtomic(entry.filePath, entry.content);
        } catch (error) {
          // Only ordinary OS failures raised by this mkdir/write stage are optional.
          // ENOENT/ENOTDIR/EISDIR here mean the path vanished or changed shape after
          // preflight (for example a dangling symlink whose target folder is missing).
          // ELOOP, ownership/parse refusals, unexpected errors and every preflight or
          // required-entry failure retain their original identity.
          if (!entry.bestEffort || !OPTIONAL_WRITE_STAGE_CODES.has(error?.code)) {
            throw error;
          }
        }
      }
    },
  };
}
