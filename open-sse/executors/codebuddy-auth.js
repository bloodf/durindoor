import { isObject, isString } from "../../src/shared/utils/typeChecks.js";
import { createHash } from "node:crypto";
import { extractClientSessionId } from "../utils/sessionManager.js";

/** WorkBuddy key credentials are normalized per request, never in stored data. */
export function codeBuddyKey(credentials = {}) {
  if (credentials.accessToken) return "";
  if (!isString(credentials.apiKey)) return "";
  const key = credentials.apiKey.trim();
  return key && !/[\x00-\x20\x7f]/.test(key) ? key : "";
}

export function codeBuddyKeyHeaders(provider, key) {
  return {
    Authorization: `Bearer ${key}`,
    "X-API-Key": key,
    "X-User-Id": `anonymous_${key.slice(-8)}`,
    "X-Product": "SaaS",
    "X-IDE-Type": "WorkBuddy",
    "X-IDE-Name": "WorkBuddy",
    "X-IDE-Version": "5.9.3",
    "X-Agent-Intent": "craft",
    "X-Agent-Purpose": "conversation",
    "X-Agent-Type": "main",
    "X-Agent-Runtime": "local-agent",
    "X-Requested-With": "XMLHttpRequest",
    "User-Agent": provider === "codebuddy-intl"
      ? "WorkBuddy/5.9.3 workbuddy-ai/5.9.3 CLI/2.165.0"
      : "WorkBuddy/5.9.3 WorkBuddy/5.9.3 CLI/2.165.0",
  };
}

/** Keep the fork's account/session isolation, including callers without a connection id. */
export function applyCodeBuddyHeaders(headers, provider, credentials, requestContext, body) {
  const keyMode = !credentials?.accessToken;
  const key = codeBuddyKey(credentials);
  if (keyMode && !key) throw new Error("Invalid CodeBuddy API key");
  if (keyMode) {
    for (const name of Object.keys(headers)) {
      if (["x-api-key", "x-domain", "x-user-id", "x-enterprise-id", "x-tenant-id"].includes(name.toLowerCase())) delete headers[name];
    }
    Object.assign(headers, codeBuddyKeyHeaders(provider, key));
  } else {
    // OAuth and mixed credentials always select the access token.
    for (const name of Object.keys(headers)) {
      if (name.toLowerCase() === "x-api-key") delete headers[name];
    }
    headers.Authorization = `Bearer ${credentials.accessToken}`;
    headers["X-Domain"] = provider === "codebuddy-intl" ? "www.codebuddy.ai" : "copilot.tencent.com";
    try {
      const payload = JSON.parse(Buffer.from(credentials.accessToken.split(".")[1], "base64url").toString("utf8"));
      const safe = (value) => isString(value) && value.trim() && !/[\x00-\x1f\x7f]/.test(value);
      if (safe(payload?.sub)) headers["X-User-Id"] = payload.sub.trim();
      if (safe(payload?.enterprise_id)) {
        headers["X-Enterprise-Id"] = payload.enterprise_id.trim();
        headers["X-Tenant-Id"] = payload.enterprise_id.trim();
      }
    } catch {
      // Opaque OAuth tokens retain the existing identity headers.
    }
  }
  headers["X-Root-Request-ID"] = headers["X-Request-ID"];
  const session = extractClientSessionId(requestContext?.clientHeaders, body);
  if (session) {
    const identity = credentials.connectionId || createHash("sha256").update(credentials.accessToken || key).digest("hex");
    const hex = createHash("sha256").update(`codebuddy:${identity}:${session}`).digest("hex");
    headers["X-Conversation-ID"] = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
  }
  return headers;
}

/** Read-only config probe. All errors are fixed strings; upstream text stays private. */
export async function probeCodeBuddyKey(provider, apiKey, transport) {
  const key = codeBuddyKey({ apiKey });
  if (!key) return { valid: false, error: "Invalid CodeBuddy API key" };
  try {
    const host = provider === "codebuddy-intl" ? "www.codebuddy.ai" : "copilot.tencent.com";
    const response = await transport(`https://${host}/v3/config`, {
      method: "GET",
      headers: { ...codeBuddyKeyHeaders(provider, key), Accept: "application/json" },
      signal: AbortSignal.timeout(10000),
    });
    if ([401, 403].includes(response.status)) return { valid: false, error: "CodeBuddy API key invalid or expired." };
    if (!response.ok) return { valid: false, error: "CodeBuddy config request failed." };
    const json = await response.json();
    if (!json || !isObject(json) || Array.isArray(json) || json.code !== 0) {
      return { valid: false, error: "CodeBuddy config response rejected." };
    }
    return { valid: true, error: null };
  } catch {
    return { valid: false, error: "CodeBuddy config request failed." };
  }
}
