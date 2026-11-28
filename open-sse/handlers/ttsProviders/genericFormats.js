// Generic config-driven TTS handlers — dispatched by ttsConfig.format.
// Each handler accepts { baseUrl, apiKey, text, modelId, voiceId, proxyOptions } and returns { base64, format }.
import { responseToBase64, throwUpstreamError } from "./_base.js";
import minimaxTts from "./minimax.js";
import { proxyAwareFetch } from "../../utils/proxyFetch.js";
import { createErrorResult } from "../../utils/error.js";

// Hyperbolic: POST { text } → { audio: base64 }
async function hyperbolic({ baseUrl, apiKey, text }) {
  const res = await fetch(baseUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Authorization": `Bearer ${apiKey}` },
    body: JSON.stringify({ text })
  });
  if (!res.ok) await throwUpstreamError(res);
  const data = await res.json();
  return { base64: data.audio, format: "mp3" };
}

// Deepgram: model via query, Token auth, returns binary
async function deepgram({ baseUrl, apiKey, text, modelId }) {
  const url = new URL(baseUrl);
  url.searchParams.set("model", modelId || "aura-asteria-en");
  const res = await fetch(url.toString(), {
    method: "POST",
    headers: { "Content-Type": "application/json", "Authorization": `Token ${apiKey}` },
    body: JSON.stringify({ text })
  });
  if (!res.ok) await throwUpstreamError(res);
  return responseToBase64(res, "mp3");
}

// Hosted Magpie's HTTP API uses multipart fields and returns WAV, not JSON input.
async function nvidia({ baseUrl, apiKey, text, modelId, voiceId, language, proxyOptions }) {
  if (modelId !== "nvidia/magpie-tts-multilingual") {
    return createErrorResult(400, `Unsupported NVIDIA speech model: ${modelId}`);
  }
  const body = new FormData();
  body.append("text", text);
  body.append("language", language || "en-US");
  body.append("voice", voiceId || "Magpie-Multilingual.EN-US.Aria");
  body.append("encoding", "LINEAR_PCM");
  body.append("sample_rate_hz", "44100");
  const res = await proxyAwareFetch(baseUrl, {
    method: "POST",
    headers: { "Authorization": `Bearer ${apiKey}` },
    body,
  }, proxyOptions);
  if (!res.ok) await throwUpstreamError(res);
  return responseToBase64(res, "wav");
}

// HuggingFace: POST {baseUrl}/{modelId} { inputs: text } → binary
async function huggingface({ baseUrl, apiKey, text, modelId }) {
  if (!modelId || modelId.includes("..")) throw new Error("Invalid HuggingFace model ID");
  const res = await fetch(`${baseUrl}/${encodeURIComponent(modelId)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Authorization": `Bearer ${apiKey}` },
    body: JSON.stringify({ inputs: text })
  });
  if (!res.ok) await throwUpstreamError(res);
  return responseToBase64(res, "wav");
}

// Fish Audio: model travels in an HTTP header, the voice is a reference_id, returns binary
async function fishAudio({ baseUrl, apiKey, text, modelId, voiceId, proxyOptions }) {
  const res = await proxyAwareFetch(baseUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${apiKey}`,
      "model": modelId || "s2.1-pro-free"
    },
    body: JSON.stringify({
      text,
      format: "mp3",
      ...(voiceId ? { reference_id: voiceId } : null)
    })
  }, proxyOptions);
  if (!res.ok) await throwUpstreamError(res);
  return responseToBase64(res, "mp3");
}

// Inworld: Basic auth, JSON { audioContent }
async function inworld({ baseUrl, apiKey, text, modelId, voiceId }) {
  const res = await fetch(baseUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Authorization": `Basic ${apiKey}` },
    body: JSON.stringify({
      text,
      voiceId: voiceId || "Alex",
      modelId: modelId || "inworld-tts-1.5-mini",
      audioConfig: { audioEncoding: "MP3" }
    })
  });
  if (!res.ok) await throwUpstreamError(res);
  const data = await res.json();
  if (!data.audioContent) throw new Error("Inworld TTS returned no audio");
  return { base64: data.audioContent, format: "mp3" };
}

// Cartesia: X-API-Key header
async function cartesia({ baseUrl, apiKey, text, modelId, voiceId, voice }) {
  const res = await fetch(baseUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-API-Key": apiKey,
      "Cartesia-Version": "2024-06-10"
    },
    body: JSON.stringify({
      model_id: modelId || "sonic-2",
      transcript: text,
      ...((voice || voiceId) ? { voice: { mode: "id", id: voice || voiceId } } : null),
      output_format: { container: "mp3", bit_rate: 128000, sample_rate: 44100 }
    })
  });
  if (!res.ok) await throwUpstreamError(res);
  return responseToBase64(res, "mp3");
}

// PlayHT: token format "userId:apiKey", voice = s3 URL
async function playht({ baseUrl, apiKey, text, modelId, voiceId }) {
  const [userId, key] = (apiKey || ":").split(":");
  const res = await fetch(baseUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Accept": "audio/mpeg",
      "X-USER-ID": userId || "",
      "Authorization": `Bearer ${key || apiKey}`
    },
    body: JSON.stringify({
      text,
      voice: voiceId || "s3://voice-cloning-zero-shot/d9ff78ba-d016-47f6-b0ef-dd630f59414e/female-cs/manifest.json",
      voice_engine: modelId || "PlayDialog",
      output_format: "mp3",
      speed: 1
    })
  });
  if (!res.ok) await throwUpstreamError(res);
  return responseToBase64(res, "mp3");
}

// Coqui (local, noAuth): POST { text, speaker_id } → WAV
async function coqui({ baseUrl, text, voiceId }) {
  const res = await fetch(baseUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, ...(voiceId ? { speaker_id: voiceId } : null) })
  });
  if (!res.ok) await throwUpstreamError(res);
  return responseToBase64(res, "wav");
}

// Tortoise (local, noAuth)
async function tortoise({ baseUrl, text, voiceId }) {
  const res = await fetch(baseUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, voice: voiceId || "random" })
  });
  if (!res.ok) await throwUpstreamError(res);
  return responseToBase64(res, "wav");
}

// OpenAI-compatible upstream (qwen3-tts, etc.)
// The caller's AbortSignal belongs to the fetch init, never to the provider
// body: an AbortSignal serializes to `{}`, so a client disconnect reached the
// upstream provider as an empty field instead of cancelling the request (#2770).
async function openaiCompat({ baseUrl, apiKey, text, modelId, voiceId, proxyOptions, responseFormat, ...options }) {
  const headers = { "Content-Type": "application/json" };
  if (apiKey) headers["Authorization"] = `Bearer ${apiKey}`;
  const { language, model: _model, input: _input, voice, signal, ...bodyOptions } = options;
  const body = {
    model: modelId,
    input: text,
    voice: voice || voiceId || "alloy",
    response_format: "mp3",
    speed: 1.0,
    ...bodyOptions,
  };
  const res = await proxyAwareFetch(baseUrl, {
    method: "POST", headers, body: JSON.stringify(body), signal
  }, proxyOptions);
  if (!res.ok) await throwUpstreamError(res);
  if (responseFormat !== "json") {
    return { success: true, response: new Response(res.body, { headers: { "Content-Type": res.headers.get("content-type") || `audio/${body.response_format}`, "Access-Control-Allow-Origin": "*" } }) };
  }
  return responseToBase64(res, body.response_format);
}

// xAI Voice: no model field; raw MP3 by default, JSON when timestamps requested.
// The caller's AbortSignal belongs to the fetch init, never to the provider
// body: an AbortSignal serializes to `{}`, so a client disconnect reached the
// upstream provider as an empty field instead of cancelling the request (#2770).
async function xaiTts({ baseUrl, apiKey, text, voiceId, proxyOptions, language, ...options }) {
  if (!language) throw new Error("xAI TTS requires language");
  const { model: _model, input: _input, voice, response_format: _responseFormat, signal, ...bodyOptions } = options;
  const res = await proxyAwareFetch(baseUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Authorization": `Bearer ${apiKey}` },
    body: JSON.stringify({ text, voice_id: voice || voiceId || "eve", language, ...bodyOptions }),
    signal,
  }, proxyOptions);
  if (!res.ok) await throwUpstreamError(res);
  return { success: true, response: new Response(res.body, { headers: { "Content-Type": res.headers.get("content-type") || "audio/mpeg", "Access-Control-Allow-Origin": "*" } }) };
}
// format → handler dispatcher
export const FORMAT_HANDLERS = {
  hyperbolic,
  deepgram,
  "nvidia-tts": nvidia,
  "huggingface-tts": huggingface,
  inworld,
  cartesia,
  playht,
  coqui,
  tortoise,
  openai: openaiCompat,
  "minimax-tts": minimaxTts,
  "xai-tts": xaiTts,
  "fish-audio": fishAudio
};
