"use client";

import Button from "@/shared/ui/components/Button.jsx";
import MotionIcon from "@/shared/ui/v5/motion/MotionIcon.jsx";

export default function McpGatewayErrorView({ reset }) {
  return (
    <main
      role="alert"
      className="mx-auto flex w-full min-w-0 max-w-3xl flex-col items-center justify-center gap-4 py-16 text-[13px] text-dd-text"
    >
      <span className="flex size-12 items-center justify-center rounded-dd-lg bg-dd-danger/10 text-dd-danger">
        <MotionIcon name="error" size={24} />
      </span>
      <div className="flex max-w-sm flex-col gap-1 text-center">
        <p className="text-sm font-semibold text-dd-text">MCP Gateway failed to load</p>
        <p className="text-[13px] text-dd-muted">
          This usually happens during initial hydration or when the dashboard API is unreachable. Try again to reload the page.
        </p>
      </div>
      <Button variant="primary" icon="refresh" onClick={() => reset()}>
        Try again
      </Button>
      <p className="mt-2 text-xs text-dd-subtle">If the error persists, the dashboard server logs may include more detail.</p>
    </main>
  );
}
