import { NextResponse } from "next/server";
import { getSettings } from "@/lib/localDb";
import { getHeadroomLogTail, restartHeadroomProxy } from "@/lib/headroom/process";
import { DEFAULT_HEADROOM_URL, isLoopbackHeadroomUrl, parsePortFromUrl } from "@/lib/headroom/detect";
import { SetupError, createDiagnostic, isUserFixable, toDiagnosticResponse } from "@/shared/utils/setupDiagnostics";

export const dynamic = "force-dynamic";

function respondWithError(error) {
  if (error instanceof SetupError) {
    const status = isUserFixable(error.code) ? 400 : 500;
    return NextResponse.json(toDiagnosticResponse(error.diagnostic), { status });
  }
  const diagnostic = createDiagnostic({
    code: "INTERNAL_ERROR",
    summary: "Unexpected Headroom restart error",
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
        detail: `The configured Headroom URL ${url} is not loopback. External proxies must be restarted outside DurinDoor.`,
        fixes: [
          { label: "Point headroomUrl at a loopback address in settings", command: "headroomUrl=http://localhost:8787" },
        ],
      });
      return NextResponse.json(toDiagnosticResponse(diagnostic), { status: isUserFixable(diagnostic.code) ? 400 : 500 });
    }
    const port = parsePortFromUrl(url);
    const result = await restartHeadroomProxy({ url, port });
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    if (error instanceof SetupError && (error.code === "PORT_MISMATCH" || error.code === "FOREIGN_LISTENER")) {
      return NextResponse.json(toDiagnosticResponse(error.diagnostic), { status: 409 });
    }
    if (error instanceof Error && error.code === "EARLY_EXIT" && !(error instanceof SetupError)) {
      const diagnostic = createDiagnostic({
        code: "EARLY_EXIT",
        summary: "Headroom proxy exited during startup",
        detail: error.message,
        fixes: [{ label: "Inspect the Headroom proxy log" }],
        logTail: getHeadroomLogTail(40),
      });
      return NextResponse.json(toDiagnosticResponse(diagnostic), { status: isUserFixable(diagnostic.code) ? 400 : 500 });
    }
    return respondWithError(error);
  }
}
