import { NextResponse } from "next/server";
import https from "https";
import { killAppProcesses, spawnUpdaterAndExit } from "@/lib/appUpdater";
import { UPDATER_CONFIG } from "@/shared/constants/config";
import { normalizeTargetVersion, formatUpdaterPackageSpec } from "@/shared/utils/updaterVersion";
import { isString } from "@/shared/utils/typeChecks";

/** Resolve the registry tip so the updater can install the exact version checked. */
function fetchLatestVersion() {
  return new Promise((resolve) => {
    const req = https.get(`https://registry.npmjs.org/${UPDATER_CONFIG.npmPackageName}/latest`, { timeout: 4000 }, (res) => {
      let data = "";
      res.on("data", (chunk) => { data += chunk; });
      res.on("end", () => {
        try {
          const version = JSON.parse(data).version || null;
          resolve(isString(version) ? version : null);
        } catch { resolve(null); }
      });
    });
    req.on("error", () => resolve(null));
    req.on("timeout", () => { req.destroy(); resolve(null); });
  });
}

/**
 * Whether the in-app npm updater may act on this install.
 *
 * `DURINDOOR_INSTALL_METHOD` unset, empty or exactly `npm` is an npm install.
 * Exactly `nix` (forced by the package wrappers) and every other non-empty value
 * mean something else owns the installed files, so the check fails closed. The
 * match is exact: no trimming or case folding.
 */
function isSelfUpdatableInstall() {
  const method = process.env.DURINDOOR_INSTALL_METHOD;
  return method === undefined || method === "" || method === "npm";
}

/**
 * POST /api/version/update: stop the app and hand off to the detached updater.
 *
 * A managed install (see `isSelfUpdatableInstall`) gets 403 before the request
 * body is read, with no registry lookup, process cleanup or updater spawn.
 * Otherwise a non-production run gets 403 and a malformed `version` gets 400.
 * The updater always receives an exact version: the requested one, or the one
 * resolved from the registry (502 if that fails). A failed process cleanup
 * returns 500 and spawns nothing.
 */
export async function POST(request) {
  if (!isSelfUpdatableInstall()) {
    return NextResponse.json(
      {
        success: false,
        message:
          "Auto-update is disabled because this install is not managed by npm. Update DurinDoor with the tool that installed it.",
      },
      { status: 403 }
    );
  }

  if (process.env.NODE_ENV !== "production") {
    return NextResponse.json(
      {
        success: false,
        message:
          "Auto-update only works with a production CLI install (not npm run dev). Use the manual install command instead.",
      },
      { status: 403 }
    );
  }

  let body = {};
  try {
    body = request ? await request.json() : {};
  } catch {
    body = {};
  }
  const targetVersion = normalizeTargetVersion(body?.version);
  if (targetVersion === null) {
    return NextResponse.json({ success: false, message: "Invalid DurinDoor version" }, { status: 400 });
  }

  let latestVersion = null;
  if (!targetVersion) {
    latestVersion = await fetchLatestVersion();
    if (!latestVersion) {
      return NextResponse.json({ success: false, message: "Could not resolve a pinned update version from the registry." }, { status: 502 });
    }
  }
  // Install the selected or checked exact version — never @latest.
  const installVersion = targetVersion || latestVersion;
  try {
    // Resolve and validate first so a failed lookup leaves the running app untouched.
    await killAppProcesses();
  } catch (error) {
    return NextResponse.json({
      success: false,
      message: `Update blocked because safe process cleanup failed: ${error.message}`,
    }, { status: 500 });
  }
  spawnUpdaterAndExit(targetVersion
    ? formatUpdaterPackageSpec(UPDATER_CONFIG.npmPackageName, targetVersion)
    : `${UPDATER_CONFIG.npmPackageName}@${latestVersion}`);

  return NextResponse.json({
    success: true,
    message: "Updater started. This app will exit shortly.",
    version: installVersion,
    statusUrl: `http://127.0.0.1:${UPDATER_CONFIG.statusPort}/update/status`,
  });
}
