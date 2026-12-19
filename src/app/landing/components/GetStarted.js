"use client";

import { useCopyToClipboard } from "@/shared/hooks/useCopyToClipboard";
import IconButton from "@/shared/ui/components/IconButton.jsx";
import { LINK, REPO } from "./Brand";

// README quick start defaults for a new local instance. Never infer a running
// gateway's public URL or show a fabricated server status on this page.
const COMMAND = "npx durindoor --host 127.0.0.1";
const BASE_URL = "http://localhost:20128/v1";

export default function GetStarted() {
  const { copied, copy } = useCopyToClipboard();
  return (
    <section id="setup" className="scroll-mt-20 rounded-dd-lg border border-dd-border bg-dd-surface px-4 pb-4 pt-2 sm:px-5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">Local setup</h2>
        <a href={`${REPO}#quick-start`} className={LINK}>Quick start guide</a>
      </div>
      <p className="mb-3 text-[13px] leading-5 text-dd-muted">
        Before first launch, set a persistent <code>JWT_SECRET</code> and a strong <code>INITIAL_PASSWORD</code>.
        Sign in, connect a provider and create a DurinDoor API key.
      </p>
      <div className="grid gap-3 md:grid-cols-2">
        {[["Start command", COMMAND, "Copy start command"], ["Default OpenAI base URL", BASE_URL, "Copy base URL"]].map(([label, value, copyLabel]) => (
          <div key={label}>
            <p className="mb-1 text-xs font-medium text-dd-muted">{label}</p>
            <div className="flex items-center justify-between gap-2 rounded-dd border border-dd-border bg-dd-bg ps-3">
              <code dir="ltr" className="select-all text-[13px] [overflow-wrap:anywhere]">{value}</code>
              <IconButton
                className="min-h-11 min-w-11"
                icon={copied === label ? "check" : "content_copy"}
                label={copied === label ? `${label} copied` : copyLabel}
                onClick={() => copy(value, label)}
              />
            </div>
          </div>
        ))}
      </div>
      <span role="status" className="sr-only">{copied && `${copied} copied`}</span>
    </section>
  );
}
