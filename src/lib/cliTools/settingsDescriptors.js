/**
 * Declarative table of every CLI tool settings route (#2287).
 *
 * One entry per `*-settings` route under `src/app/api/cli-tools`. The entry states where the
 * tool keeps its configuration (`resolvePath` / `files`), how that configuration is encoded
 * (`format`), which provider entry DurinDoor owns (`providerKey`) and which keys hold
 * credentials (`secretFields`). The route file keeps only the tool's own merge policy and
 * hands the descriptor to the shared handler in `@/lib/cliTools/settingsRoute`.
 *
 * Paths are resolved on every call, so a test that moves `os.homedir()` still sees the
 * temporary directory. Nothing here reads or writes a file.
 */

import fs from "fs/promises";
import path from "path";
import os from "os";
import { parseJsonc } from "./jsonc";

const home = () => os.homedir();

const xdgConfigHome = () => process.env.XDG_CONFIG_HOME || path.join(home(), ".config");

const exists = async (target) => fs.access(target).then(() => true, () => false);

/* -------------------------------------------------------------------------- */
/* Claude Code                                                                */
/* -------------------------------------------------------------------------- */

const getClaudeSettingsPath = () => path.join(home(), ".claude", "settings.json");

/* -------------------------------------------------------------------------- */
/* Cline                                                                       */
/* -------------------------------------------------------------------------- */

const getClineDir = () => path.join(home(), ".cline", "data");
const getClineGlobalStatePath = () => path.join(getClineDir(), "globalState.json");
const getClineSecretsPath = () => path.join(getClineDir(), "secrets.json");

/* -------------------------------------------------------------------------- */
/* CodeWhale                                                                   */
/* -------------------------------------------------------------------------- */

const getCodewhaleConfigPath = () => path.join(home(), ".codewhale", "config.toml");
const getLegacyCodewhaleConfigPath = () => path.join(home(), ".deepseek", "config.toml");

/** An existing primary file wins, including when it cannot be parsed. */
const getCodewhaleActiveConfigPath = async () => {
  for (const file of [getCodewhaleConfigPath(), getLegacyCodewhaleConfigPath()]) {
    try {
      await fs.access(file);
      return file;
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }
  return getCodewhaleConfigPath();
};

/* -------------------------------------------------------------------------- */
/* Codex                                                                       */
/* -------------------------------------------------------------------------- */

const getCodexDir = () => path.join(home(), ".codex");
const getCodexConfigPath = () => path.join(getCodexDir(), "config.toml");
const getCodexAuthPath = () => path.join(getCodexDir(), "auth.json");
const getCodexBackupPath = () => path.join(getCodexDir(), ".durindoor-backup.json");
const getCodexCatalogPath = () => path.join(getCodexDir(), "durindoor-models.json");
const getLegacyCodexCatalogPath = () => path.join(getCodexDir(), "9router-models.json");

/* -------------------------------------------------------------------------- */
/* Copilot (VS Code chat language models)                                     */
/* -------------------------------------------------------------------------- */

const getCopilotConfigPath = () => {
  const homeDir = home();
  if (os.platform() === "win32") {
    return path.join(process.env.APPDATA || homeDir, "Code", "User", "chatLanguageModels.json");
  }
  if (os.platform() === "darwin") {
    return path.join(homeDir, "Library", "Application Support", "Code", "User", "chatLanguageModels.json");
  }
  return path.join(homeDir, ".config", "Code", "User", "chatLanguageModels.json");
};

/* -------------------------------------------------------------------------- */
/* Cowork (Claude Desktop 3p mode)                                            */
/* -------------------------------------------------------------------------- */

const runtimeJoin = path.join.bind(path);

const getCoworkCandidateRoots = () => {
  if (os.platform() === "darwin") {
    const base = path.join(home(), "Library", "Application Support");
    return [path.join(base, "Claude-3p"), path.join(base, "Claude")];
  }
  if (os.platform() === "win32") {
    const localApp = process.env.LOCALAPPDATA || path.join(home(), "AppData", "Local");
    const roaming = process.env.APPDATA || path.join(home(), "AppData", "Roaming");
    return [
      runtimeJoin(localApp, "Claude-3p"),
      runtimeJoin(roaming, "Claude-3p"),
      runtimeJoin(localApp, "Claude"),
      runtimeJoin(roaming, "Claude")];
  }
  return [
    path.join(home(), ".config", "Claude-3p"),
    path.join(home(), ".config", "Claude")];
};

const getCoworkAppInstallPaths = () => {
  if (os.platform() === "darwin") {
    return ["/Applications/Claude.app", path.join(home(), "Applications", "Claude.app")];
  }
  if (os.platform() === "win32") {
    const localApp = process.env.LOCALAPPDATA || path.join(home(), "AppData", "Local");
    const programFiles = process.env["ProgramFiles"] || "C:\\Program Files";
    return [
      path.join(localApp, "AnthropicClaude"),
      path.join(programFiles, "Claude"),
      path.join(programFiles, "AnthropicClaude")];
  }
  return [];
};

const resolveCoworkAppRootForRead = async () => {
  const candidates = getCoworkCandidateRoots();
  for (const dir of candidates) {
    try {
      await fs.access(path.join(dir, "configLibrary"));
      return dir;
    } catch {/* try next */}
  }
  return candidates[0];
};

const getCoworkWriteRoot = () => getCoworkCandidateRoots()[0];
const getCoworkWriteConfigDir = () => path.join(getCoworkWriteRoot(), "configLibrary");
const getCoworkConfigDir = async () => path.join(await resolveCoworkAppRootForRead(), "configLibrary");
const getCoworkMetaPath = async () => path.join(await getCoworkConfigDir(), "_meta.json");
const getCoworkWriteMetaPath = () => path.join(getCoworkWriteConfigDir(), "_meta.json");
const getCoworkSkipApprovalsPath = () => path.join(getCoworkWriteRoot(), "config.json");

const getCowork1pRoot = () => {
  if (os.platform() === "darwin") return path.join(home(), "Library", "Application Support", "Claude");
  if (os.platform() === "win32") {
    const roaming = process.env.APPDATA || path.join(home(), "AppData", "Roaming");
    return path.join(roaming, "Claude");
  }
  return path.join(home(), ".config", "Claude");
};

const getCowork1pConfigPath = () => path.join(getCowork1pRoot(), "claude_desktop_config.json");

/** Read a JSON file leniently: an absent or unparseable file reads as "no value". */
const readCoworkMeta = async (filePath) => {
  try {
    const content = await fs.readFile(filePath, "utf-8");
    return parseJsonc(content) || {};
  } catch {
    return null;
  }
};

/** The applied config file of the active deployment, or null when none was applied yet. */
const resolveCoworkAppliedConfigPath = async () => {
  const meta = await readCoworkMeta(getCoworkMetaPath());
  const appliedId = meta?.appliedId || null;
  if (!appliedId) return null;
  return path.join(await getCoworkConfigDir(), `${appliedId}.json`);
};

/* -------------------------------------------------------------------------- */
/* DeepSeek TUI                                                               */
/* -------------------------------------------------------------------------- */

const getDeepSeekDir = () => path.join(home(), ".deepseek");
const getDeepSeekConfigPath = () => path.join(getDeepSeekDir(), "config.toml");

/* -------------------------------------------------------------------------- */
/* Factory Droid                                                               */
/* -------------------------------------------------------------------------- */

const getDroidDir = () => path.join(home(), ".factory");
const getDroidSettingsPath = () => path.join(getDroidDir(), "settings.json");

/* -------------------------------------------------------------------------- */
/* Grok Build                                                                  */
/* -------------------------------------------------------------------------- */

const getGrokDir = () => process.env.GROK_HOME || path.join(home(), ".grok");
const getGrokConfigPath = () => path.join(getGrokDir(), "config.toml");
const getGrokBinPath = () => path.join(getGrokDir(), "bin", "grok");

/* -------------------------------------------------------------------------- */
/* Hermes                                                                      */
/* -------------------------------------------------------------------------- */

const getHermesDir = () => path.join(home(), ".hermes");
const getHermesConfigPath = () => path.join(getHermesDir(), "config.yaml");
const getHermesEnvPath = () => path.join(getHermesDir(), ".env");

/* -------------------------------------------------------------------------- */
/* jcode                                                                       */
/* -------------------------------------------------------------------------- */

const getJcodeDir = () => path.join(home(), ".jcode");
const getJcodeConfigPath = () => path.join(getJcodeDir(), "config.toml");
const getJcodeProviderEnvPath = () => path.join(xdgConfigHome(), "jcode", "provider-9router.env");

/* -------------------------------------------------------------------------- */
/* Kilo Code                                                                   */
/* -------------------------------------------------------------------------- */

const getKiloAuthPath = () => path.join(home(), ".local", "share", "kilo", "auth.json");
const getKiloVscodeSettingsPath = () => path.join(home(), ".config", "Code", "User", "settings.json");

/* -------------------------------------------------------------------------- */
/* OpenClaw                                                                    */
/* -------------------------------------------------------------------------- */

const getOpenClawDir = () => path.join(home(), ".openclaw");
const getOpenClawSettingsPath = () => path.join(getOpenClawDir(), "openclaw.json");

/* -------------------------------------------------------------------------- */
/* OpenCode                                                                    */
/* -------------------------------------------------------------------------- */

const getOpenCodeConfigDir = () => path.join(xdgConfigHome(), "opencode");
const getOpenCodeConfigPath = async () => {
  const dir = getOpenCodeConfigDir();
  const jsonc = path.join(dir, "opencode.jsonc");
  return (await exists(jsonc)) ? jsonc : path.join(dir, "opencode.json");
};

/* -------------------------------------------------------------------------- */
/* Pi                                                                          */
/* -------------------------------------------------------------------------- */

const getPiAgentModelsPath = () => path.join(home(), ".pi", "agent", "models.json");
const getPiRootModelsPath = () => path.join(home(), ".pi", "models.json");

const resolvePiModelsPath = async () => {
  if (await exists(getPiAgentModelsPath())) return getPiAgentModelsPath();
  if (await exists(getPiRootModelsPath())) return getPiRootModelsPath();
  return getPiAgentModelsPath();
};

/* -------------------------------------------------------------------------- */
/* Smelt                                                                       */
/* -------------------------------------------------------------------------- */

const getSmeltConfigPath = () => path.join(home(), ".smelt", "config.json");

/**
 * The descriptor table. `format` names one of the FORMATS in
 * `@/lib/cliTools/settingsRoute`; `providerKey` is the dotted path of the provider entry
 * DurinDoor owns; `secretFields` lists the config keys that must never leave the process.
 */
export const CLI_SETTINGS_DESCRIPTORS = {
  claude: {
    id: "claude",
    displayName: "Claude Code",
    binary: "claude",
    format: "json-tolerant-status",
    providerKey: "env.ANTHROPIC_BASE_URL",
    secretFields: ["ANTHROPIC_AUTH_TOKEN"],
    configKey: "settings",
    pathKey: "settingsPath",
    resolvePath: getClaudeSettingsPath,
    messages: { notInstalled: "Claude CLI is not installed" },
  },
  cline: {
    id: "cline",
    displayName: "Cline",
    binary: "cline",
    format: "jsonc",
    providerKey: "openAiBaseUrl",
    secretFields: ["openAiApiKey"],
    configKey: "settings",
    pathKey: "globalStatePath",
    resolvePath: getClineGlobalStatePath,
    files: {
      globalState: { resolvePath: getClineGlobalStatePath },
      secrets: { resolvePath: getClineSecretsPath },
    },
    messages: { notInstalled: "Cline CLI is not installed" },
  },
  codewhale: {
    id: "codewhale",
    displayName: "CodeWhale",
    binary: "codewhale",
    format: "toml",
    header: "# CodeWhale config - managed by DurinDoor\n\n",
    providerKey: "openai",
    secretFields: ["api_key"],
    resolvePath: getCodewhaleActiveConfigPath,
    messages: { notInstalled: "CodeWhale is not installed" },
  },
  codex: {
    id: "codex",
    displayName: "Codex",
    binary: "codex",
    format: "toml",
    providerKey: "model_providers.9router",
    secretFields: ["OPENAI_API_KEY"],
    resolvePath: getCodexConfigPath,
    files: {
      config: { resolvePath: getCodexConfigPath, format: "toml" },
      auth: { resolvePath: getCodexAuthPath, format: "json" },
      backup: { resolvePath: getCodexBackupPath, format: "json" },
      catalog: { resolvePath: getCodexCatalogPath, format: "json" },
    },
    messages: { notInstalled: "Codex CLI is not installed" },
  },
  copilot: {
    id: "copilot",
    displayName: "Copilot",
    binary: "copilot",
    format: "json-value-tolerant-status",
    providerKey: "DurinDoor",
    secretFields: ["apiKey"],
    resolvePath: getCopilotConfigPath,
    messages: { notInstalled: "Copilot is not installed" },
  },
  cowork: {
    id: "cowork",
    displayName: "Cowork",
    format: "jsonc",
    providerKey: "inferenceProvider",
    secretFields: ["inferenceGatewayApiKey"],
    // The applied config is named after the id in `_meta.json`; without it there is no
    // config to read or write yet.
    resolvePath: resolveCoworkAppliedConfigPath,
    files: {
      meta: { resolvePath: getCoworkMetaPath },
      writeMeta: { resolvePath: getCoworkWriteMetaPath },
      skipApprovals: { resolvePath: getCoworkSkipApprovalsPath },
      oneP: { resolvePath: getCowork1pConfigPath },
    },
    messages: { notInstalled: "Claude Desktop (Cowork mode) not detected" },
  },
  crush: {
    id: "crush",
    displayName: "Crush",
    binary: "crush",
    format: "json",
    providerKey: "providers.durindoor",
    secretFields: ["api_key"],
    resolvePath: () => path.join(xdgConfigHome(), "crush", "crush.json"),
  },
  "deepseek-tui": {
    id: "deepseek-tui",
    displayName: "DeepSeek TUI",
    binary: "deepseek",
    format: "toml",
    providerKey: "providers.openai",
    secretFields: ["api_key"],
    configKey: "settings",
    resolvePath: getDeepSeekConfigPath,
    messages: { notInstalled: "DeepSeek TUI is not installed" },
  },
  droid: {
    id: "droid",
    displayName: "Factory Droid",
    binary: "droid",
    format: "jsonc-comments",
    providerKey: "customModels",
    secretFields: ["apiKey"],
    configKey: "settings",
    pathKey: "settingsPath",
    resolvePath: getDroidSettingsPath,
    messages: { notInstalled: "Factory Droid CLI is not installed" },
  },
  forge: {
    id: "forge",
    displayName: "ForgeCode",
    binary: "forge",
    format: "toml",
    header: "# ForgeCode config - managed by DurinDoor\n\n",
    providerKey: "openai",
    secretFields: ["api_key"],
    resolvePath: () => path.join(home(), ".forge", "config.toml"),
  },
  "grok-build": {
    id: "grok-build",
    displayName: "Grok Build",
    binary: "grok",
    format: "text",
    providerKey: "model.9router",
    secretFields: ["api_key"],
    configKey: "settings",
    resolvePath: getGrokConfigPath,
    installFallbackPaths: [getGrokBinPath],
    messages: { notInstalled: "Grok Build is not installed" },
  },
  hermes: {
    id: "hermes",
    displayName: "Hermes Agent",
    binary: "hermes",
    format: "text",
    providerKey: "model",
    secretFields: ["api_key"],
    configKey: "settings",
    resolvePath: getHermesConfigPath,
    files: {
      env: { resolvePath: getHermesEnvPath, format: "text" },
    },
    messages: { notInstalled: "Hermes Agent is not installed" },
  },
  jcode: {
    id: "jcode",
    displayName: "jcode",
    binary: "jcode",
    format: "toml",
    providerKey: "providers.9router",
    secretFields: ["api_key"],
    resolvePath: getJcodeConfigPath,
    installFallbackPaths: [getJcodeDir],
    files: {
      providerEnv: { resolvePath: getJcodeProviderEnvPath, format: "text" },
    },
    messages: {
      notInstalled: "jcode not installed. Install via: curl -fsSL https://raw.githubusercontent.com/1jehuang/jcode/master/scripts/install.sh | bash",
    },
  },
  kilo: {
    id: "kilo",
    displayName: "Kilo Code",
    binary: "kilo",
    format: "jsonc",
    providerKey: "openai-compatible",
    secretFields: ["apiKey"],
    configKey: "settings",
    pathKey: "authPath",
    resolvePath: getKiloAuthPath,
    files: {
      auth: { resolvePath: getKiloAuthPath },
      vscode: { resolvePath: getKiloVscodeSettingsPath, createParent: false },
    },
    messages: { notInstalled: "Kilo Code CLI is not installed" },
  },
  openclaw: {
    id: "openclaw",
    displayName: "Open Claw",
    binary: "openclaw",
    format: "jsonc-comments",
    providerKey: "models.providers.9router",
    secretFields: ["apiKey"],
    configKey: "settings",
    pathKey: "settingsPath",
    resolvePath: getOpenClawSettingsPath,
    messages: { notInstalled: "Open Claw CLI is not installed" },
  },
  opencode: {
    id: "opencode",
    displayName: "OpenCode",
    binary: "opencode",
    format: "jsonc-comments",
    providerKey: "provider.9router",
    secretFields: ["apiKey"],
    resolvePath: getOpenCodeConfigPath,
    messages: { notInstalled: "OpenCode CLI is not installed" },
  },
  pi: {
    id: "pi",
    displayName: "Pi",
    binary: "pi",
    format: "json",
    providerKey: "providers.durindoor",
    secretFields: ["apiKey"],
    resolvePath: resolvePiModelsPath,
    messages: {
      applied: "Pi settings applied! Use /model in Pi to select a DurinDoor model.",
    },
  },
  smelt: {
    id: "smelt",
    displayName: "Smelt",
    binary: "smelt",
    format: "json",
    providerKey: "baseUrl",
    secretFields: ["apiKey"],
    resolvePath: getSmeltConfigPath,
    messages: { notInstalled: "Smelt is not installed" },
  },
};

export const CLI_SETTINGS_DESCRIPTOR_IDS = Object.keys(CLI_SETTINGS_DESCRIPTORS);

/** The Codex files, shared by the route that owns the merge. */
export const CODEX_SETTINGS_PATHS = {
  getDir: getCodexDir,
  getConfigPath: getCodexConfigPath,
  getAuthPath: getCodexAuthPath,
  getBackupPath: getCodexBackupPath,
  getCatalogPath: getCodexCatalogPath,
  getLegacyCatalogPath: getLegacyCodexCatalogPath,
};

/** The Cowork deployment roots and files, shared by the route that owns the merge. */
export const COWORK_SETTINGS_PATHS = {
  getCandidateRoots: getCoworkCandidateRoots,
  getAppInstallPaths: getCoworkAppInstallPaths,
  getConfigDir: getCoworkConfigDir,
  getWriteConfigDir: getCoworkWriteConfigDir,
  getMetaPath: getCoworkMetaPath,
  getWriteMetaPath: getCoworkWriteMetaPath,
  getSkipApprovalsPath: getCoworkSkipApprovalsPath,
  get1pRoot: getCowork1pRoot,
  get1pConfigPath: getCowork1pConfigPath,
  readMeta: readCoworkMeta,
};
