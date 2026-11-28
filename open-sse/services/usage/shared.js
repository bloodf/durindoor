/**
 * Shared usage helpers (cross-provider)
 */

import { PROVIDERS } from "../../providers/index.js";
import { proxyAwareFetch } from "../../utils/proxyFetch.js";

// usage endpoints: single source from registry transport.usage
import { isNumber, isObject, isString } from "../../../src/shared/utils/typeChecks.js";
export const U = (id) => PROVIDERS[id]?.usage || {};

/**
 * Parse reset date/time to ISO string
 * Handles multiple formats: Unix timestamp (ms), ISO date string, etc.
 */
export function parseResetTime(resetValue) {
  if (!resetValue) return null;

  try {
    // If it's already a Date object
    if (resetValue instanceof Date) {
      return resetValue.toISOString();
    }

    // Unix timestamps from provider APIs may be seconds or milliseconds.
    if (isNumber(resetValue)) {
      return new Date(resetValue < 1e12 ? resetValue * 1000 : resetValue).toISOString();
    }

    // If it's a numeric string, treat it like a Unix timestamp too.
    if (isString(resetValue)) {
      if (/^\d+$/.test(resetValue)) {
        const timestamp = Number(resetValue);
        return new Date(timestamp < 1e12 ? timestamp * 1000 : timestamp).toISOString();
      }
      return new Date(resetValue).toISOString();
    }

    return null;
  } catch (error) {
    console.warn(`Failed to parse reset time: ${resetValue}`, error);
    return null;
  }
}

export function toFiniteNumber(value, fallback = 0) {
  if (isNumber(value) && Number.isFinite(value)) return value;
  if (isString(value) && value.trim()) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

export function normalizeCloudCodeProjectId(project) {
  if (isString(project)) return project.trim() || null;
  if (project && isObject(project) && isString(project.id)) {
    return project.id.trim() || null;
  }
  return null;
}

/**
 * Fetch response headers under a deadline.
 *
 * The deadline covers the HEADERS phase only: the timer is cleared as soon as
 * the response arrives, so a body read performed afterwards is unbounded. A
 * provider that answers with prompt headers and then stalls its body would
 * leave the caller pending forever.
 *
 * Callers that read a body MUST use `fetchReadWithTimeout` (or
 * `fetchTextWithTimeout`) so headers and body share one absolute deadline.
 */
export async function fetchWithTimeout(url, opts, ms = 10000, proxyOptions = null) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), ms);
  try {
    return await proxyAwareFetch(url, { ...opts, signal: controller.signal }, proxyOptions);
  } finally {
    clearTimeout(timeoutId);
  }
}

function waitWithAbort(promise, signal, onAbort) {
  if (signal.aborted) return Promise.reject(signal.reason || new DOMException("Request aborted", "AbortError"));
  return new Promise((resolve, reject) => {
    const aborted = () => {
      try {onAbort?.();} catch {/* best effort */}
      reject(signal.reason || new DOMException("Request aborted", "AbortError"));
    };
    signal.addEventListener("abort", aborted, { once: true });
    promise.then(
      (value) => {signal.removeEventListener("abort", aborted);resolve(value);},
      (error) => {signal.removeEventListener("abort", aborted);reject(error);}
    );
  });
}

/**
 * Fetch headers, then run `read` on the response, under one absolute deadline.
 *
 * `read` runs for every status, so a caller that parses JSON only for some
 * statuses has to gate the parse itself. When the deadline fires, the request
 * is aborted and the response body is released, so a stalled body cannot pin
 * the caller (or an in-flight registry entry) forever.
 */
export async function fetchReadWithTimeout(url, opts, read, ms = 10000, proxyOptions = null) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), ms);
  try {
    const response = await proxyAwareFetch(url, { ...opts, signal: controller.signal }, proxyOptions);
    const body = await waitWithAbort(Promise.resolve().then(() => read(response)), controller.signal, () => {
      Promise.resolve(response.body?.cancel?.()).catch(() => {});
    });
    return { response, body };
  } finally {
    clearTimeout(timeoutId);
  }
}

/** Fetch headers and body text under one absolute deadline. */
export async function fetchTextWithTimeout(url, opts, ms = 10000, proxyOptions = null) {
  const { response, body } = await fetchReadWithTimeout(url, opts, (r) => r.text(), ms, proxyOptions);
  return { response, text: body };
}