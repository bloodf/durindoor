// Check if running in Node.js environment (has fs module)
import { isBrowser, isFunction, isString, isUndefined, runtimeTypeName } from "../../src/shared/utils/typeChecks.js";
const isNode = !isUndefined(globalThis.process) && process.versions?.node && !isBrowser();

// Check if logging is enabled via environment variable (default: false)
const LOGGING_ENABLED = !isUndefined(globalThis.process) && process.env?.ENABLE_REQUEST_LOGS === 'true';

let fs = null;
let path = null;
let LOGS_DIR = null;

// Lazy load Node.js modules (avoid top-level await)
async function ensureNodeModules() {
  if (!isNode || !LOGGING_ENABLED || fs) return;
  try {
    fs = await import("fs");
    path = await import("path");
    LOGS_DIR = path.join(!isUndefined(globalThis.process) && process.cwd ? process.cwd() : ".", "logs");
  } catch {

    // Running in non-Node environment (Worker, Browser, etc.)
  }}

// Format timestamp for folder name: 20251228_143045_123
function formatTimestamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  const y = date.getFullYear();
  const m = pad(date.getMonth() + 1);
  const d = pad(date.getDate());
  const h = pad(date.getHours());
  const min = pad(date.getMinutes());
  const s = pad(date.getSeconds());
  const ms = String(date.getMilliseconds()).padStart(3, "0");
  return `${y}${m}${d}_${h}${min}${s}_${ms}`;
}

// Create log session folder: {sourceFormat}_{targetFormat}_{model}_{timestamp}
async function createLogSession(sourceFormat, targetFormat, model) {
  await ensureNodeModules();
  if (!fs || !LOGS_DIR) return null;

  try {
    if (!fs.existsSync(LOGS_DIR)) {
      fs.mkdirSync(LOGS_DIR, { recursive: true, mode: 0o700 });
    }

    const timestamp = formatTimestamp();
    const safeSource = String(sourceFormat || "unknown").replace(/[^A-Za-z0-9_-]/g, "-").slice(0, 32);
    const safeTarget = String(targetFormat || "unknown").replace(/[^A-Za-z0-9_-]/g, "-").slice(0, 32);
    const safeModel = String(model || "unknown").replace(/[^A-Za-z0-9_-]/g, "-").slice(0, 128);
    const folderName = `${safeSource}_${safeTarget}_${safeModel}_${timestamp}`;
    const sessionPath = fs.mkdtempSync(path.join(LOGS_DIR, `${folderName}-`));


    return sessionPath;
  } catch (err) {
    console.log("[LOG] Failed to create log session:", err.message);
    return null;
  }
}

// Write JSON file
function writeJsonFile(sessionPath, filename, data) {
  if (!fs || !sessionPath) return;

  try {
    const filePath = path.join(sessionPath, filename);
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), { mode: 0o600 });
  } catch (err) {
    console.log(`[LOG] Failed to write ${filename}:`, err.message);
  }
}

const REDACTED = "[redacted]";
const SESSION_METADATA_PATTERN = "session[-_]?id|chatgpt[-_]?account[-_]?id|prompt[-_]?cache[-_]?key";
const SENSITIVE_HEADER_RE = new RegExp(`(?:authorization|auth|cookie|token|secret|signature|password|credential|(?:^|[-_])key(?:$|[-_])|${SESSION_METADATA_PATTERN})`, "i");
const SENSITIVE_QUERY_RE = new RegExp(`^(?:access[-_]?token|refresh[-_]?token|id[-_]?token|session[-_]?token|ctoken|token|api[-_]?key|key|auth|authorization|cookie|secret|client[-_]?secret|password|private[-_]?key|signature|sig|${SESSION_METADATA_PATTERN})$`, "i");

export function maskSensitiveText(value) {
  return String(value ?? "").
  replace(/\bBearer\s+\S+/gi, "Bearer [redacted]").
  replace(
    /("(?:access[-_]?token|refresh[-_]?token|id[-_]?token|session[-_]?token|ctoken|token|x[-_]?api[-_]?key|api[-_]?key|key|auth|authorization|proxy[-_]?authorization|cookie|set[-_]?cookie|secret|client[-_]?secret|password|private[-_]?key|signature|sig|session[-_]?id|chatgpt[-_]?account[-_]?id|prompt[-_]?cache[-_]?key)"\s*:\s*")[^"]*"/gi,
    '$1[redacted]"'
  ).
  replace(/([A-Za-z0-9_-]*(?:auth(?:orization)?|cookie|token|key|secret|signature|password|credential|session[-_]?id|chatgpt[-_]?account[-_]?id|prompt[-_]?cache[-_]?key)[A-Za-z0-9_-]*\s*:\s*)[^\r\n]+/gi, "$1[redacted]").
  replace(
    /((?:[?&;#]\s*|^)(?:access[-_]?token|refresh[-_]?token|id[-_]?token|session[-_]?token|ctoken|token|api[-_]?key|key|auth|authorization|cookie|secret|client[-_]?secret|password|private[-_]?key|signature|sig|session[-_]?id|chatgpt[-_]?account[-_]?id|prompt[-_]?cache[-_]?key)=)[^&;\s]+/gi,
    "$1[redacted]"
  );
}

/**
 * Redact credentials before writing optional request diagnostics to disk.
 * Header names remain visible for troubleshooting, but their values never do.
 */
export function maskSensitiveHeaders(headers) {
  if (!headers) return {};
  const entries = isFunction(headers.entries) ?
  Array.from(headers.entries()) :
  Object.entries(headers);
  return Object.fromEntries(entries.map(([key, value]) => [
  key,
  SENSITIVE_HEADER_RE.test(String(key)) ? REDACTED : value]
  ));
}

function diagnosticHeaders(headers, redact = (value) => value) {
  return Object.fromEntries(Object.entries(maskSensitiveHeaders(headers)).slice(0, 64).map(([key, value]) => [
    String(key).replace(/[\r\n\0]/g, " ").slice(0, 128),
    redact(String(value ?? "")).replace(/[\r\n\0]/g, " ").slice(0, 1024)
  ]));
}

/** Redact credential-bearing query parameters while preserving the target. */
export function maskSensitiveUrl(value) {
  if (value == null) return value;
  const raw = String(value);
  try {
    const isAbsolute = /^[a-z][a-z\d+.-]*:\/\//i.test(raw);
    const parsed = new URL(raw, "http://request-log.invalid");
    if (parsed.username) parsed.username = REDACTED;
    if (parsed.password) parsed.password = REDACTED;
    for (const key of Array.from(parsed.searchParams.keys())) {
      if (SENSITIVE_QUERY_RE.test(key)) parsed.searchParams.set(key, REDACTED);
    }
    if (parsed.hash.includes("=")) {
      const fragment = new URLSearchParams(parsed.hash.slice(1));
      for (const key of Array.from(fragment.keys())) {
        if (SENSITIVE_QUERY_RE.test(key)) fragment.set(key, REDACTED);
      }
      parsed.hash = fragment.toString();
    }
    if (isAbsolute) return parsed.toString();
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return raw.replace(
      /([?&#](?:access[-_]?token|refresh[-_]?token|id[-_]?token|session[-_]?token|ctoken|token|api[-_]?key|key|auth|authorization|cookie|secret|client[-_]?secret|password|private[-_]?key|signature|sig|session[-_]?id|chatgpt[-_]?account[-_]?id|prompt[-_]?cache[-_]?key)=)[^&#\s]*/gi,
      `$1${REDACTED}`
    );
  }
}

function diagnosticUrl(value, redact = (value) => value) {
  if (value == null) return value;
  const raw = String(value);
  // Match before URL normalizes hosts; discarded userinfo/query are never retained.
  const retained = raw.split(/[?#]/, 1)[0].replace(/^([a-z][a-z\d+.-]*:\/\/)[^/]*@/i, "$1");
  let decoded = retained;
  try { decoded = decodeURIComponent(retained); } catch { /* Keep malformed escapes literal. */ }
  if (redact(retained) !== retained || redact(decoded) !== decoded) return REDACTED;
  try {
    const absolute = /^[a-z][a-z\d+.-]*:\/\//i.test(raw);
    const parsed = new URL(raw, "http://request-log.invalid");
    parsed.username = "";
    parsed.password = "";
    parsed.search = "";
    parsed.hash = "";
    // Match decoded retained paths too: URL serialization escapes template braces.
    let pathname = parsed.pathname;
    try { pathname = decodeURIComponent(pathname); } catch { /* Keep malformed escapes literal. */ }
    if (redact(pathname) !== pathname) return REDACTED;
    return redact(absolute ? parsed.toString() : parsed.pathname).slice(0, 2048);
  } catch {
    return redact(String(value).split(/[?#]/, 1)[0]).slice(0, 2048);
  }
}

function diagnosticLabel(value, fallback = "unknown") {
  const label = maskSensitiveText(value ?? fallback).replace(/[\r\n\0]/g, " ").trim();
  return label.slice(0, 128) || fallback;
}

function payloadMetadata(value) {
  if (value == null) return { redacted: true, present: false, type: "none", bytes: 0 };
  const type = value instanceof Uint8Array ? "bytes" : runtimeTypeName(value);
  let bytes = 0;
  try {
    bytes = value instanceof Uint8Array
      ? value.byteLength
      : Buffer.byteLength(isString(value) ? value : JSON.stringify(value), "utf8");
  } catch {
    // Circular and otherwise non-serializable values remain content-free.
  }
  return { redacted: true, present: true, type, bytes };
}

function errorMetadata(error) {
  const name = isString(error?.name) && /^[A-Za-z][A-Za-z0-9]{0,63}$/.test(error.name) ? error.name : "Error";
  return { name, message: payloadMetadata(error?.message ?? error) };
}

function updateStreamMetadata(state, chunk) {
  const metadata = payloadMetadata(chunk);
  if (state.chunks === 0 || metadata.type === "bytes") state.type = metadata.type;
  state.bytes += metadata.bytes;
  state.chunks += 1;
  state.timestamp = new Date().toISOString();
}

function writeStreamMetadata(sessionPath, filename, state) {
  if (!state.chunks || !state.dirty) return;
  writeJsonFile(sessionPath, filename, {
    timestamp: state.timestamp,
    body: { redacted: true, present: state.chunks > 0, type: state.type, bytes: state.bytes },
    chunks: state.chunks
  });
  state.dirty = false;
}

// No-op logger when logging is disabled
function createNoOpLogger() {
  return {
    sessionPath: null,
    addRedactionValues() {},
    logClientRawRequest() {},
    logRawRequest() {},
    logOpenAIRequest() {},
    logTargetRequest() {},
    logProviderResponse() {},
    appendProviderChunk() {},
    appendOpenAIChunk() {},
    logConvertedResponse() {},
    appendConvertedChunk() {},
    flushStreams() {},
    logError() {}
  };
}

/**
 * Create a new log session and return logger functions
 * @param {string} sourceFormat - Source format from client (claude, openai, etc.)
 * @param {string} targetFormat - Target format to provider (antigravity, gemini-cli, etc.)
 * @param {string} model - Model name
 * @param {object} [options] - Request-local, memory-only diagnostic redaction
 * @param {string[]} [options.redactValues] - Known raw or expanded values; empty strings are ignored
 * @returns {Promise<object>} Promise that resolves to logger object with methods to log each stage
 */
export async function createRequestLogger(sourceFormat, targetFormat, model, options = {}) {
  // Return no-op logger if logging is disabled
  if (!LOGGING_ENABLED) {
    return createNoOpLogger();
  }

  // Copy strings into a private set. Never serialize it or retain caller arrays.
  const knownValues = new Set();
  const addRedactionValues = (values) => {
    if (!Array.isArray(values)) return;
    for (const value of values) {
      if (isString(value) && value.length > 0) knownValues.add(value);
    }
  };
  addRedactionValues(options?.redactValues);
  const redact = (value) => {
    for (const known of knownValues) {
      if (value.includes(known)) return REDACTED;
    }
    return value;
  };

  // Wait for session to be created before returning logger
  const sessionPath = await createLogSession(sourceFormat, targetFormat, model);
  const providerStream = { bytes: 0, chunks: 0 };
  const openAIStream = { bytes: 0, chunks: 0 };
  const convertedStream = { bytes: 0, chunks: 0 };
  // Stream counters stay in memory until the response ends or is interrupted.
  const flushStreams = () => {
    writeStreamMetadata(sessionPath, "5_res_provider.txt", providerStream);
    writeStreamMetadata(sessionPath, "6_res_openai.txt", openAIStream);
    writeStreamMetadata(sessionPath, "7_res_client.txt", convertedStream);
  };

  return {
    get sessionPath() {return sessionPath;},
    addRedactionValues,

    // 1. Log client raw request (before any conversion)
    logClientRawRequest(endpoint, body, headers = {}) {
      writeJsonFile(sessionPath, "1_req_client.json", {
        timestamp: new Date().toISOString(),
        endpoint: diagnosticUrl(endpoint, redact),
        headers: diagnosticHeaders(headers, redact),
        body: payloadMetadata(body)
      });
    },

    // 2. Log raw request from client (after initial conversion like responsesApi)
    logRawRequest(body, headers = {}) {
      writeJsonFile(sessionPath, "2_req_source.json", {
        timestamp: new Date().toISOString(),
        headers: diagnosticHeaders(headers, redact),
        body: payloadMetadata(body)
      });
    },

    // 3. Log OpenAI intermediate format (source → openai)
    logOpenAIRequest(body) {
      writeJsonFile(sessionPath, "3_req_openai.json", {
        timestamp: new Date().toISOString(),
        body: payloadMetadata(body)
      });
    },

    // 4. Log target format request (openai → target)
    logTargetRequest(url, headers, body) {
      writeJsonFile(sessionPath, "4_req_target.json", {
        timestamp: new Date().toISOString(),
        url: diagnosticUrl(url, redact),
        headers: diagnosticHeaders(headers, redact),
        body: payloadMetadata(body)
      });
    },

    // 5. Log provider response (for non-streaming or error)
    logProviderResponse(status, statusText, headers, body) {
      const filename = "5_res_provider.json";
      writeJsonFile(sessionPath, filename, {
        timestamp: new Date().toISOString(),
        status,
        headers: diagnosticHeaders(headers, redact),
        body: payloadMetadata(body)
      });
    },

    // 5. Append streaming chunk to provider response
    appendProviderChunk(chunk) {
      updateStreamMetadata(providerStream, chunk);
      providerStream.dirty = true;
    },

    // 6. Append OpenAI intermediate chunks (target → openai)
    appendOpenAIChunk(chunk) {
      updateStreamMetadata(openAIStream, chunk);
      openAIStream.dirty = true;
    },

    // 7. Log converted response to client (for non-streaming)
    logConvertedResponse(body) {
      writeJsonFile(sessionPath, "7_res_client.json", {
        timestamp: new Date().toISOString(),
        body: payloadMetadata(body)
      });
    },

    // 7. Append streaming chunk to converted response
    appendConvertedChunk(chunk) {
      updateStreamMetadata(convertedStream, chunk);
      convertedStream.dirty = true;
    },

    flushStreams,

    // 6. Log error
    logError(error) {
      flushStreams();
      writeJsonFile(sessionPath, "6_error.json", {
        timestamp: new Date().toISOString(),
        error: errorMetadata(error)
      });
    }
  };
}

// Legacy functions for backward compatibility
export function logRequest() {}
export function logResponse() {}
export function logError(provider, { error, url, model }) {
  if (!fs || !LOGS_DIR) return;

  try {
    if (!fs.existsSync(LOGS_DIR)) {
      fs.mkdirSync(LOGS_DIR, { recursive: true, mode: 0o700 });
    }

    const date = new Date().toISOString().split("T")[0];
    const logPath = path.join(LOGS_DIR, `${diagnosticLabel(provider).replace(/[^A-Za-z0-9_-]/g, "-")}-${date}.log`);

    const logEntry = {
      timestamp: new Date().toISOString(),
      provider: diagnosticLabel(provider),
      model: diagnosticLabel(model),
      url: diagnosticUrl(url),
      error: errorMetadata(error)
    };
    fs.appendFileSync(logPath, JSON.stringify(logEntry) + "\n", { mode: 0o600 });
  } catch (err) {
    console.log("[LOG] Failed to write error log:", err.message);
  }
}
