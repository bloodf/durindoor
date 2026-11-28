// Derived from 9router #5731, commit 96ad0cad403aabcf79e23e3721265f04ea36cb56 (MIT).
import {
  CUSTOM_HEADER_PROVIDER_PREFIXES, CUSTOM_HEADERS_MAX_COUNT, CUSTOM_HEADER_NAME_MAX_LENGTH,
  CUSTOM_HEADER_VALUE_MAX_LENGTH, CUSTOM_HEADER_NAME_RE, CUSTOM_HEADER_INVALID_VALUE_RE,
  CUSTOM_HEADER_API_KEY_PLACEHOLDER, CUSTOM_HEADER_MASK, CUSTOM_HEADER_DENYLIST,
} from "../config/customHeaders.js";

export function supportsCustomHeaders(provider) {
  return typeof provider === "string" && CUSTOM_HEADER_PROVIDER_PREFIXES.some((prefix) => provider.startsWith(prefix) && provider.length > prefix.length);
}
export function isDenylistedHeader(name) {
  return CUSTOM_HEADER_DENYLIST.has(String(name).toLowerCase());
}
export function validateCustomHeader(name, value) {
  if (typeof name !== "string" || !name) return "Header name is required";
  if (name.length > CUSTOM_HEADER_NAME_MAX_LENGTH) return `Header name too long (max ${CUSTOM_HEADER_NAME_MAX_LENGTH})`;
  if (!CUSTOM_HEADER_NAME_RE.test(name)) return "Invalid header name";
  if (isDenylistedHeader(name)) return "Header cannot be set";
  if (typeof value !== "string") return "Invalid header value";
  if (value.length > CUSTOM_HEADER_VALUE_MAX_LENGTH) return `Header value too long (max ${CUSTOM_HEADER_VALUE_MAX_LENGTH})`;
  if (CUSTOM_HEADER_INVALID_VALUE_RE.test(value)) return "Invalid header value (no line breaks, NUL or non-Latin-1 characters)";
  return null;
}
function toEntries(input) {
  if (Array.isArray(input)) return input.map((entry) => entry && typeof entry === "object" ? { name: entry.name, value: entry.value } : { name: entry, value: undefined });
  if (input && typeof input === "object" && (Object.getPrototypeOf(input) === Object.prototype || Object.getPrototypeOf(input) === null)) return Object.entries(input).map(([name, value]) => ({ name, value }));
  return null;
}
export function normalizeCustomHeaders(input) {
  if (input === undefined || input === null || input === "") return { headers: [] };
  const entries = toEntries(input);
  if (!entries) return { error: "customHeaders must be a list of { name, value }" };
  const headers = [];
  const seen = new Set();
  for (const entry of entries) {
    const name = typeof entry.name === "string" ? entry.name.trim() : entry.name;
    if (name === "" || name == null) continue;
    const rawValue = entry.value == null ? "" : entry.value;
    const error = validateCustomHeader(name, rawValue);
    const value = typeof rawValue === "string" ? rawValue.trim() : rawValue;
    if (error) return { error };
    const key = name.toLowerCase();
    if (seen.has(key)) return { error: "Duplicate header name" };
    seen.add(key);
    headers.push({ name, value });
  }
  return headers.length > CUSTOM_HEADERS_MAX_COUNT ? { error: `Too many custom headers (max ${CUSTOM_HEADERS_MAX_COUNT})` } : { headers };
}
export function resolveCustomHeadersForSave(incoming, stored = []) {
  if (incoming === undefined) return { headers: Array.isArray(stored) ? stored.map((entry) => ({ ...entry })) : [] };
  const entries = toEntries(incoming);
  if (!entries) return normalizeCustomHeaders(incoming);
  const byName = new Map((Array.isArray(stored) ? stored : []).filter((entry) => entry && typeof entry.name === "string").map((entry) => [entry.name.trim().toLowerCase(), entry.value]));
  const resolved = [];
  for (const entry of entries) {
    if (entry.value === CUSTOM_HEADER_MASK) {
      const name = typeof entry.name === "string" ? entry.name.trim() : "";
      if (!name || typeof byName.get(name.toLowerCase()) !== "string") return { error: "Re-enter the header value" };
      resolved.push({ name, value: byName.get(name.toLowerCase()) });
    } else resolved.push(entry);
  }
  return normalizeCustomHeaders(resolved);
}
export function maskCustomHeaders(list) {
  return Array.isArray(list) ? list.filter((entry) => entry && typeof entry.name === "string").map((entry) => ({ name: entry.name, value: entry.value ? CUSTOM_HEADER_MASK : "" })) : [];
}
export function toMaskedNode(node) {
  return node && Array.isArray(node.customHeaders) ? { ...node, customHeaders: maskCustomHeaders(node.customHeaders) } : node;
}
export function applyHeaderList(headers, list, credentials) {
  if (!headers || !Array.isArray(list) || !list.length) return headers;
  const result = { ...headers };
  let applied = 0;
  for (const entry of list) {
    if (applied >= CUSTOM_HEADERS_MAX_COUNT) break;
    if (!entry || typeof entry.name !== "string") continue;
    const name = entry.name.trim();
    if (validateCustomHeader(name, entry.value)) continue;
    let value = entry.value;
    if (value.includes(CUSTOM_HEADER_API_KEY_PLACEHOLDER)) {
      if (typeof credentials?.apiKey !== "string" || !credentials.apiKey) throw new Error("Custom header requires a valid selected API key");
      value = value.split(CUSTOM_HEADER_API_KEY_PLACEHOLDER).join(credentials.apiKey);
    }
    if (validateCustomHeader(name, value)) throw new Error("Invalid expanded custom header value");
    value = value.trim();
    applied++;
    for (const key of Object.keys(result)) if (key.toLowerCase() === name.toLowerCase()) delete result[key];
    if (value) result[name] = value;
  }
  return result;
}
export function applyCustomHeaders(headers, list, credentials, provider) {
  return supportsCustomHeaders(provider) ? applyHeaderList(headers, list, credentials) : headers;
}
export function maskCustomHeaderValues(headers, list) {
  if (!headers || !Array.isArray(list) || !list.length) return headers;
  const names = new Set(list.filter((entry) => entry && typeof entry.name === "string" && typeof entry.value === "string" && entry.value !== "").map((entry) => entry.name.trim().toLowerCase()));
  const out = { ...headers };
  const values = list.filter((entry) => entry && typeof entry.value === "string" && entry.value !== "").map((entry) => entry.value);
  for (const key of Object.keys(out)) {
    if (names.has(key.toLowerCase()) && typeof out[key] === "string" && out[key] !== "") values.push(out[key]);
  }
  for (const key of Object.keys(out)) {
    if (typeof out[key] === "string" && out[key] !== "" && (names.has(key.toLowerCase()) || values.some((value) => out[key].includes(value)))) out[key] = CUSTOM_HEADER_MASK;
  }
  return out;
}
