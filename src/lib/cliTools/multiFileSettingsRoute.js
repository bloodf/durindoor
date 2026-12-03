import fs from "fs/promises";
import path from "path";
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
 * @param {{files: Object<string, {resolvePath: Function, createParent?: boolean}>}} options
 * @returns {{readFile: (key: string) => Promise<object|null>, writeFiles: (entries: Array<{key: string, value: object, bestEffort?: boolean}>) => Promise<void>}}
 */
export function createMultiFileSettingsRoute({ files }) {
  if (!plainObject(files)) throw new Error("Expected file descriptors");
  const descriptors = new Map(Object.entries(files).map(([key, descriptor]) => {
    if (!plainObject(descriptor) || !isFunction(descriptor.resolvePath) ||
        (descriptor.createParent !== undefined && ![true, false].includes(descriptor.createParent))) {
      throw new Error("Invalid file descriptor");
    }
    return [key, { ...descriptor }];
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
      return readExistingConfig(await resolve(descriptorFor(key)), parseObject);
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
        if (!plainObject(entry.value) ||
            (entry.bestEffort !== undefined && ![true, false].includes(entry.bestEffort))) {
          throw new Error("Invalid settings value or write policy");
        }
        return { ...entry, descriptor };
      });
      const prepared = [];
      for (const entry of bound) {
        const filePath = await resolve(entry.descriptor);
        await readExistingConfig(filePath, parseObject);
        await assertWriterOwnsTarget(filePath);
        let target;
        try {
          target = await fs.realpath(filePath);
        } catch (error) {
          if (error?.code !== "ENOENT") throw error;
        }
        if (target !== undefined) await assertWriterOwnsTarget(target);
        // Serialization failures also precede every mutation.
        const content = JSON.stringify(entry.value, null, 2);
        parseObject(content);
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
