import { getTargetFormat, resolveTransport } from "../../services/provider.js";
import { FORMATS } from "../../translator/formats.js";
import { getModelSupportedFormats, getModelTargetFormat, getCanonicalModelId } from "../../config/providerModels.js";
import { PROVIDERS } from "../../config/providers.js";
import { isOpenCodeZenBaseUrl } from "../../providers/shared.js";
import { isString } from "../../utils/typeChecks.js";

/**
 * OpenCode Free Muse models require the Responses API; similarly named models
 * on OpenCode Go keep their registry-selected transport. A custom
 * `openai-compatible-*` connection whose base URL exactly matches
 * `OPENCODE_ZEN_BASE_URL` shares the same upstream and gets the same routing.
 * This predicate is exact-match on the configured base URL — never on model
 * text or generic path fragments — so a provider whose model id contains
 * "muse" is NOT auto-routed to Responses.
 */
function isOpenCodeMuse(provider, alias, model, credentials) {
  if (!/muse/i.test(model)) return false;
  if (provider === "opencode" || alias === "oc") return true;
  return Boolean(provider?.startsWith?.("openai-compatible-")) &&
  isOpenCodeZenBaseUrl(credentials?.providerSpecificData?.baseUrl);
}

/**
 * Pick request-scoped transport matching final outbound body format.
 * Model-pinned target format overrides supported client source format.
 * Otherwise preserve existing source-format and provider-default behavior.
 */
export function resolveRequestTransport({ provider, alias, model, sourceFormat, credentials, body = null }) {
  const forceOpenCodeMuseResponses = isOpenCodeMuse(provider, alias, model, credentials);
  const supportedFormats = getModelSupportedFormats(alias, model);
  const needsNativeServerTools = Array.isArray(body?.tools) && body.tools.some((tool) =>
    isString(tool?.type) && tool.type !== "function" && tool.type !== "custom" && tool.type !== "tool");
  const nativeMiniMax = provider === "minimax" || provider === "minimax-cn";
  // Kimi Code and Kimi Platform /responses serve Responses clients only; typed
  // server tools from Chat/Claude clients stay on their native transport (#1368).
  const responsesClientsOnly = provider === "kimi-coding-apikey" || provider === "kimi";
  const nativeToolFormat = supportedFormats?.includes(FORMATS.OPENAI_RESPONSES) &&
    (needsNativeServerTools && !responsesClientsOnly || nativeMiniMax && sourceFormat === FORMATS.OPENAI_RESPONSES) ?
    FORMATS.OPENAI_RESPONSES : null;
  // A pivot through OpenAI drops signed thinking blocks, so a provider with a
  // native Messages route keeps Claude-source requests Claude-shaped.
  const claudeNativeMatch = PROVIDERS[provider]?.quirks?.claudeSourceNativeModels;
  const nativeClaudeFormat = sourceFormat === FORMATS.CLAUDE && claudeNativeMatch &&
    String(model ?? "").toLowerCase().includes(claudeNativeMatch) ? FORMATS.CLAUDE : null;
  const modelTargetFormat = forceOpenCodeMuseResponses ? FORMATS.OPENAI_RESPONSES :
    nativeToolFormat || getModelTargetFormat(alias, model) || nativeClaudeFormat;
  const directFormat = supportedFormats?.includes(sourceFormat) ? sourceFormat : null;
  const defaultFormat = getTargetFormat(provider, credentials);
  const preferredFormat = modelTargetFormat || directFormat || defaultFormat;
  let runtimeTransport = credentials ? resolveTransport(provider, preferredFormat) : null;

  // Custom OpenAI-compatible nodes have no registry `transports` array, so
  // `resolveTransport` returns null even when the base URL is exactly the
  // OpenCode Zen endpoint. Synthesize a runtime transport for that case so
  // downstream code (executor buildUrl, header auth) routes the request to
  // `/responses` on the same host. The base URL MUST be a string after
  // isOpenCodeMuse accepts it.
  if (forceOpenCodeMuseResponses && !runtimeTransport && provider?.startsWith?.("openai-compatible-") && credentials) {
    const base = String(credentials.providerSpecificData?.baseUrl || "").replace(/\/+$/, "");
    runtimeTransport = { format: FORMATS.OPENAI_RESPONSES, baseUrl: `${base}/responses` };
  }

  const transportFormat = runtimeTransport?.format?.replace(/-apikey$/, "") || null;
  const targetFormat = forceOpenCodeMuseResponses ? FORMATS.OPENAI_RESPONSES :
  transportFormat === sourceFormat ? sourceFormat :
  credentials ? modelTargetFormat || transportFormat || defaultFormat : defaultFormat;

  return { runtimeTransport, targetFormat };
}

/**
 * Select the model string handed to translateRequest on the non-passthrough
 * path. Kiro translators recover the synthetic -thinking/-agentic flags from
 * the model string (resolveKiroModel). The GPT-5.6 family registers an
 * upstreamModelId set to the bare wire id, so cleanUpstreamModel has already
 * lost the suffix by the time translation runs; on the Kiro seam we pass the
 * canonical (suffixed) catalog id so the translator injects the thinking/
 * agentic prompts, then strips the suffix at the wire boundary. Other formats
 * keep cleanUpstreamModel.
 */
export function resolveKiroTranslationModel(targetFormat, alias, cleanModel, cleanUpstreamModel) {
  return targetFormat === FORMATS.KIRO ?
  getCanonicalModelId(alias, cleanModel) || cleanUpstreamModel :
  cleanUpstreamModel;
}
