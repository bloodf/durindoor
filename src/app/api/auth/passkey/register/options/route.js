import { handle } from "../../service";
export const dynamic = "force-dynamic";
export async function POST(request) { return handle(request, "registerOptions"); }
