import { isString } from "@/shared/utils/typeChecks.js";

/**
 * Normalise the connection-proxy fields of a provider create or update body.
 *
 * `hasAnyProxyField` tells the update route whether the caller sent any proxy
 * field at all; an omitted field leaves the stored proxy settings untouched.
 * The create route ignores the flag and always stores the three values, which
 * are returned with defaults (`false`, `""`, `""`) when no proxy field is sent.
 *
 * @param {object} [body]
 * @returns {{ hasAnyProxyField: boolean, error?: string, connectionProxyEnabled?: boolean, connectionProxyUrl?: string, connectionNoProxy?: string }}
 */
export function normalizeConnectionProxyInput(body = {}) {
  const hasAnyProxyField =
    Object.prototype.hasOwnProperty.call(body, "connectionProxyEnabled") ||
    Object.prototype.hasOwnProperty.call(body, "connectionProxyUrl") ||
    Object.prototype.hasOwnProperty.call(body, "connectionNoProxy");

  const enabled = body?.connectionProxyEnabled === true;
  const url = isString(body?.connectionProxyUrl) ? body.connectionProxyUrl.trim() : "";
  const noProxy = isString(body?.connectionNoProxy) ? body.connectionNoProxy.trim() : "";

  if (enabled && !url) {
    return {
      hasAnyProxyField,
      error: "Connection proxy URL is required when connection proxy is enabled"
    };
  }

  return {
    hasAnyProxyField,
    connectionProxyEnabled: enabled,
    connectionProxyUrl: url,
    connectionNoProxy: noProxy
  };
}
