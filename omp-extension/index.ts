import type { ExtensionAPI, ProviderConfig } from "@oh-my-pi/pi-coding-agent";
import { isBoolean, isNumber, isObject, isString } from "./typeChecks.js";

type ProviderModel = NonNullable<Parameters<ExtensionAPI["registerProvider"]>[1]["models"]>[number];
type OmpModel = ProviderModel & { supportsTools: boolean };
type Effort = NonNullable<NonNullable<ProviderModel["thinking"]>["efforts"]>[number];

/** Capability fields the mapper reads from gateway model metadata. */
type CapabilityBag = {
  reasoning?: boolean;
  thinkingFormat?: string;
  thinkingCanDisable?: boolean;
  thinkingEfforts?: readonly string[];
  contextWindow?: number;
  maxOutput?: number;
  vision?: boolean;
  tools?: boolean;
};

/**
 * Gateway capability object. `search` and `thinkingRange` arrive on `/v1/models`
 * and are ignored: omp speaks effort labels, and DurinDoor owns search plus budget ranges.
 */
type GatewayCapabilityInput = CapabilityBag & {
  search?: boolean;
  thinkingRange?: { min: number; max: number } | null;
};

/** One `/models` row. Missing capabilities are a malformed row and are skipped. */
type GatewayModelInput = {
  id: string;
  capabilities?: GatewayCapabilityInput | null;
};

/** Fields this extension writes on omp log records. Values stay JSON scalars. */
type RefreshLogContext = {
  found?: boolean;
  registered?: number;
  skipped?: number;
  error?: string;
};

/** omp calls this extension with its full API. Only the surface below is used. */
type DurinDoorPi = {
  logger: {
    debug(message: string, context?: RefreshLogContext): void;
    info(message: string, context?: RefreshLogContext): void;
    warn(message: string, context?: RefreshLogContext): void;
  };
  on(event: "session_start", handler: () => Promise<void> | void): void;
  registerCommand(
    name: string,
    options: { description?: string; handler: () => Promise<void> },
  ): void;
  registerProvider(name: string, config: ProviderConfig): void;
};

type _AssertExtends<A extends B, B> = A;
type _RealPiIsUsable = _AssertExtends<ExtensionAPI, DurinDoorPi>;

const EFFORT = {
  // SAFETY: Effort tokens are the fixed omp effort literals from ProviderModel.
  minimal: "minimal" as Effort,
  // SAFETY: Effort tokens are the fixed omp effort literals from ProviderModel.
  low: "low" as Effort,
  // SAFETY: Effort tokens are the fixed omp effort literals from ProviderModel.
  medium: "medium" as Effort,
  // SAFETY: Effort tokens are the fixed omp effort literals from ProviderModel.
  high: "high" as Effort,
  // SAFETY: Effort tokens are the fixed omp effort literals from ProviderModel.
  xhigh: "xhigh" as Effort,
  // SAFETY: Effort tokens are the fixed omp effort literals from ProviderModel.
  max: "max" as Effort,
};

const DEFAULT_BASE_URL = "http://127.0.0.1:20128/v1";
const GATEWAY_THINKING_COMPAT: OmpModel["compat"] = { thinkingFormat: "openai" };

type JsonScalar = string | number | boolean | null;
type JsonValue = JsonScalar | JsonValue[] | { [key: string]: JsonValue };

function positiveNumber(value: JsonScalar | undefined): value is number {
  if (!isNumber(value) || !Number.isFinite(value) || value <= 0) return false;
  return true;
}

/** omp sends OpenAI reasoning fields; DurinDoor translates them to each model's native thinking format. */
function thinkingCompat(capabilities: CapabilityBag): OmpModel["compat"] {
  return capabilities.reasoning === true ? GATEWAY_THINKING_COMPAT : undefined;
}

function effortsForThinkingFormat(format: string): readonly Effort[] | null {
  switch (format) {
    case "openai":
      return [EFFORT.minimal, EFFORT.low, EFFORT.medium, EFFORT.high, EFFORT.xhigh];
    case "commandcode":
      return [EFFORT.low, EFFORT.medium, EFFORT.high, EFFORT.xhigh, EFFORT.max];
    case "claude-adaptive":
      return [EFFORT.low, EFFORT.medium, EFFORT.high, EFFORT.max];
    case "claude-budget":
      return [EFFORT.low, EFFORT.medium, EFFORT.high, EFFORT.xhigh, EFFORT.max];
    case "gemini-level":
      return [EFFORT.minimal, EFFORT.low, EFFORT.medium, EFFORT.high];
    case "gemini-budget":
      return [EFFORT.low, EFFORT.medium, EFFORT.high];
    case "zai":
      return [EFFORT.low];
    case "qwen":
      return [EFFORT.low, EFFORT.medium, EFFORT.high];
    case "kimi":
      return [EFFORT.low, EFFORT.medium, EFFORT.high, EFFORT.max];
    case "deepseek":
      return [EFFORT.high, EFFORT.max];
    case "minimax":
      return [EFFORT.low];
    case "hunyuan":
      return [EFFORT.low, EFFORT.medium, EFFORT.high];
    case "step":
      return [EFFORT.low, EFFORT.medium, EFFORT.high];
    default:
      return null;
  }
}

function supportedEffort(value: string): Effort | null {
  switch (value) {
    case "minimal":
      return EFFORT.minimal;
    case "low":
      return EFFORT.low;
    case "medium":
      return EFFORT.medium;
    case "high":
      return EFFORT.high;
    case "xhigh":
      return EFFORT.xhigh;
    case "max":
      return EFFORT.max;
    default:
      return null;
  }
}

/** Keeps declared omp effort literals. An empty supported list falls through to format mapping. */
function declaredEfforts(capabilities: CapabilityBag): readonly Effort[] | null {
  if (!Array.isArray(capabilities.thinkingEfforts)) return null;
  const efforts: Effort[] = [];
  for (const item of capabilities.thinkingEfforts) {
    if (!isString(item)) continue;
    const effort = supportedEffort(item);
    if (!effort || efforts.includes(effort)) continue;
    efforts.push(effort);
  }
  return efforts.length > 0 ? efforts : null;
}

/** Uses declared thinkingEfforts before model and format fallbacks. */
function thinkingConfig(modelId: string, capabilities: CapabilityBag): OmpModel["thinking"] {
  if (capabilities.reasoning !== true) return undefined;
  const declared = declaredEfforts(capabilities);
  const bareModelId = modelId.toLowerCase().split("/").at(-1);
  const format = capabilities.thinkingFormat;
  let efforts: readonly Effort[] = [EFFORT.low, EFFORT.medium, EFFORT.high];
  if (declared) {
    efforts = declared;
  } else if (bareModelId === "k3") {
    efforts = [EFFORT.low, EFFORT.high, EFFORT.max];
  } else if (
    bareModelId?.includes("gpt-5.6-sol") ||
    bareModelId?.includes("gpt-5.6-terra") ||
    bareModelId?.includes("gpt-5.6-luna")
  ) {
    efforts = [EFFORT.minimal, EFFORT.low, EFFORT.medium, EFFORT.high, EFFORT.xhigh, EFFORT.max];
  } else if (isString(format)) {
    const mapped = effortsForThinkingFormat(format);
    if (mapped) efforts = mapped;
  }
  return {
    mode: "effort",
    efforts,
    ...(isBoolean(capabilities.thinkingCanDisable) && {
      requiresEffort: !capabilities.thinkingCanDisable,
    }),
  };
}

function isJsonRecord(value: JsonValue): value is { [key: string]: JsonValue } {
  return isObject(value) && value !== null && !Array.isArray(value);
}

function readJsonRecord(value: JsonValue): { [key: string]: JsonValue } | null {
  if (!isJsonRecord(value)) return null;
  return value;
}

/**
 * Accepts one JSON.parse node. Nested nodes are visited first, so an array or
 * record is kept only when every child already passed this same check.
 */
function acceptJsonNode(_key: string, value: JsonValue): JsonValue {
  if (value === null || isString(value) || isNumber(value) || isBoolean(value)) return value;
  if (Array.isArray(value) || isJsonRecord(value)) return value;
  throw new TypeError("GET /models returned a non-JSON value");
}

/** Parses the `/models` body text. Invalid JSON and non-JSON nodes both fail. */
function parseModelsJson(text: string): JsonValue {
  try {
    return JSON.parse(text, acceptJsonNode);
  } catch (cause) {
    if (cause instanceof SyntaxError) throw cause;
    throw new Error("GET /models returned malformed JSON", { cause });
  }
}

function readCapabilityBag(value: JsonValue): CapabilityBag | null {
  const record = readJsonRecord(value);
  if (!record) return null;
  const out: CapabilityBag = {};
  if (isBoolean(record.reasoning)) out.reasoning = record.reasoning;
  if (isString(record.thinkingFormat)) out.thinkingFormat = record.thinkingFormat;
  if (isBoolean(record.thinkingCanDisable)) out.thinkingCanDisable = record.thinkingCanDisable;
  if (Array.isArray(record.thinkingEfforts)) {
    const efforts: string[] = [];
    for (const item of record.thinkingEfforts) {
      if (isString(item)) efforts.push(item);
    }
    out.thinkingEfforts = efforts;
  }
  if (isNumber(record.contextWindow)) out.contextWindow = record.contextWindow;
  if (isNumber(record.maxOutput)) out.maxOutput = record.maxOutput;
  if (isBoolean(record.vision)) out.vision = record.vision;
  if (isBoolean(record.tools)) out.tools = record.tools;
  return out;
}

function readGatewayModelEntry(value: JsonValue): GatewayModelInput | null {
  const record = readJsonRecord(value);
  if (!record || !isString(record.id)) return null;
  const capabilities = readCapabilityBag(record.capabilities ?? null);
  if (!capabilities) return null;
  return { id: record.id, capabilities };
}

/** Maps DurinDoor capability metadata to omp's model budget and feature fields. */
export function mapDurinDoorModels(entries: readonly (GatewayModelInput | null)[]) {
  const models: OmpModel[] = [];
  let skipped = 0;

  for (const entry of entries) {
    if (!isObject(entry) || entry === null || Array.isArray(entry) || !entry.capabilities) {
      skipped++;
      continue;
    }
    const { capabilities } = entry;
    if (!positiveNumber(capabilities.contextWindow) || !positiveNumber(capabilities.maxOutput)) {
      skipped++;
      continue;
    }

    const compat = thinkingCompat(capabilities);
    const thinking = thinkingConfig(entry.id, capabilities);
    models.push({
      id: entry.id,
      name: entry.id,
      reasoning: capabilities.reasoning === true,
      input: capabilities.vision === true ? ["text", "image"] : ["text"],
      supportsTools: capabilities.tools === true,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      contextWindow: capabilities.contextWindow,
      maxTokens: capabilities.maxOutput,
      ...(compat && { compat }),
      ...(thinking && { thinking }),
    });
  }

  return { models, skipped };
}

/** Reads non-empty DurinDoor settings from omp's process environment without exposing secret material. */
function environmentString(key: "DURINDOOR_BASE_URL", fallback: string): string;
function environmentString(key: "DURINDOOR_API_KEY"): string | undefined;
function environmentString(
  key: "DURINDOOR_BASE_URL" | "DURINDOOR_API_KEY",
  fallback?: string,
): string | undefined {
  const value = process.env[key];
  if (!isString(value)) return fallback;
  const trimmed = value.trim();
  return trimmed ? trimmed : fallback;
}

function parseModelsPayload(payload: JsonValue): GatewayModelInput[] {
  const record = readJsonRecord(payload);
  if (!record || !Array.isArray(record.data)) {
    throw new Error("GET /models returned malformed JSON");
  }
  const entries: GatewayModelInput[] = [];
  for (const item of record.data) {
    const entry = readGatewayModelEntry(item);
    if (entry) entries.push(entry);
  }
  return entries;
}

/** Fetches current gateway metadata and atomically replaces omp's in-memory DurinDoor provider. */
async function refresh(pi: DurinDoorPi): Promise<void> {
  try {
    const baseUrl = environmentString("DURINDOOR_BASE_URL", DEFAULT_BASE_URL);
    const apiKey = environmentString("DURINDOOR_API_KEY");
    pi.logger.debug("DurinDoor API key configuration", { found: Boolean(apiKey) });
    const response = await fetch(`${baseUrl.replace(/\/+$/, "")}/models`, {
      headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : undefined,
    });
    if (!response.ok) throw new Error(`GET /models returned HTTP ${response.status}`);

    const rawJson = parseModelsJson(await response.text());
    const parsedEntries = parseModelsPayload(rawJson);
    const { models, skipped } = mapDurinDoorModels(parsedEntries);
    if (models.length === 0) {
      pi.logger.warn("DurinDoor model refresh returned no usable models", { skipped });
      return;
    }
    pi.registerProvider("durindoor", {
      baseUrl,
      // omp's OpenAI transport recognizes N/A as its no-auth sentinel and omits Authorization.
      apiKey: apiKey ?? "N/A",
      ...(apiKey && { authHeader: true }),
      // omp always speaks Chat Completions to DurinDoor; gateway is the translation boundary for each upstream transport.
      api: "openai-completions",
      models,
    });
    pi.logger.info("DurinDoor models refreshed", { registered: models.length, skipped });
  } catch (error) {
    pi.logger.warn("DurinDoor model refresh failed; continuing without gateway models", {
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

export default function durindoorExtension(pi: DurinDoorPi): void {
  pi.on("session_start", async () => refresh(pi));
  pi.registerCommand("durindoor-refresh", {
    description: "Refresh models from DurinDoor",
    handler: async () => refresh(pi),
  });
}
