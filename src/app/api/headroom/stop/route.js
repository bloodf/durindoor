import { NextResponse } from "next/server";
import { getSettings } from "@/lib/localDb";
import { DEFAULT_HEADROOM_URL, isLoopbackHeadroomUrl, parsePortFromUrl } from "@/lib/headroom/detect";
import { stopHeadroomProxy } from "@/lib/headroom/process";
import { SetupError, createDiagnostic, isUserFixable, toDiagnosticResponse } from "@/shared/utils/setupDiagnostics";

export const dynamic = "force-dynamic";

function respondWithError(error) {
  if (error instanceof SetupError) {
    const status = isUserFixable(error.code) ? 400 : 500;
    return NextResponse.json(toDiagnosticResponse(error.diagnostic), { status });
  }
  const code = error?.code;
  if (code === "STOP_FAILED") {
    const diagnostic = createDiagnostic({
      code: "STOP_FAILED",
      summary: "Failed to stop the Headroom proxy",
      detail: error.message,
      fixes: [{ label: "Verify the managed Headroom process and retry" }],
    });
    return NextResponse.json(toDiagnosticResponse(diagnostic), { status: 500 });
  }
  const diagnostic = createDiagnostic({
    code: "INTERNAL_ERROR",
    summary: "Unexpected Headroom stop error",
    detail: error?.message || String(error),
    fixes: [{ label: "Retry the request" }],
  });
  return NextResponse.json(toDiagnosticResponse(diagnostic), { status: 500 });
}

export async function POST() {
  try {
    const settings = await getSettings();
    const url = settings.headroomUrl || DEFAULT_HEADROOM_URL;
    if (!isLoopbackHeadroomUrl(url)) {
      const diagnostic = createDiagnostic({
        code: "EXTERNAL_PROXY",
        summary: "Headroom proxy URL points outside loopback",
        detail: `The configured Headroom URL ${url} is not loopback. External proxies must be stopped outside DurinDoor.`,
        fixes: [
          { label: "Point headroomUrl at a loopback address in settings", command: "headroomUrl=http://localhost:8787" },
        ],
      });
      return NextResponse.json(toDiagnosticResponse(diagnostic), { status: isUserFixable(diagnostic.code) ? 400 : 500 });
    }
    const result = await stopHeadroomProxy({ port: parsePortFromUrl(url) });
    const status = result.stopped ? 200 : 409;
    return NextResponse.json({ ...result }, { status });
  } catch (error) {
    return respondWithError(error);
  }
}
