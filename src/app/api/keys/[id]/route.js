import { NextResponse } from "next/server";
import { canManageAccessConfig, isOperatorRequest } from "@/dashboardGuard";
import { isApiKeyExpiryValidationError } from "@/shared/utils/apiKeyExpiry";
import { toApiKeyManagementView } from "@/shared/utils/apiKeyManagement";
import { isApiKeyPolicyInputError, resolveApiKeyPolicyInput } from "@/shared/utils/apiKeyPolicyManagement";
import { applyTokenSaverApiAlias, tokenSaverFromRecord } from "@/lib/tokenSaver/keyPolicy.js";
import {
  deleteApiKey,
  getApiKeyById,
  getApiKeyUsageTotals,
  getProviderConnections,
  getApiKeyProviderConnectionIds,
  updateApiKey,
  getGroupIdsForApiKey
} from "@/lib/localDb";
import { isBoolean, isObject, isString } from "../../../../shared/utils/typeChecks.js";

function validateProviderConnectionScope(body, availableIds) {
  if (!("providerConnectionIds" in body)) return undefined;
  const value = body.providerConnectionIds;
  if (!Array.isArray(value) || value.some((id) => !isString(id) || !id.trim())) {
    throw new TypeError("providerConnectionIds must be an array of provider connection id strings");
  }
  const ids = value.map((id) => id.trim());
  if (new Set(ids).size !== ids.length) throw new TypeError("providerConnectionIds must not contain duplicates");
  const known = new Set(availableIds);
  if (ids.some((id) => !known.has(id))) throw new TypeError("Provider connection not found");
  return ids;
}

export async function GET(request, { params }) {
  try {
    const { id } = await params;
    const key = await getApiKeyById(id);
    if (!key) return NextResponse.json({ error: "Key not found" }, { status: 404 });
    const [usage, providerConnectionIds] = await Promise.all([
      getApiKeyUsageTotals(id),
      getApiKeyProviderConnectionIds(id)
    ]);
    return NextResponse.json({ key: { ...toApiKeyManagementView(key), tokenSaver: tokenSaverFromRecord(key), providerConnectionIds, usage } });
  } catch (error) {
    console.log("Error fetching key:", error);
    return NextResponse.json({ error: "Failed to fetch key" }, { status: 500 });
  }
}

export async function PUT(request, { params }) {
  if (!(await canManageAccessConfig(request))) {
    return NextResponse.json({ error: "Updating an API key requires an operator session" }, { status: 403 });
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  if (!body || !isObject(body) || Array.isArray(body)) {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  try {
    const { id } = await params;
    const existing = await getApiKeyById(id);
    if (!existing) return NextResponse.json({ error: "Key not found" }, { status: 404 });

    const updateData = {};
    if ("name" in body) {
      const trimmedName = isString(body.name) ? body.name.trim() : "";
      if (!trimmedName) return NextResponse.json({ error: "Name is required" }, { status: 400 });
      updateData.name = trimmedName;
    }
    if ("isActive" in body) {
      if (!isBoolean(body.isActive)) return NextResponse.json({ error: "isActive must be a boolean" }, { status: 400 });
      updateData.isActive = body.isActive;
    }
    if ("isAdmin" in body) {
      if (!isBoolean(body.isAdmin)) return NextResponse.json({ error: "isAdmin must be a boolean" }, { status: 400 });
      if (body.isAdmin !== (existing.isAdmin === true) && !(await isOperatorRequest(request))) {
        return NextResponse.json({ error: "Changing the admin scope requires an operator session" }, { status: 403 });
      }
      updateData.isAdmin = body.isAdmin;
    }
    if ("allowedCombos" in body) {
      // Reject malformed scopes rather than clearing an existing restriction.
      if (!Array.isArray(body.allowedCombos) || body.allowedCombos.some((value) => !isString(value))) {
        return NextResponse.json({ error: "allowedCombos must be an array of strings" }, { status: 400 });
      }
      updateData.allowedCombos = body.allowedCombos;
    }
    if ("dailyLimitTokens" in body) updateData.dailyLimitTokens = body.dailyLimitTokens;
    if ("expiresAt" in body) updateData.expiresAt = body.expiresAt;
    if ("providerConnectionIds" in body) {
      const availableIds = (await getProviderConnections()).map((connection) => connection.id);
      updateData.providerConnectionIds = validateProviderConnectionScope(body, availableIds);
    }
    // Groups travel with the key update so both commit or roll back together
    // (replaceApiKeyGroupsInTx runs inside updateApiKey's transaction).
    // Validation lives there too, so an unknown id aborts the whole write.
    if ("groupIds" in body) updateData.groupIds = body.groupIds;
    const policyInput = applyTokenSaverApiAlias(body, await resolveApiKeyPolicyInput(body));
    if (policyInput.present) {
      if (Object.hasOwn(policyInput, "value")) updateData.policy = policyInput.value;
      else updateData.policyPatch = policyInput.patch;
    }

    const updated = await updateApiKey(id, updateData);
    if (!updated) return NextResponse.json({ error: "Key not found" }, { status: 404 });
    const [usage, providerConnectionIds, groupIds] = await Promise.all([
      getApiKeyUsageTotals(id),
      getApiKeyProviderConnectionIds(id),
      getGroupIdsForApiKey(id)
    ]);
    return NextResponse.json({ key: { ...toApiKeyManagementView(updated), tokenSaver: tokenSaverFromRecord(updated), providerConnectionIds, groupIds, usage } });
  } catch (error) {
    console.log("Error updating key:", error);
    const status = /dailyLimitTokens/.test(error.message) || isApiKeyExpiryValidationError(error) || isApiKeyPolicyInputError(error) || error instanceof TypeError ? 400 : 500;
    return NextResponse.json({ error: status === 400 ? error.message : "Failed to update key" }, { status });
  }
}

export async function DELETE(request, { params }) {
  if (!(await canManageAccessConfig(request))) {
    return NextResponse.json({ error: "Deleting an API key requires an operator session" }, { status: 403 });
  }

  try {
    const { id } = await params;
    const deleted = await deleteApiKey(id);
    if (!deleted) return NextResponse.json({ error: "Key not found" }, { status: 404 });
    return NextResponse.json({ message: "Key deleted successfully" });
  } catch (error) {
    console.log("Error deleting key:", error);
    return NextResponse.json({ error: "Failed to delete key" }, { status: 500 });
  }
}
