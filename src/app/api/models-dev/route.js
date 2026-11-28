import { NextResponse } from "next/server";
import { canAccessManagementApi } from "@/dashboardGuard";
import { getCatalog, getProviderModels } from "@/lib/modelsDev/service.js";
export const dynamic = "force-dynamic";

export async function GET(request) {
  if (!await canAccessManagementApi(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const params = new URL(request.url).searchParams;
    if ([...params.keys()].some((key) => key !== "provider")) return NextResponse.json({ error: "Invalid query" }, { status: 400 });
    if (params.has("provider")) {
      const { target, ...result } = await getProviderModels(params.get("provider"));
      return NextResponse.json(result);
    }
    const { catalog, fetchedAt, stale } = await getCatalog();
    const providers = Object.entries(catalog).map(([id, entry]) => ({ id, name: entry.name || id, modelCount: Object.keys(entry.models).length }));
    return NextResponse.json({ fetchedAt, stale, providers });
  } catch (error) { return NextResponse.json({ error: error.message }, { status: error.status || 502 }); }
}
