import fs from "fs/promises";
import path from "path";
import os from "os";
import { parseTOML } from "confbox";
import { assertWriterOwnsTarget, readExistingConfig } from "./readExistingConfig";
import { isRecord, isString } from "@/shared/utils/typeChecks";

export const profileDirectory = () => path.join(os.homedir(), ".codex");
export const validProfileName = name => isString(name) && /^[a-z0-9_-]{1,64}$/.test(name) && name !== "config";
export const cleanProfileName = name => isString(name) ? name.trim().toLowerCase() : "";
export const validProfileModel = model => isString(model) && model.trim().length > 0 && model.length <= 256 && !/[\x00-\x1f\x7f]/.test(model);
export const profilePaths = name => ({
  config: path.join(profileDirectory(), `${name}.config.toml`),
  catalog: path.join(profileDirectory(), `durindoor-profile-${name}-models.json`),
});

/** Profiles never follow links out of the operator's home or replace another uid's files. */
export async function guardProfilePaths(...targets) {
  for (const target of [os.homedir(), profileDirectory(), ...targets]) {
    await assertWriterOwnsTarget(target);
    try {
      const stat = await fs.lstat(target);
      if (stat.isSymbolicLink()) throw new Error("Linked profile paths are unsupported");
      if ([os.homedir(), profileDirectory()].includes(target) ? !stat.isDirectory() : !stat.isFile()) {
        throw new Error("Invalid profile path type");
      }
    } catch (error) { if (error.code !== "ENOENT") throw error; }
  }
}

export async function readProfile(file) {
  return readExistingConfig(file, raw => {
    const parsed = parseTOML(raw);
    if (!isRecord(parsed) || (parsed.model_provider != null && parsed.model_provider !== "9router") ||
        (parsed.model != null && !validProfileModel(parsed.model))) throw new Error("Unsupported profile shape");
    return parsed;
  });
}
