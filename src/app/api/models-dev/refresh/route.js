import { NextResponse } from "next/server";
import { canAccessManagementApi, canManageAccessConfig } from "@/dashboardGuard";
import { getCatalog } from "@/lib/modelsDev/service.js";
export const dynamic = "force-dynamic";

export async function POST(request) {
  if (!await canAccessManagementApi(request) || !await canManageAccessConfig(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    if (new URL(request.url).search || request.body !== null) return NextResponse.json({ error: "Refresh takes no input" }, { status: 400 });
    const { catalog, fetchedAt } = await getCatalog({ forceRefresh: true });
    return NextResponse.json({ success: true, fetchedAt, providerCount: Object.keys(catalog).length });
  } catch { return NextResponse.json({ error: "Failed to refresh models.dev catalog" }, { status: 502 }); }
}
