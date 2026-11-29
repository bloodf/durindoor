import { handle } from "../../service";
export async function PATCH(request, { params }) { return handle(request, "rename", (await params).id); }
export async function DELETE(request, { params }) { return handle(request, "delete", (await params).id); }
