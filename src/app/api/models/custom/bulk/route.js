import { NextResponse } from "next/server";
import { canAccessManagementApi, canManageAccessConfig } from "@/dashboardGuard";
import { addCustomModelsBulk } from "@/lib/db/repos/aliasRepo.js";
import { resolveTarget, validId, readImportBody } from "@/lib/modelsDev/service.js";
import { isRecord } from "@/shared/utils/typeChecks.js";
export const dynamic = "force-dynamic";

export async function POST(request) {
  if (!await canAccessManagementApi(request) || !await canManageAccessConfig(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const body = await readImportBody(request);
    if (!isRecord(body) || Object.keys(body).some((key) => !["providerAlias", "type", "ids"].includes(key)) ||
        !Array.isArray(body.ids) || !body.ids.length || body.ids.length > 500 || body.ids.some((id) => !validId(id))) {
      return NextResponse.json({ error: "providerAlias and 1 to 500 valid ids required" }, { status: 400 });
    }
    const type = body.type ?? "llm";
    if (!["llm", "embedding", "image", "imageToText", "tts", "stt", "webSearch", "webFetch", "video"].includes(type)) return NextResponse.json({ error: "Invalid type" }, { status: 400 });
    const target = await resolveTarget(body.providerAlias);
    return NextResponse.json({ success: true, ...await addCustomModelsBulk({ providerAlias: target.alias, type, ids: [...new Set(body.ids)] }) });
  } catch (error) { return NextResponse.json({ error: error instanceof SyntaxError ? "Invalid JSON" : error.message }, { status: error instanceof SyntaxError ? 400 : error.status || 500 }); }
}
