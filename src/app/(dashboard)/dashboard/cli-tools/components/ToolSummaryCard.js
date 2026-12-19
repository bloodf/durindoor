"use client";

import Link from "next/link";
import Image from "next/image";
import { Badge } from "@/shared/ui/components/Badge.jsx";
import MotionIcon from "@/shared/ui/v5/motion/MotionIcon.jsx";

function getStatusBadge(tool, status) {
  if (tool.configType === "guide") return { tone: "info", label: "Guide" };
  if (tool.unsupported) return { tone: "danger", label: "Unsupported" };
  if (status?.installed === false) return { tone: "neutral", label: "Not installed" };
  if (status?.installed === true) {
    if (status.has9Router === true) return { tone: "success", label: "Connected" };
    if (status.has9Router === false) return { tone: "warning", label: "Not configured" };
  }
  return { tone: "neutral", label: "Unknown" };
}

export default function ToolSummaryCard({ toolId, tool, status }) {
  const { tone, label } = getStatusBadge(tool, status);
  return (
    <Link
      href={`/dashboard/cli-tools/${toolId}`}
      className="group flex min-w-0 items-center gap-2.5 rounded-dd border border-dd-border-subtle bg-dd-surface px-3 py-2.5 transition-colors hover:bg-dd-surface-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-dd-accent"
    >
      <span className="flex size-7 shrink-0 items-center justify-center rounded-dd text-dd-muted">
        {tool.image ? (
          <Image src={tool.image} alt="" width={28} height={28} className="size-7 rounded-dd object-contain" sizes="28px" onError={(event) => { event.currentTarget.style.display = "none"; }} />
        ) : <MotionIcon name={tool.icon || "terminal"} size={20} />}
      </span>
      <h3 className="min-w-0 flex-1 text-[13px] font-medium text-dd-text [overflow-wrap:anywhere]">{tool.name}</h3>
      <Badge tone={tone} size="sm">{label}</Badge>
      <MotionIcon name="chevron_right" size={16} className="shrink-0 text-dd-subtle group-hover:text-dd-accent" />
    </Link>
  );
}
