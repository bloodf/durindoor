import { NextResponse } from "next/server";
import { canAccessManagementApi } from "@/dashboardGuard";
import { getProviderNodes, getSettings } from "@/lib/localDb";
import { makeKv } from "@/lib/db/helpers/kvStore.js";
import { setProviderModelVisibility } from "@/lib/db/repos/modelVisibilityRepo.js";
import { canonicalVisibilityProvider, isProviderCombosOnly } from "@/shared/utils/providerCombosOnly.js";
import { normalizeVisibilityMode, resolveExplicitVisibility } from "@/shared/utils/modelVisibility.js";
import { isBoolean, isString, isObject } from "@/shared/utils/typeChecks.js";

export const dynamic = "force-dynamic";

async function authorize(request) {
  if (await canAccessManagementApi(request)) return null;
  return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
}

/** Explicit buckets never materialize inherited provider defaults as model records. */
export async function GET(request) {
  const denied = await authorize(request);
  if (denied) return denied;
  try {
    const { searchParams } = new URL(request.url);
    const provider = searchParams.get("provider")?.trim();
    if (provider === "") return NextResponse.json({ error: "provider required" }, { status: 400 });
    const [all, nodes, settings] = await Promise.all([
      makeKv("modelVisibility").getAll(), getProviderNodes(), getSettings(),
    ]);
    const records = provider ? { [canonicalVisibilityProvider(provider, nodes)]: all[canonicalVisibilityProvider(provider, nodes)] || {} } : all;
    const hiddenModelsByProvider = {};
    const combosOnlyModelsByProvider = {};
    const explicitVisibleModelsByProvider = {};
    const buckets = { hidden: hiddenModelsByProvider, combos_only: combosOnlyModelsByProvider, visible: explicitVisibleModelsByProvider };
    for (const [key, models] of Object.entries(records)) {
      for (const [id, flags] of Object.entries(models)) {
        const mode = resolveExplicitVisibility(flags, searchParams.get("modality") || "chat");
        if (!mode) continue;
        (buckets[mode][key] ||= []).push(id);
      }
    }
    return NextResponse.json({ records, hiddenModelsByProvider, combosOnlyModelsByProvider, explicitVisibleModelsByProvider,
      providerCombosOnly: provider ? isProviderCombosOnly(provider, settings, nodes) : false });
  } catch (error) {
    console.log("Error fetching provider models:", error);
    return NextResponse.json({ error: "Failed to fetch provider models" }, { status: 500 });
  }
}

/** Scoped writes touch only that modality; the foundation store atomically merges the batch. */
export async function PATCH(request) {
  const denied = await authorize(request);
  if (denied) return denied;
  try {
    const body = await request.json();
    if (!body || !isObject(body) || Array.isArray(body)) return NextResponse.json({ error: "Invalid body" }, { status: 400 });
    const { searchParams } = new URL(request.url);
    const provider = searchParams.get("provider")?.trim();
    const single = searchParams.get("modelId") || searchParams.get("model");
    const modelIds = [...(Array.isArray(body?.modelIds) ? body.modelIds : []), ...(single ? [single] : [])];
    if (!provider || !modelIds.length || modelIds.some((id) => !isString(id) || !id.trim())) {
      return NextResponse.json({ error: "provider and modelIds required" }, { status: 400 });
    }
    const supplied = Object.hasOwn(body, "visibilityMode");
    const mode = supplied ? normalizeVisibilityMode(body.visibilityMode) : isBoolean(body.isHidden) ? (body.isHidden ? "hidden" : "visible") : null;
    if (!mode) return NextResponse.json({ error: "visibilityMode must be one of visible, combos_only, hidden" }, { status: 400 });
    if (body.modality !== undefined && (!isString(body.modality) || !body.modality.trim())) {
      return NextResponse.json({ error: "Invalid modality" }, { status: 400 });
    }
    const records = await setProviderModelVisibility(provider, [...new Set(modelIds.map((id) => id.trim()))],
      { visibilityMode: mode }, { modality: body.modality });
    return NextResponse.json({ success: true, appliedVisibilityMode: mode, records });
  } catch (error) {
    if (error instanceof SyntaxError) return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
    console.log("Error setting provider models:", error);
    return NextResponse.json({ error: "Failed to set provider models" }, { status: 500 });
  }
}
