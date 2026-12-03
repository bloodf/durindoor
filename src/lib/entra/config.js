/*
MIT License

Copyright (c) 2026 diegosouzapw

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/
/**
 * Entra inference configuration (#1113). Commercial, single-tenant v2 only.
 * No discovery overrides, Graph fallback, or database access. Invalid input is
 * never silently disabled. Mapping targets are opaque local IDs, not secrets.
 * Design reference: MIT OmniRoute PR14665, d221a73cb335e4c68899b842837ab41cc737ec85.
 * SPDX-License-Identifier: MIT
 */
export const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const object = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const text = (v) => typeof v === "string" && v.length > 0 && v.length <= 2048 && v.trim() === v;

/** Parse raw settings to disabled/invalid/enabled; never consult template rows. */
export function parseEntraConfig(raw) {
  if (raw === undefined || raw === null) return { state: "disabled" };
  const errors = [];
  if (!object(raw)) return { state: "invalid", errors: ["configuration"] };
  const allowed = ["enabled", "tenantId", "audience", "requiredScope", "allowedClientIds", "groupMappings"];
  if (Object.keys(raw).some((k) => !allowed.includes(k))) errors.push("configuration");
  if (raw.enabled !== undefined && typeof raw.enabled !== "boolean") errors.push("enabled");
  const enabled = raw.enabled === true;
  if ((enabled || raw.tenantId !== undefined) && (typeof raw.tenantId !== "string" || !GUID.test(raw.tenantId))) errors.push("tenantId");
  if ((enabled || raw.audience !== undefined) && (!text(raw.audience) || /\s/.test(raw.audience))) errors.push("audience");
  if ((enabled || raw.requiredScope !== undefined) && (!text(raw.requiredScope) || /\s/.test(raw.requiredScope))) errors.push("requiredScope");
  if (raw.allowedClientIds !== undefined && (!Array.isArray(raw.allowedClientIds) || raw.allowedClientIds.length > 256 || !raw.allowedClientIds.every((id) => typeof id === "string" && GUID.test(id)))) errors.push("allowedClientIds");
  if ((enabled || raw.groupMappings !== undefined) && (!Array.isArray(raw.groupMappings) || !raw.groupMappings.length || raw.groupMappings.length > 256 || !raw.groupMappings.every((m) => object(m) && Object.keys(m).length === 2 && typeof m.groupId === "string" && GUID.test(m.groupId) && text(m.apiKeyId)))) errors.push("groupMappings");
  if (errors.length) return { state: "invalid", errors };
  if (!enabled) return { state: "disabled" };
  return { state: "enabled", config: {
    tenantId: raw.tenantId.toLowerCase(), audience: raw.audience, requiredScope: raw.requiredScope,
    ...(raw.allowedClientIds === undefined ? {} : { allowedClientIds: [...new Set(raw.allowedClientIds.map((id) => id.toLowerCase()))] }),
    groupMappings: raw.groupMappings.map((m) => ({ groupId: m.groupId.toLowerCase(), apiKeyId: m.apiKeyId })),
  } };
}
