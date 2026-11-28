// Derived from 9router #5731, commit 96ad0cad403aabcf79e23e3721265f04ea36cb56 (MIT).
export const CUSTOM_HEADER_PROVIDER_PREFIXES = ["openai-compatible-", "anthropic-compatible-"];
export const CUSTOM_HEADERS_MAX_COUNT = 20;
export const CUSTOM_HEADER_NAME_MAX_LENGTH = 256;
export const CUSTOM_HEADER_VALUE_MAX_LENGTH = 4096;
export const CUSTOM_HEADER_NAME_RE = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;
export const CUSTOM_HEADER_INVALID_VALUE_RE = /[\r\n\0]|[^\u0000-\u00ff]/;
export const CUSTOM_HEADER_API_KEY_PLACEHOLDER = "{{API_KEY}}";
export const CUSTOM_HEADER_MASK = "\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022";
export const CUSTOM_HEADER_DENYLIST = new Set([
  "host", "content-length", "content-type", "transfer-encoding", "connection", "upgrade",
  "te", "trailer", "keep-alive", "proxy-authorization", "proxy-connection", "expect", "http2-settings",
]);
