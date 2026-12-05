/**
 * Usage Fetcher - Get usage data from provider APIs
 */

// Quota adapters are canonical here in ./usage/. The same-named src/lib/usage/ modules are
// app compatibility facades that re-export them, so this layer never imports through those.
import { fetchGeminiApiKeyQuota } from "./usage/geminiApiKeyQuotaAdapter.js";
import { fetchXaiOAuthAccount, fetchXaiQuota } from "./usage/xaiQuotaAdapter.js";
import { getGitHubUsage } from "./usage/github.js";
import { getGeminiUsage, getAntigravityUsage } from "./usage/google.js";
import { getClaudeUsage, consumeClaudeResetGrant } from "./usage/claude.js";
import { getCodexUsage, consumeCodexRateLimitResetCredit, getCodexRateLimitResetCredits } from "./usage/codex.js";
import { getGapGptUsage } from "./usage/gapgpt.js";
import { getNanUsage } from "./usage/nan.js";

export { consumeCodexRateLimitResetCredit, getCodexRateLimitResetCredits, consumeClaudeResetGrant };
import { getKiroUsage } from "./usage/kiro.js";
import { getMiniMaxUsage } from "./usage/minimax.js";
import { getCodeBuddyCnUsage } from "./usage/codebuddy-cn.js";
import { getCloudflareUsage } from "./usage/cloudflare.js";
import { getCursorUsage } from "./usage/cursor.js";
import { getClinepassUsage } from "./usage/clinepass.js";
import { getDeepRelayUsage } from "./usage/deeprelay.js";
import { getOpenDesignUsage } from "./usage/opendesign.js";
import { getSyntheticUsage } from "./usage/synthetic.js";
import { getKimiUsage } from "./usage/kimi.js";
import { getDeepseekUsage } from "./usage/deepseek.js";
import { getCommandCodeUsage } from "./usage/commandcode.js";
import { getOpenCodeGoUsage } from "./usage/opencode-go.js";
import { getBailianCodingPlanUsage } from "./usage/bailian.js";
import {
  getQwenUsage,
  getIflowUsage,
  getOllamaUsage,
  getGlmUsage,
  getVercelAiGatewayUsage,
  getQoderUsage,
  getXaiUsage,
  getGrokWebUsage } from
"./usage/misc.js";
import { getGrokCliUsage } from "./usage/grok-cli.js";
import { getXiaomiMimoUsage } from "./usage/xiaomi-mimo.js";
import { getSensenovaUsage } from "./usage/sensenova.js";
import { getTokenRouterUsage } from "./usage/tokenrouterQuotaAdapter.js";
import { isRecord } from "../utils/typeChecks.js";

/**
 * Get usage data for a provider connection
 * @param {Object} connection - Provider connection with accessToken
 * @returns {Object} Usage data with quotas
 */
// provider → usage handler (ctx carries every arg each handler needs)
const USAGE_HANDLERS = {
  github: (c) => getGitHubUsage(c.accessToken, c.providerSpecificData, c.proxyOptions),
  "gemini-cli": (c) => getGeminiUsage(c.accessToken, c.providerDataWithProjectId, c.proxyOptions),
  antigravity: (c) => getAntigravityUsage(c.accessToken, c.providerDataWithProjectId, c.proxyOptions),
  agy: (c) => getAntigravityUsage(c.accessToken, c.providerDataWithProjectId, c.proxyOptions),
  claude: (c) => getClaudeUsage(c.accessToken ?? c.apiKey, c.proxyOptions, c.authType, { force: c.force, providerSpecificData: c.providerSpecificData }),
  gapgpt: (c) => getGapGptUsage(c.accessToken || c.apiKey, c.proxyOptions),
  nan: (c) => getNanUsage(c.apiKey, c.proxyOptions),
  codex: (c) => getCodexUsage(c.accessToken, c.providerSpecificData, c.proxyOptions, c.idToken),
  kiro: (c) => getKiroUsage(c.accessToken, c.providerSpecificData, c.proxyOptions),
  "amazon-q": (c) => getKiroUsage(c.accessToken, c.providerSpecificData, c.proxyOptions),
  qoder: (c) => getQoderUsage(c.accessToken, c.proxyOptions, c.provider),
  "qoder-cn": (c) => getQoderUsage(c.accessToken, c.proxyOptions, c.provider),
  qwen: (c) => getQwenUsage(c.accessToken, c.providerSpecificData),
  "bailian-coding-plan": (c) => getBailianCodingPlanUsage(c.connection, c.proxyOptions),
  iflow: (c) => getIflowUsage(c.accessToken),
  ollama: (c) => getOllamaUsage(c.apiKey, c.providerSpecificData, c.proxyOptions),
  glm: (c) => getGlmUsage(c.apiKey, c.provider, c.proxyOptions),
  "glm-cn": (c) => getGlmUsage(c.apiKey, c.provider, c.proxyOptions),
  minimax: (c) => getMiniMaxUsage(c.apiKey, c.provider, c.proxyOptions),
  "minimax-cn": (c) => getMiniMaxUsage(c.apiKey, c.provider, c.proxyOptions),
  "vercel-ai-gateway": (c) => getVercelAiGatewayUsage(c.apiKey, c.proxyOptions),
  "codebuddy-cn": (c) => getCodeBuddyCnUsage(c.accessToken, c.apiKey, c.providerSpecificData, c.proxyOptions),
  clinepass: (c) => getClinepassUsage(c.accessToken, c.apiKey, c.proxyOptions),
  synthetic: (c) => getSyntheticUsage(c.apiKey, c.proxyOptions),
  deeprelay: (c) => getDeepRelayUsage(c.apiKey, c.proxyOptions),
  "opendesign-go": (c) => getOpenDesignUsage(c),
  "cloudflare-ai": (c) => getCloudflareUsage(c.apiKey, c.providerSpecificData, c.proxyOptions),
  cursor: (c) => getCursorUsage(c.accessToken, c.providerSpecificData, c.proxyOptions),
  gemini: () => fetchGeminiApiKeyQuota(),
  xai: async (c) => {
    const local = await getXaiUsage(c.connectionId, { getUsageHistory: c.runtime.getUsageHistory });
    const snapshot = c.authType === "oauth" && c.accessToken ?
      await fetchXaiOAuthAccount({ connection: c.connection, proxyOptions: c.proxyOptions }) :
      await fetchXaiQuota({ connection: c.connection, proxyOptions: c.proxyOptions });
    return { ...local, ...snapshot, message: snapshot.outcome === "success" ? snapshot.message : local.message, quotaMessage: snapshot.notice || snapshot.message, quotas: { ...local.quotas, ...snapshot.quotas } };
  },
  "grok-web": () => getGrokWebUsage(),
  "grok-cli": (c) => getGrokCliUsage(c.accessToken, c.providerSpecificData, c.proxyOptions),
  "kimi-coding": (c) => getKimiUsage(c.accessToken, c.apiKey, c.proxyOptions, c.providerSpecificData),
  "kimi-ai": (c) => getKimiUsage(c.accessToken, c.apiKey, c.proxyOptions, c.providerSpecificData, "kimi-ai"),
  "kimi-coding-apikey": (c) => getKimiUsage(c.accessToken, c.apiKey, c.proxyOptions, c.providerSpecificData),
  deepseek: (c) => getDeepseekUsage(c.apiKey, c.proxyOptions),
  commandcode: (c) => getCommandCodeUsage(c.apiKey, c.proxyOptions),
  "opencode-go": (c) => getOpenCodeGoUsage(c.apiKey, c.proxyOptions),
  "xiaomi-mimo": (c) => getXiaomiMimoUsage(c.apiKey || c.accessToken, c.providerSpecificData, c.proxyOptions),
  // The app runtime supplies its one stable, persistence-bound instance; the
  // module fallback has no persistence and fails a refresh closed.
  sensenova: (c) => (c.runtime.getSensenovaUsage ?? getSensenovaUsage)(c.connection, c.proxyOptions),
  // The adapter reports a partial read (wallet down, more than 100 keys) as a
  // message beside real quota rows. The dashboard replaces the whole table when
  // `message` is set, so a notice that accompanies rows travels as `notice`.
  tokenrouter: async (c) => {
    const usage = await getTokenRouterUsage(c.connection, c.proxyOptions);
    if (!usage?.message || !Object.keys(usage.quotas ?? {}).length) return usage;
    const { message, ...rows } = usage;
    return { ...rows, notice: message };
  }
};

/**
 * Usage runtime (callback boundary, #2255/#2314). open-sse never imports app
 * storage; the app binds these in src/sse/services/usage.js and passes them as
 * `options.runtime`. Every member is optional: without it the xAI view reports
 * an empty local window and SenseNova uses an unbound reader.
 *
 * @typedef {object} UsageRuntime
 * @property {(filter: { provider: string, connectionId: string, startDate: Date }) => Promise<object[]>} [getUsageHistory]
 * @property {(connection: object, proxyOptions?: object|null) => Promise<object>} [getSensenovaUsage]
 */

/**
 * @param {object} connection
 * @param {object|null} [proxyOptions]
 * @param {{ force?: boolean, runtime?: UsageRuntime }} [options]
 */
export async function getUsageForProvider(connection, proxyOptions = null, options = {}) {
  const { provider, accessToken, apiKey, authType = "oauth", providerSpecificData, projectId, idToken, id: connectionId } = connection;
  const providerDataWithProjectId = {
    ...(providerSpecificData || {}),
    ...(projectId ? { projectId } : null)
  };

  const handler = USAGE_HANDLERS[provider];
  if (!handler) return { message: `Usage API not implemented for ${provider}` };
  const runtime = isRecord(options?.runtime) ? options.runtime : {};
  return await handler({ connection, provider, accessToken, apiKey, authType, providerSpecificData, providerDataWithProjectId, proxyOptions, connectionId, idToken, force: options?.force === true, runtime });
}
