import { isString } from "@/shared/utils/typeChecks";
import { NextResponse } from "next/server";
import fs from "fs/promises";
import { stringifyTOML } from "confbox";
import { createFileTransaction } from "@/lib/cliTools/fileTransaction";
import { buildCodexModelCatalog, loadBundledCodexCatalog } from "@/lib/cliTools/codexModelCatalog";
import { parseContextWindow, applyCatalogContext } from "@/lib/cliTools/codexContext";
import { profileDirectory, validProfileName, cleanProfileName, validProfileModel, profilePaths, guardProfilePaths, readProfile } from "@/lib/cliTools/codexProfiles";

export const dynamic = "force-dynamic";
// Serialize profile mutations so a failed request cannot roll back a concurrent save.
let mutationQueue = Promise.resolve();
const serialize = operation => {
  const result = mutationQueue.then(operation);
  mutationQueue = result.catch(() => {});
  return result;
};
const failure = () => NextResponse.json({ error: "Could not access Codex profiles. Check file ownership and TOML, then retry." }, { status: 500 });
const summary = (name, config) => ({ name, model: config.model || "", contextWindow: config.model_context_window ?? null, command: `codex -p ${name}` });

// The existing /api/cli-tools management policy supplies scoped-operator and Origin gates.
export async function GET() {
  try {
    await guardProfilePaths();
    const entries = await fs.readdir(profileDirectory()).catch(error => { if (error.code === "ENOENT") return []; throw error; });
    const profiles = [];
    for (const entry of entries.sort()) {
      if (!entry.endsWith(".config.toml")) continue;
      const name = entry.slice(0, -12);
      if (!validProfileName(name)) continue;
      const { config } = profilePaths(name);
      await guardProfilePaths(config);
      const parsed = await readProfile(config);
      if (parsed) {
        parseContextWindow(parsed.model_context_window);
        profiles.push(summary(name, parsed));
      }
    }
    return NextResponse.json({ profiles });
  } catch { return failure(); }
}

export function POST(request) { return serialize(() => saveProfile(request)); }

async function saveProfile(request) {
  const files = createFileTransaction();
  try {
    const body = await request.json();
    const name = cleanProfileName(body.name);
    const model = isString(body.model) ? body.model.trim() : "";
    if (!validProfileName(name) || !validProfileModel(model)) return NextResponse.json({ error: "Use a profile name of 1–64 letters, digits, dashes or underscores (except config), and a model ID of up to 256 characters." }, { status: 400 });
    let context;
    try { context = parseContextWindow(body.contextWindow); } catch (error) { return NextResponse.json({ error: error.message }, { status: 400 }); }
    const paths = profilePaths(name);
    await guardProfilePaths(paths.config, paths.catalog);
    const parsed = await readProfile(paths.config) ?? {};
    if (context === null) delete parsed.model_context_window;
    else if (context !== undefined) parsed.model_context_window = context;
    parseContextWindow(parsed.model_context_window);
    // Each profile owns its own catalog: conflicting windows for the same slug cannot leak.
    const bundled = await loadBundledCodexCatalog();
    const catalog = applyCatalogContext(buildCodexModelCatalog(bundled, [{ id: model }]), model, parsed.model_context_window);
    if (!catalog.models.some(entry => entry.slug === model)) throw new Error("No usable catalog template");
    parsed.model = model;
    parsed.model_provider = "9router";
    parsed.model_catalog_json = paths.catalog;
    await fs.mkdir(profileDirectory(), { recursive: true, mode: 0o700 });
    await files.write(paths.catalog, JSON.stringify(catalog));
    await files.write(paths.config, stringifyTOML(parsed));
    return NextResponse.json({ success: true, profile: summary(name, parsed) });
  } catch { await files.rollback(); return failure(); }
}

export function DELETE(request) { return serialize(() => deleteProfile(request)); }

async function deleteProfile(request) {
  try {
    const { name: rawName } = await request.json();
    const name = cleanProfileName(rawName);
    if (!validProfileName(name)) return NextResponse.json({ error: "Invalid profile name" }, { status: 400 });
    const paths = profilePaths(name);
    await guardProfilePaths(paths.config, paths.catalog);
    const parsed = await readProfile(paths.config);
    if (!parsed) return NextResponse.json({ error: "Profile not found" }, { status: 404 });
    // Remove only the selected profile. Its catalog remains available to open Codex sessions.
    await fs.unlink(paths.config);
    return NextResponse.json({ success: true });
  } catch { return failure(); }
}
