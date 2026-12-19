import { notFound } from "next/navigation";
import { CLI_TOOLS } from "@/shared/constants/cliTools";
import { getAppPort } from "@/shared/constants/config";
import ToolDetailClient from "./ToolDetailClient";

export default async function ToolDetailPage({ params }) {
  const { toolId } = await params;
  if (!Object.hasOwn(CLI_TOOLS, toolId)) notFound();
  return <ToolDetailClient key={toolId} toolId={toolId} localPort={getAppPort()} />;
}
