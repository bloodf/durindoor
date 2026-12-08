import { JamaiBaseExecutor } from "./jamaibase.js";
import { InferbaseExecutor } from "./inferbase.js";
import { GigaChatExecutor } from "./gigachat.js";
import { createUcAttachmentChatExecutor } from "../services/providerParity/native-uc-chat/index.js";
import { TwinmindExecutor } from "./twinmind.js";
import { HyperAgentExecutor } from "./hyperagent.js";
import { AdaptaWebExecutor } from "./adapta-web.js";
import { AntigravityExecutor } from "./antigravity.js";
import { AuggieExecutor } from "./auggie.js";
import { AzureExecutor } from "./azure.js";
import { AzureOpenAIExecutor } from "./azure-openai.js";
import { BedrockExecutor } from "./bedrock.js";
import { ChipotleExecutor } from "./chipotle.js";
import { GeminiInteractionsExecutor } from "./gemini-interactions.js";
import { GeminiCLIExecutor } from "./gemini-cli.js";
import { GithubExecutor } from "./github.js";
import { GheCopilotExecutor } from "./ghe-copilot.js";
import { MuseCodeExecutor } from "./muse-code.js";
import { IFlowExecutor } from "./iflow.js";
import { InnerAiExecutor } from "./inner-ai.js";
import { QoderExecutor } from "./qoder.js";
import { DifyExecutor } from "./dify.js";
import { ReplicateExecutor } from "./replicate.js";
import { DuckDuckGoWebExecutor } from "./duckduckgo-web.js";
import { KiroExecutor } from "./kiro.js";
import { KimchiExecutor } from "./kimchi.js";
import { KimiWebExecutor } from "./kimi-web.js";
import { CodexExecutor } from "./codex.js";
import { CodexAppServerExecutor } from "./codex-app-server.js";
import { CursorExecutor } from "./cursor.js";
import { CursorApiExecutor } from "./cursor-api.js";
import { DevinDesktopExecutor } from "./devin-desktop.js";
import { FreebuffExecutor } from "./freebuff.js";
import { MinimaxCodeExecutor } from "./minimax-code.js";
import { WorkbuddyExecutor } from "./workbuddy.js";
import { ZedHostedExecutor } from "./zed-hosted.js";
import { VertexExecutor } from "./vertex.js";
import { QwenExecutor } from "./qwen.js";
import { OpenCodeExecutor } from "./opencode.js";
import { OpenCodeZenExecutor } from "./opencode-zen.js";
import { OpenCodeGoExecutor } from "./opencode-go.js";
import { GrokWebExecutor } from "./grok-web.js";
import { PerplexityWebExecutor } from "./perplexity-web.js";
import { ChatGptWebExecutor } from "./chatgpt-web.js";
import { ChatGptWebCodexExecutor } from "./chatgpt-web-codex.js";
import { ClaudeWebExecutor } from "./claude-web.js";
import { DeepSeekWebExecutor } from "./deepseek-web.js";
import { DoubaoWebExecutor } from "./doubao-web.js";
import { GeminiWebExecutor } from "./gemini-web.js";
import { ZaiWebExecutor } from "./zai-web.js";
import { PromptQlExecutor } from "./promptql.js";
import { NotionWebExecutor } from "./notion-web.js";
import { NotrackWebExecutor } from "./notrack-web.js";
import { TencentAIStudioWebExecutor } from "./tencent-aistudio-web.js";
import { TinyCmsExecutor } from "./tinycms-web.js";
import { BlackboxWebExecutor } from "./blackbox-web.js";
import { ConolWebExecutor } from "./conol-web.js";
import { ChatPlaygroundExecutor } from "./chatplayground.js";
import { CloudflarePlaygroundExecutor } from "./cloudflare-playground.js";
import { LmarenaExecutor } from "./lmarena.js";
import { MaxaiExecutor } from "./maxai.js";
import { PoeExecutor } from "./poe.js";
import { OllamaLocalExecutor } from "./ollama-local.js";
import { CommandCodeExecutor } from "./commandcode.js";
import { PollinationsExecutor } from "./pollinations.js";
import { PuterExecutor } from "./puter.js";
import { TheOldLlmExecutor } from "./theoldllm.js";
import { XiaomiTokenplanExecutor } from "./xiaomi-tokenplan.js";
import { XiaomiMimoExecutor } from "./xiaomi-mimo.js";
import { MimoFreeExecutor } from "./mimo-free.js";
import { MimocodeExecutor } from "./mimocode.js";
import { CodeBuddyExecutor } from "./codebuddy-cn.js";
import { CodeBuddyIntlExecutor } from "./codebuddy-intl.js";
import { XaiExecutor } from "./xai.js";
import { NlpCloudExecutor } from "./nlpcloud.js";
import { OneMinAiExecutor } from "./oneminai.js";
import { GrokCliExecutor } from "./grok-cli.js";
import { GitlabExecutor } from "./gitlab.js";
import { TraeExecutor } from "./trae.js";
import { DevinCliExecutor } from "./devin-cli.js";
import { DevinCliAgenticExecutor } from "./devin-cli-agentic.js";
import { WindsurfExecutor } from "./windsurf.js";
import { CerebriumExecutor } from "./cerebrium.js";
import { DefaultExecutor } from "./default.js";
import { T3ChatWebExecutor } from "./t3-chat-web.js";
import { CopilotWebExecutor } from "./copilot-web.js";
import { CopilotM365WebExecutor } from "./copilot-m365-web.js";
import { VeoAIFreeWebExecutor } from "./veoaifree-web.js";
import { YuanbaoWebExecutor } from "./yuanbao-web.js";
import { ZenmuxFreeExecutor } from "./zenmux-free.js";
import { InnerAiWebExecutor } from "./inner-ai-web.js";
import { PoeWebExecutor } from "./poe-web.js";
import { VeniceWebExecutor } from "./venice-web.js";
import { V0VercelWebExecutor } from "./v0-vercel-web.js";
import {
  UnsupportedOmniRouteWebSessionExecutor,
  BLOCKED_OMNIROUTE_PROVIDERS,
  BLOCKED_OMNIROUTE_PROVIDER_ALIASES,
} from "./unsupported-websession.js";
import { createBlockedProviderExecutor } from "./session-dispatch-gate.js";
import REGISTRY from "../providers/registry/index.js";
import { resolveProviderAlias } from "../services/model.js";

import { createSyntxChatExecutor } from "../services/providerParity/native-syntx-chat-auth/index.js";

import { OpenCodeServerExecutor } from "./opencode-server.js";
import { ZcodeExecutor } from "./zcode.js";

const syntxChatExecutor = createSyntxChatExecutor();
const ucChatExecutor = createUcAttachmentChatExecutor();

const chatGptWebExecutor = new ChatGptWebExecutor();
const chatGptWebCodexExecutor = new ChatGptWebCodexExecutor();
const claudeWebExecutor = new ClaudeWebExecutor();
const deepSeekWebExecutor = new DeepSeekWebExecutor();
const geminiWebExecutor = new GeminiWebExecutor();
const zaiWebExecutor = new ZaiWebExecutor();
const chatPlaygroundExecutor = new ChatPlaygroundExecutor();
const cloudflarePlaygroundExecutor = new CloudflarePlaygroundExecutor();
const lmarenaExecutor = new LmarenaExecutor();
const maxaiExecutor = new MaxaiExecutor();
const promptQlExecutor = new PromptQlExecutor();
const notionWebExecutor = new NotionWebExecutor();
const notrackWebExecutor = new NotrackWebExecutor();
const tencentAIStudioWebExecutor = new TencentAIStudioWebExecutor();
const tinyCmsExecutor = new TinyCmsExecutor();
const blackboxWebExecutor = new BlackboxWebExecutor();
const conolWebExecutor = new ConolWebExecutor();
// Web sessions registered for #2034 (1127). Each identity keeps one instance, so the
// per-account discovery and session caches never cross identities. They are separate
// from the inner-ai, poe, venice and v0-vercel API-key providers.
const innerAiWebExecutor = new InnerAiWebExecutor();
const poeWebExecutor = new PoeWebExecutor();
const veniceWebExecutor = new VeniceWebExecutor();
const v0VercelWebExecutor = new V0VercelWebExecutor();
// One instance per identity: the per-key session cache (cursor-api) and the
// per-connection state (minimax-code, zed-hosted, freebuff) live on the instance.
const cursorApiExecutor = new CursorApiExecutor();
const minimaxCodeExecutor = new MinimaxCodeExecutor();
const zedHostedExecutor = new ZedHostedExecutor();
const freebuffExecutor = new FreebuffExecutor();
const workbuddyExecutor = new WorkbuddyExecutor();
const zcodeExecutor = new ZcodeExecutor();

const executors = {
  inferbase: new InferbaseExecutor(),
  jamaibase: new JamaiBaseExecutor(),
  gigachat: new GigaChatExecutor(),
  syntx: syntxChatExecutor,
  stx: syntxChatExecutor,
  uc: ucChatExecutor,
  ucn: ucChatExecutor,
  twinmind: new TwinmindExecutor(),
  hyperagent: new HyperAgentExecutor(),
  "adapta-web": new AdaptaWebExecutor(),
  "adp-web": new AdaptaWebExecutor(),
  antigravity: new AntigravityExecutor(),
  agy: new AntigravityExecutor("agy"),
  auggie: new AuggieExecutor(),
  "codex-app-server": new CodexAppServerExecutor(),
  cxa: new CodexAppServerExecutor(), // Alias for codex-app-server
  aug: new AuggieExecutor(), // Alias for auggie
  azure: new AzureExecutor(),
  "azure-openai": new AzureOpenAIExecutor(),
  bedrock: new BedrockExecutor(),
  chipotle: new ChipotleExecutor(),
  cerebrium: new CerebriumExecutor(),
  "gemini-cli": new GeminiCLIExecutor(),
  "gemini-interactions": new GeminiInteractionsExecutor(),
  github: new GithubExecutor(),
  "ghe-copilot": new GheCopilotExecutor(),
  "muse-code": new MuseCodeExecutor(),
  iflow: new IFlowExecutor(),
  "inner-ai": new InnerAiExecutor(),
  "in-ai": new InnerAiExecutor(), // Alias for inner-ai
  qoder: new QoderExecutor(),
  dify: new DifyExecutor(),
  replicate: new ReplicateExecutor(),
  "qoder-cn": new QoderExecutor("qoder-cn"),
  "duckduckgo-web": new DuckDuckGoWebExecutor(),
  ddgw: new DuckDuckGoWebExecutor(),
  kiro: new KiroExecutor(),
  "amazon-q": new KiroExecutor("amazon-q"),
  kimchi: new KimchiExecutor(),
  "kimi-web": new KimiWebExecutor(),
  codex: new CodexExecutor(),
  cursor: new CursorExecutor(),
  cu: new CursorExecutor(), // Alias for cursor
  "cursor-api": cursorApiExecutor,
  cua: cursorApiExecutor,
  "devin-desktop": new DevinDesktopExecutor(),
  zcode: zcodeExecutor,
  zc: zcodeExecutor,
  workbuddy: workbuddyExecutor,
  wb: workbuddyExecutor,
  "minimax-code": minimaxCodeExecutor,
  mmcode: minimaxCodeExecutor,
  "zed-hosted": zedHostedExecutor,
  zdh: zedHostedExecutor,
  freebuff: freebuffExecutor,
  fb: freebuffExecutor,
  vertex: new VertexExecutor("vertex"),
  "vertex-partner": new VertexExecutor("vertex-partner"),
  qwen: new QwenExecutor(),
  opencode: new OpenCodeExecutor(),
  "opencode-server": new OpenCodeServerExecutor(),
  "opencode-zen": new OpenCodeZenExecutor(),
  "opencode-go": new OpenCodeGoExecutor(),
  "grok-web": new GrokWebExecutor(),
  "perplexity-web": new PerplexityWebExecutor(),
  "chatgpt-web": chatGptWebExecutor,
  "cgpt-web": chatGptWebExecutor,
  "chatgpt-web-codex": chatGptWebCodexExecutor,
  "cgpt-codex": chatGptWebCodexExecutor,
  "claude-web": claudeWebExecutor,
  cw: claudeWebExecutor,
  "deepseek-web": deepSeekWebExecutor,
  "ds-web": deepSeekWebExecutor,
  "doubao-web": new DoubaoWebExecutor(),
  "gemini-web": geminiWebExecutor,
  gweb: geminiWebExecutor,
  "zai-web": zaiWebExecutor,
  zw: zaiWebExecutor,
  promptql: promptQlExecutor,
  pql: promptQlExecutor,
  "notion-web": notionWebExecutor,
  nw: notionWebExecutor,
  "notrack-web": notrackWebExecutor,
  ntw: notrackWebExecutor,
  "tencent-aistudio-web": tencentAIStudioWebExecutor,
  tasw: tencentAIStudioWebExecutor,
  "tinycms-web": tinyCmsExecutor,
  tcw: tinyCmsExecutor,
  "blackbox-web": blackboxWebExecutor,
  "bb-web": blackboxWebExecutor,
  "conol-web": conolWebExecutor,
  cnl: conolWebExecutor,
  "inner-ai-web": innerAiWebExecutor,
  inaw: innerAiWebExecutor,
  "poe-web": poeWebExecutor,
  poew: poeWebExecutor,
  "venice-web": veniceWebExecutor,
  venw: veniceWebExecutor,
  "v0-vercel-web": v0VercelWebExecutor,
  chatplayground: chatPlaygroundExecutor,
  cpl: chatPlaygroundExecutor,
  "cloudflare-playground": cloudflarePlaygroundExecutor,
  cfp: cloudflarePlaygroundExecutor,
  lmarena: lmarenaExecutor,
  lma: lmarenaExecutor,
  maxai: maxaiExecutor,
  mx: maxaiExecutor,
  poe: new PoeExecutor(),
  "ollama-local": new OllamaLocalExecutor(),
  commandcode: new CommandCodeExecutor(),
  "command-code": new CommandCodeExecutor("command-code"),
  pollinations: new PollinationsExecutor(),
  pol: new PollinationsExecutor(),
  puter: new PuterExecutor(),
  theoldllm: new TheOldLlmExecutor(),
  "xiaomi-tokenplan": new XiaomiTokenplanExecutor(),
  "xiaomi-mimo": new XiaomiMimoExecutor(),
  "mimo-free": new MimoFreeExecutor(),
  mimocode: new MimocodeExecutor(),
  mcode: new MimocodeExecutor(), // Alias for mimocode
  mmf: new MimoFreeExecutor(), // Alias for mimo-free
  "codebuddy-cn": new CodeBuddyExecutor(),
  "codebuddy-intl": new CodeBuddyIntlExecutor(),
  xai: new XaiExecutor(),
  oneminai: new OneMinAiExecutor(),
  nlpcloud: new NlpCloudExecutor(),
  "grok-cli": new GrokCliExecutor(),
  "gitlab-duo": new GitlabExecutor("gitlab-duo"),
  trae: new TraeExecutor(),
  "devin-cli": new DevinCliExecutor(),
  "devin-cli-agentic": new DevinCliAgenticExecutor(),
  windsurf: new WindsurfExecutor(),
  "t3-web": new T3ChatWebExecutor(),
  t3chat: new T3ChatWebExecutor(),
  "copilot-web": new CopilotWebExecutor(),
  copilot: new CopilotWebExecutor(),
  "copilot-m365-web": new CopilotM365WebExecutor(),
  m365copilot: new CopilotM365WebExecutor(),
  "veoaifree-web": new VeoAIFreeWebExecutor(),
  "veo-free": new VeoAIFreeWebExecutor(),
  "yuanbao-web": new YuanbaoWebExecutor(),
  ybw: new YuanbaoWebExecutor(),
  "zenmux-free": new ZenmuxFreeExecutor(),
  zmf: new ZenmuxFreeExecutor(),
  ...Object.fromEntries(
    Object.keys(BLOCKED_OMNIROUTE_PROVIDERS).map((provider) => [
      provider,
      createBlockedProviderExecutor(provider),
    ]),
  ),
  ...Object.fromEntries(
    Object.entries(BLOCKED_OMNIROUTE_PROVIDER_ALIASES).map(([alias, provider]) => [
      alias,
      createBlockedProviderExecutor(provider),
    ]),
  ),
};

export const REGISTERED_EXECUTOR_IDS = Object.freeze(Object.keys(executors));

// Internal request/usage staging is independent of public provider registration.
// Auth06 will move this instance into the registered map with the catalog entry.
const gapGptExecutor = new CodexExecutor("gapgpt");

const defaultCache = new Map();

// #10394 — providers that exist ONLY as /v1/search endpoint entries (searchConfig but no
// transport in open-sse/providers/registry/) and have no chat-completions REGISTRY entry
// anywhere in open-sse/. Without this guard, getExecutor() silently falls through to
// DefaultExecutor's `PROVIDERS[provider] || PROVIDERS.openai` fallback, sending the user's
// real search API key (e.g. a Tavily `tvly-...` key) to OpenAI's endpoint. Search providers
// must be routed through /v1/search, never the chat-completions path. The set is derived
// from the registry so a new search-only provider is picked up automatically.
const CHAT_UNSUPPORTED_SEARCH_PROVIDERS = new Set(
  REGISTRY
    .filter((entry) => entry.searchConfig && !entry.transport)
    .flatMap((entry) => [
      entry.id,
      entry.alias,
      ...(Array.isArray(entry.aliases) ? entry.aliases : []),
    ])
    .filter(Boolean),
);

export function getExecutor(provider) {
  if (provider === "gapgpt") return gapGptExecutor;
  if (provider === "adobe-firefly-web") throw new Error("Adobe Firefly browser supports dedicated image/video adapters only");
  if (Object.hasOwn(executors, provider)) return executors[provider];
  provider = resolveProviderAlias(provider);
  if (Object.hasOwn(executors, provider)) return executors[provider];
  if (CHAT_UNSUPPORTED_SEARCH_PROVIDERS.has(provider)) {
    const err = new Error(
      `Provider "${provider}" is a search provider and does not support chat completions; use the /v1/search endpoint instead.`,
    );
    err.status = 400;
    throw err;
  }
  if (!defaultCache.has(provider)) defaultCache.set(provider, new DefaultExecutor(provider));
  return defaultCache.get(provider);
}

export function hasSpecializedExecutor(provider) {
  return !!executors[provider];
}

export { BaseExecutor } from "./base.js";
export { HyperAgentExecutor, HYPERAGENT_FALLBACK_MODELS } from "./hyperagent.js";
export { AntigravityExecutor } from "./antigravity.js";
export { AuggieExecutor } from "./auggie.js";
export { AzureExecutor } from "./azure.js";
export { AzureOpenAIExecutor } from "./azure-openai.js";
export { BedrockExecutor } from "./bedrock.js";
export { ChipotleExecutor } from "./chipotle.js";
export { GeminiCLIExecutor } from "./gemini-cli.js";
export { GithubExecutor } from "./github.js";
export { GheCopilotExecutor } from "./ghe-copilot.js";
export { MuseCodeExecutor } from "./muse-code.js";
export { DifyExecutor } from "./dify.js";
export { IFlowExecutor } from "./iflow.js";
export { InnerAiExecutor } from "./inner-ai.js";
export { QoderExecutor } from "./qoder.js";
export { KiroExecutor } from "./kiro.js";
export { KimchiExecutor } from "./kimchi.js";
export { KimiWebExecutor } from "./kimi-web.js";
export { CodexExecutor } from "./codex.js";
export { CursorExecutor } from "./cursor.js";
export { CursorApiExecutor } from "./cursor-api.js";
export { DevinDesktopExecutor } from "./devin-desktop.js";
export { FreebuffExecutor } from "./freebuff.js";
export { MinimaxCodeExecutor } from "./minimax-code.js";
export { WorkbuddyExecutor } from "./workbuddy.js";
export { ZcodeExecutor } from "./zcode.js";
export { ZedHostedExecutor } from "./zed-hosted.js";
export { VertexExecutor } from "./vertex.js";
export { DefaultExecutor } from "./default.js";
export { QwenExecutor } from "./qwen.js";
export { OpenCodeExecutor } from "./opencode.js";
export { OpenCodeZenExecutor } from "./opencode-zen.js";
export { OpenCodeGoExecutor } from "./opencode-go.js";
export { GrokWebExecutor } from "./grok-web.js";
export { PerplexityWebExecutor } from "./perplexity-web.js";
export { ChatGptWebExecutor } from "./chatgpt-web.js";
export { ChatGptWebCodexExecutor } from "./chatgpt-web-codex.js";
export { ClaudeWebExecutor } from "./claude-web.js";
export { DeepSeekWebExecutor } from "./deepseek-web.js";
export { DoubaoWebExecutor } from "./doubao-web.js";
export { GeminiWebExecutor } from "./gemini-web.js";
export { ZaiWebExecutor } from "./zai-web.js";
export { PromptQlExecutor } from "./promptql.js";
export { NotionWebExecutor } from "./notion-web.js";
export { NotrackWebExecutor } from "./notrack-web.js";
export { TencentAIStudioWebExecutor } from "./tencent-aistudio-web.js";
export { TinyCmsExecutor } from "./tinycms-web.js";
export { BlackboxWebExecutor } from "./blackbox-web.js";
export { ConolWebExecutor } from "./conol-web.js";
export { OllamaLocalExecutor } from "./ollama-local.js";
export { CommandCodeExecutor } from "./commandcode.js";
export { PollinationsExecutor } from "./pollinations.js";
export { PuterExecutor } from "./puter.js";
export { TheOldLlmExecutor } from "./theoldllm.js";
export { XiaomiTokenplanExecutor } from "./xiaomi-tokenplan.js";
export { XiaomiMimoExecutor } from "./xiaomi-mimo.js";
export { MimoFreeExecutor } from "./mimo-free.js";
export { MimocodeExecutor } from "./mimocode.js";
export { CodeBuddyExecutor } from "./codebuddy-cn.js";
export { XaiExecutor } from "./xai.js";
export { NlpCloudExecutor } from "./nlpcloud.js";
export { OneMinAiExecutor } from "./oneminai.js";
export { GrokCliExecutor } from "./grok-cli.js";
export { GitlabExecutor } from "./gitlab.js";
export { TraeExecutor } from "./trae.js";
export { DevinCliExecutor } from "./devin-cli.js";
export { WindsurfExecutor } from "./windsurf.js";
export { CopilotWebExecutor } from "./copilot-web.js";
export { CopilotM365WebExecutor } from "./copilot-m365-web.js";
export { VeoAIFreeWebExecutor } from "./veoaifree-web.js";
export { ZenmuxFreeExecutor } from "./zenmux-free.js";
export {
  UnsupportedOmniRouteWebSessionExecutor,
  BLOCKED_OMNIROUTE_PROVIDERS,
  BLOCKED_OMNIROUTE_PROVIDER_ALIASES,
} from "./unsupported-websession.js";
