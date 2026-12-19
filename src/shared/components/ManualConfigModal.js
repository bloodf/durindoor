"use client";

import { useId, useState } from "react";
import Modal from "@/shared/ui/components/Modal.jsx";
import Button from "@/shared/ui/components/Button.jsx";
import EmptyState from "@/shared/ui/components/EmptyState.jsx";
import { useCopyToClipboard } from "@/shared/hooks/useCopyToClipboard";
import MotionIcon from "@/shared/ui/v5/motion/MotionIcon.jsx";

export default function ManualConfigModal({ isOpen, onClose, title = "Manual Configuration", configs = [] }) {
  return (
    <Modal open={isOpen} onClose={onClose} title={title} size="xl">
      {configs.length === 0 ? (
        <EmptyState
          icon="description"
          title="No configuration snippets"
          message="Open a CLI tool that publishes manual config to see copyable files here."
        />
      ) : (
        <ConfigList configs={configs} />
      )}
    </Modal>
  );
}

// Modal unmounts its children on close, invalidating pending clipboard feedback.
function ConfigList({ configs }) {
  const { copied, copy } = useCopyToClipboard();
  return (
    <div className="flex min-w-0 flex-col gap-5">
      {configs.map((config, index) => {
        const id = `manualconfig-${index}-${config.filename}`;
        return (
          <ConfigSection
            key={id}
            config={config}
            collapsible={configs.length > 1}
            initiallyOpen={index === 0}
            copied={copied === id}
            onCopy={() => copy(config.content, id)}
          />
        );
      })}
    </div>
  );
}

function ConfigSection({ config, collapsible, initiallyOpen, copied, onCopy }) {
  const [expanded, setExpanded] = useState(initiallyOpen);
  const regionId = useId();
  const filename = (
    <span className="min-w-0 text-[13px] font-semibold text-dd-text [overflow-wrap:anywhere]">
      {config.filename}
    </span>
  );
  return (
    <section aria-label={config.filename} className="flex min-w-0 flex-col gap-2">
      <div className="flex min-w-0 items-center justify-between gap-2">
        {collapsible ? (
          <button
            type="button"
            aria-expanded={expanded}
            aria-controls={regionId}
            onClick={() => setExpanded((open) => !open)}
            className="flex min-h-11 min-w-0 flex-1 items-center gap-1 rounded-dd text-left focus-visible:shadow-dd-focus"
          >
            <MotionIcon name={expanded ? "expand_more" : "chevron_right"} size={16} />
            {filename}
          </button>
        ) : filename}
        <Button
          variant="ghost"
          size="sm"
          className="shrink-0"
          icon={copied ? "check" : "content_copy"}
          onClick={onCopy}
        >
          <span aria-live="polite">{copied ? "Copied!" : "Copy"}</span>
        </Button>
      </div>
      {/* A scrollable pre needs an explicit region role to expose its name. */}
      <pre
        id={regionId}
        hidden={collapsible && !expanded}
        role="region"
        tabIndex={0}
        aria-label={`${config.filename} contents`}
        className="min-w-0 max-h-60 overflow-auto rounded-dd border border-dd-border bg-dd-surface-2 px-3 py-3 font-mono text-xs text-dd-text whitespace-pre-wrap break-all outline-none focus-visible:shadow-dd-focus"
      >
        {config.content}
      </pre>
    </section>
  );
}
