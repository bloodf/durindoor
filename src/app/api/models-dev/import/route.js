import { NextResponse } from "next/server";
import { canAccessManagementApi, canManageAccessConfig } from "@/dashboardGuard";
import { importModels, readImportBody } from "@/lib/modelsDev/service.js";
export const dynamic = "force-dynamic";

export async function POST(request) {
  if (!await canAccessManagementApi(request) || !await canManageAccessConfig(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    if (new URL(request.url).search) return NextResponse.json({ error: "Invalid query" }, { status: 400 });
    return NextResponse.json(await importModels(await readImportBody(request)));
  } catch (error) {
    return NextResponse.json({ error: error instanceof SyntaxError ? "Invalid JSON" : error.message }, { status: error instanceof SyntaxError ? 400 : error.status || 500 });
  }
}
