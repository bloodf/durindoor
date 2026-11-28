import { getCapabilitiesWithSource } from "open-sse/providers/capabilities.js";
import { NextResponse } from "next/server";
import { getModelAliases, setModelAlias } from "@/lib/localDb";
import { getDisabledModels } from "@/lib/disabledModelsDb";
import { PROVIDER_MODELS } from "@/shared/constants/models";
import { getProviderAlias, resolveProviderId } from "@/shared/constants/providers";
import { getSettings } from "@/lib/localDb";
import { effectiveSyncedModels, isModelAutoSyncEnabled } from "@/lib/modelAutoSync/catalog.js";
import { loadModelMetadataSnapshot, materializeRequestModel } from "@/sse/services/model.js";

// GET /api/models - Cache-only, provider-scoped models with aliases.
export async function GET() {
  try {
    const [modelAliases, disabled, settings, snapshot] = await Promise.all([
      getModelAliases(), getDisabledModels(), getSettings(), loadModelMetadataSnapshot(),
    ]);
    const staticByProvider = new Map();
    for (const [alias, rows] of Object.entries(PROVIDER_MODELS)) {
      const providerId = resolveProviderId(alias);
      if (!staticByProvider.has(providerId)) staticByProvider.set(providerId, rows);
    }
    const providerIds = new Set([...staticByProvider.keys(), ...Object.keys(snapshot.syncedCatalogs), ...snapshot.customModels.map((row) => resolveProviderId(row.providerAlias))]);
    const models = [];
    for (const providerId of providerIds) {
      const provider = getProviderAlias(providerId);
      const staticRows = staticByProvider.get(providerId) || [];
      // Shared metadata enriches only the selected roster; it never grants
      // access. A successful scoped sync replaces static rows only when enabled.
      const synced = isModelAutoSyncEnabled(providerId, settings)
        ? effectiveSyncedModels(snapshot.syncedCatalogs[providerId], staticRows)
        : null;
      const selected = snapshot.customModels.filter((row) => resolveProviderId(row.providerAlias) === providerId);
      const roster = synced || staticRows;
      const rows = [...roster, ...selected.filter((row) => !roster.some((entry) => entry.id === row.id))];
      const blocked = disabled[provider] || disabled[providerId] || [];
      for (const row of rows) {
        if (blocked.includes(row.id)) continue;
        const resolved = materializeRequestModel(providerId, row, provider, snapshot);
        const fullModel = `${provider}/${row.id}`;
        models.push({
          provider,
          model: row.id,
          name: row.name || row.id,
          kind: row.kind || row.type || "llm",
          fullModel,
          alias: modelAliases[fullModel] || row.id,
          // Includes independently known limits/defaults and every resolved
          // capability. Unknown ceilings stay unknown; no runtime token floor.
          caps: resolved.capabilities,
          capsSource: getCapabilitiesWithSource(providerId, row.id, row.kind || row.type, resolved).capsSource,
        });
      }
    }
    return NextResponse.json({ models });
  } catch (error) {
    console.log("Error fetching models:", error);
    return NextResponse.json({ error: "Failed to fetch models" }, { status: 500 });
  }
}

// PUT /api/models - Update model alias
export async function PUT(request) {
  try {
    const body = await request.json();
    const { model, alias } = body;

    if (!model || !alias) {
      return NextResponse.json({ error: "Model and alias required" }, { status: 400 });
    }

    const modelAliases = await getModelAliases();

    // Check if alias already exists for different model
    const existingModel = Object.hasOwn(modelAliases, alias) && modelAliases[alias] !== model;

    if (existingModel) {
      return NextResponse.json({ error: "Alias already in use" }, { status: 400 });
    }

    // Update alias
    await setModelAlias(alias, model);

    return NextResponse.json({ success: true, model, alias });
  } catch (error) {
    if (error instanceof SyntaxError) return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
    console.log("Error updating alias:", error);
    return NextResponse.json({ error: "Failed to update alias" }, { status: 500 });
  }
}
