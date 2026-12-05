import { isNumber } from "./typeChecks.js";

// Boundary: this decoder lives in open-sse (core) because provider handlers and
// pricing consume it on the request path. It must not import from src/ (app layer).
// src/lib/usage/receipt.js re-exports it for app callers; the function identity is shared.

/** Decode a numeric provider USD receipt; null means invalid or absent. */
export function decodeUsdReceipt(value, field) {
  if (!isNumber(value) || !Number.isFinite(value) || value < 0) return null;
  return field === "cost_in_usd_ticks" ? value / 1e10 : value;
}
