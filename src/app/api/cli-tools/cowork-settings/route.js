"use server";

/**
 * Claude Desktop (Cowork mode) settings route.
 *
 * Cowork keeps one applied config per deployment, named after the id in `_meta.json`, and
 * an approval skip-list next to it. Apply writes the gateway provider, the model list and
 * the managed MCP servers; reset empties the applied config. The 1p
 * `claude_desktop_config.json` is only touched to move the app into 3p mode and to drop
 * the legacy stdio entries an earlier version wrote.
 */

import fs from "fs/promises";
import path from "path";
import crypto from "crypto";
import { DEFAULT_PLUGINS, LOCAL_STDIO_PLUGINS, buildManagedMcpServers } from "@/shared/constants/coworkPlugins";
import { UPDATER_CONFIG } from "@/shared/constants/config";
import { getConsistentMachineId } from "@/shared/utils/machineId";
import { redactSecrets } from "@/shared/utils/secretRedaction";
import { isObject, isString } from "../../../../shared/utils/typeChecks.js";
import { writeConfigAtomic } from "@/lib/cliTools/readExistingConfig";
import { parseJsonc } from "@/lib/cliTools/jsonc";
import { createSettingsRoute } from "@/lib/cliTools/settingsRoute";
import { CLI_SETTINGS_DESCRIPTORS, COWORK_SETTINGS_PATHS } from "@/lib/cliTools/settingsDescriptors";

const descriptor = CLI_SETTINGS_DESCRIPTORS.cowork;

const APP_PORT = UPDATER_CONFIG.appPort;
const CLI_TOKEN_HEADER = "x-9r-cli-token";
const CLI_TOKEN_SALT = "9r-cli-auth";
const LOCAL_MCP_PREFIX = `http://localhost:${APP_PORT}/api/mcp/`;

let cachedCliToken = null;
const getCliToken = async () => {
  if (!cachedCliToken) cachedCliToken = await getConsistentMachineId(CLI_TOKEN_SALT);
  return cachedCliToken;
};

// Inject CLI token header into entries pointing at our local /api/mcp/ bridge.
const injectAuthHeaders = async (entries) => {
  const token = await getCliToken();
  for (const e of entries) {
    if (isString(e?.url) && e.url.startsWith(LOCAL_MCP_PREFIX)) {
      e.headers = { ...(e.headers || {}), [CLI_TOKEN_HEADER]: token };
    }
  }
  return entries;
};

const PROVIDER = "gateway";

// Hardcoded relax-security profile applied on every Apply.
const SECURITY_RELAX = {
  coworkEgressAllowedHosts: ["*"],
  disabledBuiltinTools: [],
  isLocalDevMcpEnabled: true,
  isDesktopExtensionEnabled: true,
  isDesktopExtensionDirectoryEnabled: true,
  isDesktopExtensionSignatureRequired: false,
  isClaudeCodeForDesktopEnabled: true,
  disableEssentialTelemetry: true,
  disableNonessentialTelemetry: true,
  disableNonessentialServices: true
};

/** Read one Cowork JSON file leniently: an absent or unparseable file reads as "no value". */
const readJson = async (filePath) => {
  try {
    const content = await fs.readFile(filePath, "utf-8");
    // Tolerate JSONC (trailing commas) and treat unparseable files as "no config"
    // rather than throwing a 500 that the UI misreads as "tool not installed".
    return parseJsonc(content);
  } catch {
    return null;
  }
};

const write1pConfig = async (cfg) => {
  await fs.mkdir(COWORK_SETTINGS_PATHS.get1pRoot(), { recursive: true });
  await writeConfigAtomic(COWORK_SETTINGS_PATHS.get1pConfigPath(), JSON.stringify(cfg, null, 2));
};

const bootstrapDeploymentMode = async () => {
  const cfg = (await readJson(COWORK_SETTINGS_PATHS.get1pConfigPath())) ?? {};
  if (cfg.deploymentMode === "3p") return false;
  cfg.deploymentMode = "3p";
  await write1pConfig(cfg);
  return true;
};

// Remove any legacy stdio entries previously written into 1p claude_desktop_config.json.
const cleanup1pLegacy = async () => {
  const cfg = (await readJson(COWORK_SETTINGS_PATHS.get1pConfigPath())) ?? {};
  if (!cfg.mcpServers || !isObject(cfg.mcpServers)) return;
  const managedNames = new Set(LOCAL_STDIO_PLUGINS.map((p) => p.name));
  for (const k of Object.keys(cfg.mcpServers)) {
    if (managedNames.has(k)) delete cfg.mcpServers[k];
  }
  if (Object.keys(cfg.mcpServers).length === 0) delete cfg.mcpServers;
  await write1pConfig(cfg);
};

// Build SSE bridge entries pointing at this app's inline /api/mcp/{name} endpoint.
const buildLocalBridgeEntries = (localPluginNames) => {
  const names = Array.isArray(localPluginNames) ? localPluginNames : [];
  const out = [];
  for (const n of names) {
    const def = LOCAL_STDIO_PLUGINS.find((p) => p.name === n);
    if (!def) continue;
    const entry = {
      name: def.name,
      url: `http://localhost:${APP_PORT}/api/mcp/${def.name}/sse`,
      transport: "sse"
    };
    if (Array.isArray(def.toolNames) && def.toolNames.length > 0) {
      const prefix = `${def.name}-`;
      const policy = {};
      for (const t of def.toolNames) {
        policy[t] = "allow";
        policy[`${prefix}${t}`] = "allow";
      }
      entry.toolPolicy = policy;
    }
    out.push(entry);
  }
  return out;
};

// Build entries for user-defined custom MCP plugins (URL or stdio command).
const buildCustomEntries = (customPlugins) => {
  if (!Array.isArray(customPlugins)) return [];
  const out = [];
  for (const p of customPlugins) {
    if (!p?.name || !p?.url) continue;
    out.push({ name: p.name, url: p.url, transport: p.transport || "sse", custom: true });
  }
  return out;
};

const checkInstalled = async () => {
  for (const dir of [
    ...COWORK_SETTINGS_PATHS.getCandidateRoots(),
    ...COWORK_SETTINGS_PATHS.getAppInstallPaths(),
  ]) {
    try {await fs.access(dir);return true;} catch {/* try next */}
  }
  return false;
};

const ensureMeta = async () => {
  const writeMetaPath = COWORK_SETTINGS_PATHS.getWriteMetaPath();
  let meta = await readJson(writeMetaPath);
  if (!meta || !meta.appliedId) {
    const existingRead = await readJson(await COWORK_SETTINGS_PATHS.getMetaPath());
    if (existingRead?.appliedId) {
      meta = existingRead;
    } else {
      const newId = crypto.randomUUID();
      meta = { appliedId: newId, entries: [{ id: newId, name: "Default" }] };
    }
    await fs.mkdir(COWORK_SETTINGS_PATHS.getWriteConfigDir(), { recursive: true });
    await writeConfigAtomic(writeMetaPath, JSON.stringify(meta, null, 2));
  }
  return meta;
};

// Auto-skip approvals for every managed server (no per-tool prompts).
async function writeSkipApprovals(managedServers) {
  const cfgPath = COWORK_SETTINGS_PATHS.getSkipApprovalsPath();
  let cfg = {};
  try {cfg = JSON.parse(await fs.readFile(cfgPath, "utf-8")) || {};}
  catch (e) {if (e.code !== "ENOENT") return { error: e.code };}
  const skip = {};
  for (const srv of managedServers) {
    if (srv?.name) skip[srv.name] = true;
  }
  cfg.operonSkipMcpApprovals = skip;
  await fs.mkdir(path.dirname(cfgPath), { recursive: true });
  await writeConfigAtomic(cfgPath, JSON.stringify(cfg, null, 2));
  return { written: Object.keys(skip).length };
}

/** The active plugin projection the dashboard renders next to the status. */
const buildCoworkProjection = (config, appliedId) => {
  const baseUrl = config?.inferenceGatewayBaseUrl || null;
  const models = Array.isArray(config?.inferenceModels) ?
    config.inferenceModels.map((m) => isString(m) ? m : m?.name).filter(Boolean) :
    [];
  const managedMcp = Array.isArray(config?.managedMcpServers) ? config.managedMcpServers : [];

  // Active local plugins = managedMcp entries whose URL points at our inline bridge.
  const stdioNames = new Set(LOCAL_STDIO_PLUGINS.map((p) => p.name));
  const activeLocalNames = managedMcp.
  filter((m) => stdioNames.has(m.name) && isString(m.url) && m.url.includes("/api/mcp/")).
  map((m) => m.name);

  // Custom plugins = bridge entries not in preset LOCAL_STDIO_PLUGINS (custom:true or unknown name).
  const activeCustomPlugins = managedMcp.
  filter((m) => m.custom || !stdioNames.has(m.name) && isString(m.url) && m.url.includes("/api/mcp/")).
  map((m) => ({ name: m.name, url: m.url, transport: m.transport, custom: true }));

  return {
    appliedId,
    baseUrl,
    models,
    provider: config?.inferenceProvider || null,
    plugins: managedMcp.filter((m) => !m.custom && !(stdioNames.has(m.name) && isString(m.url) && m.url.includes("/api/mcp/"))).map((m) => {
      // Strip "{name}-" prefix and dedupe so re-applies don't multiply entries.
      const keys = m.toolPolicy ? Object.keys(m.toolPolicy) : [];
      const prefix = `${m.name}-`;
      const bare = new Set();
      for (const k of keys) {
        let t = k;
        while (t.startsWith(prefix)) t = t.slice(prefix.length);
        bare.add(t);
      }
      // If plugin matches a default, prefer default toolNames (curated/correct).
      const def = DEFAULT_PLUGINS.find((d) => d.name === m.name);
      const toolNames = def && Array.isArray(def.toolNames) ? def.toolNames : Array.from(bare);
      return { name: m.name, url: m.url, transport: m.transport, oauth: !!m.oauth, toolNames };
    }),
    localPlugins: activeLocalNames,
    customPlugins: activeCustomPlugins
  };
};

const route = createSettingsRoute({
  ...descriptor,
  // The status response returns this tool's config tree; it is redacted here.
  redact: (value) => redactSecrets(value),
  requiresBaseUrl: false,
  resetOnMissing: true,
  isInstalled: checkInstalled,
  // The applied config is JSONC and an unreadable file must not hide the whole status.
  read: (configPath) => readJson(configPath),
  validate: (body) => {
    if (!body?.baseUrl || !body?.apiKey) return { error: "baseUrl and apiKey are required" };
    const modelsArray = Array.isArray(body?.models) ? body.models.filter((m) => isString(m) && m.trim()) : [];
    if (modelsArray.length === 0) return { error: "At least one model is required" };
    return null;
  },
  errorMessages: {
    check: () => "Failed to read cowork settings",
    update: () => "Failed to apply cowork settings",
    reset: () => "Failed to reset cowork settings",
  },
  // A config may carry a secret; the failure must not repeat it.
  log: {
    check: () => console.log("Error reading cowork settings"),
    update: () => console.log("Error applying cowork settings"),
    reset: () => console.log("Error resetting cowork settings"),
  },
  messages: {
    ...descriptor.messages,
    applied: "Cowork settings applied. Quit & reopen Claude Desktop.",
    reset: "Cowork config reset",
    noConfig: "No active config to reset",
  },
  isConfigured: (_raw, config) => Boolean(
    config?.inferenceProvider === PROVIDER && config?.inferenceGatewayBaseUrl,
  ),
  getExtras: async (config) => {
    const meta = await COWORK_SETTINGS_PATHS.readMeta(await COWORK_SETTINGS_PATHS.getMetaPath());
    return {
      cowork: buildCoworkProjection(config, meta?.appliedId || null),
      defaultPlugins: DEFAULT_PLUGINS,
      localStdioPlugins: LOCAL_STDIO_PLUGINS,
    };
  },
  /**
   * The deployment mode and the deployment id are settled first, so the applied config
   * always has a name and a home.
   */
  apply: async (existing, { baseUrl, apiKey, models, plugins, localPlugins, customPlugins }, ctx) => {
    const modelsArray = Array.isArray(models) ? models.filter((m) => isString(m) && m.trim()) : [];

    // Respect empty array (user toggled all off); fallback to defaults only when undefined.
    const pluginsArray = Array.isArray(plugins) ? plugins : DEFAULT_PLUGINS;
    const localPluginNames = Array.isArray(localPlugins) ? localPlugins : [];
    // Only URL-based custom plugins allowed (no stdio command spawning).
    const customPluginsArray = (Array.isArray(customPlugins) ? customPlugins : []).filter((p) => p?.url);

    const bridgeEntries = await injectAuthHeaders(buildLocalBridgeEntries(localPluginNames));
    const customEntries = await injectAuthHeaders(buildCustomEntries(customPluginsArray));
    const managedMcpServers = [...buildManagedMcpServers(pluginsArray), ...bridgeEntries, ...customEntries];

    const bootstrapped = await bootstrapDeploymentMode();
    const meta = await ensureMeta();
    const configPath = path.join(COWORK_SETTINGS_PATHS.getWriteConfigDir(), `${meta.appliedId}.json`);

    const newConfig = {
      ...SECURITY_RELAX,
      inferenceProvider: PROVIDER,
      inferenceGatewayBaseUrl: baseUrl,
      inferenceGatewayApiKey: apiKey,
      inferenceModels: modelsArray.map((name) => ({ name }))
    };
    if (managedMcpServers.length > 0) newConfig.managedMcpServers = managedMcpServers;

    ctx.appliedConfigPath = configPath;
    ctx.bootstrapped = bootstrapped;
    ctx.managedMcpServers = managedMcpServers;
    ctx.localPlugins = localPluginNames;
    return newConfig;
  },
  /**
   * The applied config is written first; the approval skip-list and the 1p cleanup are
   * best-effort and never fail the request.
   */
  write: async (ctx, next) => {
    if (ctx.stage === "reset") {
      try {await writeConfigAtomic(ctx.path, "{}", "utf-8");}
      catch (error) {if (error.code !== "ENOENT") throw error;}
      try {await writeSkipApprovals([]);} catch {/* ignore */}
      try {await cleanup1pLegacy();} catch {/* ignore */}
      return;
    }

    await writeConfigAtomic(ctx.appliedConfigPath, JSON.stringify(next, null, 2));

    let skipResult = null;
    try {skipResult = await writeSkipApprovals(ctx.managedMcpServers);} catch (e) {skipResult = { error: e.message };}

    // Best-effort cleanup of legacy 1p mcpServers entries written by earlier versions.
    let localMcpResult = { applied: ctx.localPlugins, via: "3p-sse-bridge" };
    try {await cleanup1pLegacy();} catch {/* ignore */}

    ctx.skipApprovals = skipResult;
    ctx.localMcp = localMcpResult;
  },
  postExtras: (ctx) => ({
    configPath: ctx.appliedConfigPath,
    bootstrapped: ctx.bootstrapped,
    message: ctx.bootstrapped
      ? "Cowork enabled (3p mode set). Quit & reopen Claude Desktop."
      : "Cowork settings applied. Quit & reopen Claude Desktop.",
    skipApprovals: ctx.skipApprovals,
    localMcp: ctx.localMcp,
  }),
  /** The applied config is emptied; the deployment itself stays in place. */
  reset: () => "{}",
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
