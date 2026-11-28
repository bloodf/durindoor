import { UPDATER_CONFIG } from "@/shared/constants/config";
import { getConsistentMachineId } from "@/shared/utils/machineId";
import { getProviderByAlias, WEB_COOKIE_PROVIDERS } from "@/shared/constants/providers";
import { resolveProviderAlias } from "open-sse/services/model.js";
import { isObject, isString } from "../../../../shared/utils/typeChecks.js";
import { SKIPPED_WEB_SESSION_ERROR } from "@/lib/providers/conversationProbe.js";

const CLI_TOKEN_SALT = "9r-cli-auth";

class ModelTestTransportError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Connect-stage codes: the loopback request never reached a listener, so
// replaying it in process cannot run or bill the completion twice.
const LOOPBACK_UNREACHABLE_CODES = new Set([
  "ECONNREFUSED", "EADDRNOTAVAIL", "EAFNOSUPPORT", "ENETUNREACH", "EHOSTUNREACH", "ENOTFOUND", "UND_ERR_CONNECT_TIMEOUT"
]);

/**
 * Managed hosts may not serve the app on 127.0.0.1:PORT (decolua/9router#3852).
 * The chat probe then runs the chat handler directly, with the same headers.
 */
async function fetchChatProbe(url, init) {
  try {
    return await fetch(url, init);
  } catch (error) {
    if (!LOOPBACK_UNREACHABLE_CODES.has(error?.cause?.code)) throw error;
    const { handleChat } = await import("@/sse/handlers/chat.js");
    return handleChat(new Request(url, init));
  }
}

async function fetchModelTest(url, init, send = fetch) {
  try {
    return await send(url, init);
  } catch (error) {
    if (error?.name === "TimeoutError") {
      throw new ModelTestTransportError(408, "Request timed out");
    }
    if (error instanceof TypeError) {
      throw new ModelTestTransportError(502, "Connection failed");
    }
    throw error;
  }
}

function createSilentWavFile() {
  const sampleRate = 16000;
  const channels = 1;
  const bitsPerSample = 16;
  const durationMs = 250;
  const sampleCount = Math.max(1, Math.floor(sampleRate * durationMs / 1000));
  const dataSize = sampleCount * channels * (bitsPerSample / 8);
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeAscii = (offset, value) => {
    for (let i = 0; i < value.length; i += 1) {
      view.setUint8(offset + i, value.charCodeAt(i));
    }
  };

  writeAscii(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(8, "WAVE");
  writeAscii(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * channels * (bitsPerSample / 8), true);
  view.setUint16(32, channels * (bitsPerSample / 8), true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(36, "data");
  view.setUint32(40, dataSize, true);

  return new Blob([buffer], { type: "audio/wav" });
}

async function getInternalHeaders() {
  const headers = { "Content-Type": "application/json" };
  headers["x-9r-cli-token"] = await getConsistentMachineId(CLI_TOKEN_SALT);
  return headers;
}

// A chat probe on a web-session LLM provider opens a real conversation on the user's account and
// gets it suspended (OmniRoute #14780/#14818). Skipped, not failed: callers must not colour or hide it.
// Music-only web providers (suno/udio) have no chat surface and are not matched.
function isConversationChatModel(model) {
  const prefix = isString(model) ? model.split("/", 1)[0] : "";
  const provider = getProviderByAlias(resolveProviderAlias(prefix));
  const web = provider && WEB_COOKIE_PROVIDERS[provider.id];
  return Boolean(web && (!web.serviceKinds || web.serviceKinds.includes("llm")));
}

async function pingModelByKindImpl(model, kind, baseUrl, connectionId, signal) {
  signal?.throwIfAborted();
  const timeoutSignal = (ms) => signal ? AbortSignal.any([signal, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms);
  const headers = await getInternalHeaders();
  signal?.throwIfAborted();
  if (isString(connectionId) && connectionId.trim()) {
    headers["x-connection-id"] = connectionId.trim();
  }
  const start = Date.now();

  if (kind === "embedding") {
    const res = await fetchModelTest(`${baseUrl}/api/v1/embeddings`, {
      method: "POST",
      headers,
      body: JSON.stringify({ model, input: "test" }),
      signal: timeoutSignal(15000)
    });
    const latencyMs = Date.now() - start;
    const rawText = await res.text().catch(() => "");
    let parsed = null;
    try {parsed = rawText ? JSON.parse(rawText) : null;} catch {}

    if (!res.ok) {
      const detail = parsed?.error?.message || parsed?.error || rawText;
      return { ok: false, latencyMs, error: `HTTP ${res.status}${detail ? `: ${String(detail).slice(0, 240)}` : ""}`, status: res.status };
    }
    const hasEmbedding = Array.isArray(parsed?.data) && parsed.data.length > 0 && Array.isArray(parsed.data[0]?.embedding);
    if (!hasEmbedding) {
      return { ok: false, latencyMs, status: res.status, error: "Provider returned no embedding data" };
    }
    return { ok: true, latencyMs, error: null, status: res.status };
  }

  if (kind === "image") {
    const imageBody = { model, prompt: "test" };
    if (model === "nvidia/black-forest-labs/flux.1-kontext-dev") imageBody.image = "data:image/png;example_id,0";
    const res = await fetchModelTest(`${baseUrl}/api/v1/images/generations`, {
      method: "POST",
      headers,
      body: JSON.stringify(imageBody),
      signal: timeoutSignal(60000)
    });
    const latencyMs = Date.now() - start;
    const rawText = await res.text().catch(() => "");
    let parsed = null;
    try {parsed = rawText ? JSON.parse(rawText) : null;} catch {}

    if (!res.ok) {
      const detail = parsed?.error?.message || parsed?.msg || parsed?.message || parsed?.error || rawText;
      return { ok: false, latencyMs, error: `HTTP ${res.status}${detail ? `: ${String(detail).slice(0, 240)}` : ""}`, status: res.status };
    }

    const hasImages = Array.isArray(parsed?.data) && parsed.data.some((item) => item?.url || item?.b64_json);
    if (!hasImages) {
      return { ok: false, latencyMs, status: res.status, error: "Provider returned no image data for this model" };
    }
    return { ok: true, latencyMs, error: null, status: res.status };
  }

  if (kind === "tts") {
    const res = await fetchModelTest(`${baseUrl}/api/v1/audio/speech`, {
      method: "POST",
      headers: { ...headers, "content-type": "application/json" },
      body: JSON.stringify({ model, input: "Test.", response_format: "mp3" }),
      signal: timeoutSignal(30000)
    });
    const latencyMs = Date.now() - start;
    const buf = new Uint8Array(await res.arrayBuffer().catch(() => new ArrayBuffer(0)));
    // A JSON error body is not audio, even on a 200.
    const looksAudio = buf.length > 512 && buf[0] !== 0x7b;

    if (!res.ok || !looksAudio) {
      const text = new TextDecoder().decode(buf.slice(0, 240));
      let detail = text;
      try { detail = JSON.parse(text)?.error?.message || text; } catch {}
      return { ok: false, latencyMs, status: res.status, error: `HTTP ${res.status}${detail ? `: ${String(detail).slice(0, 240)}` : ""}` };
    }
    return { ok: true, latencyMs, error: null, status: res.status };
  }

  if (kind === "stt") {
    const form = new FormData();
    const sampleAudio = createSilentWavFile();
    form.append("file", sampleAudio, "test.wav");
    form.append("model", model);

    const res = await fetchModelTest(`${baseUrl}/api/v1/audio/transcriptions`, {
      method: "POST",
      headers: Object.fromEntries(Object.entries(headers).filter(([key]) => key.toLowerCase() !== "content-type")),
      body: form,
      signal: timeoutSignal(15000)
    });
    const latencyMs = Date.now() - start;
    const rawText = await res.text().catch(() => "");
    let parsed = null;
    try {parsed = rawText ? JSON.parse(rawText) : null;} catch {}

    if (!res.ok) {
      const detail = parsed?.error?.message || parsed?.msg || parsed?.message || parsed?.error || rawText;
      return { ok: false, latencyMs, error: `HTTP ${res.status}${detail ? `: ${String(detail).slice(0, 240)}` : ""}`, status: res.status };
    }

    const text = isString(parsed?.text) ? parsed.text : "";
    if (!text.trim()) {
      return { ok: false, latencyMs, status: res.status, error: "Provider returned no transcription text for this model" };
    }
    return { ok: true, latencyMs, error: null, status: res.status };
  }

  if (kind === "rerank") {
    const res = await fetchModelTest(`${baseUrl}/api/v1/rerank`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model,
        query: "ping",
        documents: ["hello world"],
        top_n: 1
      }),
      signal: timeoutSignal(15000)
    });
    const latencyMs = Date.now() - start;
    const rawText = await res.text().catch(() => "");
    let parsed = null;
    try {parsed = rawText ? JSON.parse(rawText) : null;} catch {}

    if (!res.ok) {
      const detail = parsed?.error?.message || parsed?.msg || parsed?.message || parsed?.error || rawText;
      return { ok: false, latencyMs, error: `HTTP ${res.status}${detail ? `: ${String(detail).slice(0, 240)}` : ""}`, status: res.status };
    }

    const results = Array.isArray(parsed?.results) ? parsed.results :
    Array.isArray(parsed?.data) ? parsed.data :
    null;
    if (!results) {
      return { ok: false, latencyMs, status: res.status, error: "Provider returned no rerank results for this model" };
    }
    return { ok: true, latencyMs, error: null, status: res.status };
  }

  if (kind === "systemone") {
    const res = await fetchModelTest(`${baseUrl}/api/v1/systemone`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model,
        state: "Customer: I was charged twice for my order this morning.",
        questions: {
          probe: { type: "noul", instructions: "Is the customer reporting a billing problem?" }
        }
      }),
      signal: timeoutSignal(15000)
    });
    const latencyMs = Date.now() - start;
    const rawText = await res.text().catch(() => "");
    let parsed = null;
    try {parsed = rawText ? JSON.parse(rawText) : null;} catch {}

    if (!res.ok) {
      const detail = parsed?.error?.message || parsed?.msg || parsed?.message || parsed?.error || rawText;
      return { ok: false, latencyMs, error: `HTTP ${res.status}${detail ? `: ${String(detail).slice(0, 240)}` : ""}`, status: res.status };
    }

    const hasAnswers = isObject(parsed?.answers) && Object.keys(parsed.answers).length > 0;
    if (!hasAnswers) {
      return { ok: false, latencyMs, status: res.status, error: "Provider returned no answers for this model" };
    }
    return { ok: true, latencyMs, error: null, status: res.status };
  }

  // Only the chat fallback creates a conversation; media/embedding/etc. kinds above are untouched.
  if (isConversationChatModel(model)) {
    return {
      ok: false,
      latencyMs: 0,
      status: 422,
      skipped: true,
      error: SKIPPED_WEB_SESSION_ERROR
    };
  }

  const res = await fetchModelTest(`${baseUrl}/api/v1/chat/completions`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      model,
      // 1024 tokens: reasoning models (ClinePass/kimi-k3, deepseek-v4-pro, etc.) spend
      // their budget on chain-of-thought before emitting an answer. A tiny probe like
      // max_tokens:16 starves the answer and yields a false "no choices" failure.
      // See issue #3010.
      max_tokens: 1024,
      stream: false,
      messages: [{ role: "user", content: "hi" }]
    }),
    // High-effort reasoning models can take more than 15 s to answer (decolua/9router#4825).
    signal: timeoutSignal(60000)
  }, fetchChatProbe);
  const latencyMs = Date.now() - start;

  const rawText = await res.text().catch(() => "");
  let parsed = null;
  try {parsed = rawText ? JSON.parse(rawText) : null;} catch {}

  if (!res.ok) {
    const detail = parsed?.error?.message || parsed?.msg || parsed?.message || parsed?.error || rawText;
    return { ok: false, latencyMs, error: `HTTP ${res.status}${detail ? `: ${String(detail).slice(0, 240)}` : ""}`, status: res.status };
  }

  const providerStatus = parsed?.status;
  const providerMsg = parsed?.msg || parsed?.message;
  const hasProviderErrorStatus = providerStatus !== undefined &&
  providerStatus !== null &&
  String(providerStatus) !== "200" &&
  String(providerStatus) !== "0";
  if (hasProviderErrorStatus) {
    return {
      ok: false,
      latencyMs,
      status: res.status,
      error: providerMsg ?
      `Provider status ${providerStatus}: ${String(providerMsg).slice(0, 240)}` :
      `Provider status ${providerStatus}`
    };
  }

  if (parsed?.error) {
    const providerError = parsed?.error?.message || parsed?.error || "Provider returned an error";
    return {
      ok: false,
      latencyMs,
      status: res.status,
      error: String(providerError).slice(0, 240)
    };
  }

  const hasChoices = Array.isArray(parsed?.choices) && parsed.choices.length > 0;
  if (!hasChoices) {
    return {
      ok: false,
      latencyMs,
      status: res.status,
      error: "Provider returned no completion choices for this model"
    };
  }

  // Soft-pass (issue #3010): a reasoning model may burn its whole budget on
  // chain-of-thought and return finish_reason:"length" with empty content but
  // non-empty reasoning/thinking. That's a successful connection, not a failure.
  // It is the sole exception to the nonblank-content requirement below.
  const firstChoice = parsed.choices[0] || {};
  const hasReasoning = Boolean(
    firstChoice.message?.reasoning ||
    firstChoice.message?.reasoning_content ||
    firstChoice.message?.thinking ||
    firstChoice.message?.thinking_content
  );
  const contentEmpty = !String(firstChoice.message?.content || "").trim();
  const isReasoningOnlySoftPass = firstChoice.finish_reason === "length" && contentEmpty && hasReasoning;
  if (isReasoningOnlySoftPass) {
    return { ok: true, latencyMs, error: null, status: res.status, note: "reasoning-only response (length-limited)" };
  }

  // A tool call is a valid completion even when there is no assistant text.
  const hasToolCalls = Array.isArray(firstChoice.message?.tool_calls) && firstChoice.message.tool_calls.length > 0;
  if (contentEmpty && !hasToolCalls) {
    return {
      ok: false,
      latencyMs,
      status: res.status,
      error: "Provider returned empty completion content for this model"
    };
  }

  return { ok: true, latencyMs, error: null, status: res.status };
}

export async function pingModelByKind(model, kind, baseUrl = `http://127.0.0.1:${process.env.PORT || UPDATER_CONFIG.appPort}`, connectionId = null, signal) {
  const start = Date.now();
  try {
    return await pingModelByKindImpl(model, kind, baseUrl, connectionId, signal);
  } catch (error) {
    if (!(error instanceof ModelTestTransportError)) throw error;
    return { ok: false, status: error.status, error: error.message, latencyMs: Date.now() - start };
  }
}
