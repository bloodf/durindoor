import { handle } from "../service";
export const dynamic = "force-dynamic";
export async function GET(request) { return handle(request, "list"); }
