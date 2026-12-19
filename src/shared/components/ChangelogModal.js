"use client";

import { useEffect, useState } from "react";
import PropTypes from "prop-types";
import { marked } from "marked";
import EmptyState from "@/shared/ui/components/EmptyState.jsx";
import Modal from "@/shared/ui/components/Modal.jsx";
import Button from "@/shared/ui/components/Button.jsx";
import { GITHUB_CONFIG } from "@/shared/constants/config";
import MotionIcon from "@/shared/ui/v5/motion/MotionIcon.jsx";

const ALLOWED_LINK_PROTOCOLS = new Set(["http:", "https:", "mailto:"]);

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function sanitizeLinkHref(href) {
  try {
    const url = new URL(String(href), "https://durindoor.local");
    return ALLOWED_LINK_PROTOCOLS.has(url.protocol) ? url.toString() : null;
  } catch {
    return null;
  }
}

// marked v18 renderer entries must return strings. Raw HTML is escaped and
// links are protocol-restricted before this trusted sink renders Markdown.
marked.use({
  gfm: true,
  breaks: true,
  renderer: {
    html(token) {
      return escapeHtml(token?.text ?? "");
    },
    link({ href, title, tokens }) {
      const text = this.parser.parseInline(tokens);
      const safeHref = sanitizeLinkHref(href);
      if (!safeHref) return text;
      const titleAttr = title ? ` title="${escapeHtml(title)}"` : "";
      return `<a href="${escapeHtml(safeHref)}"${titleAttr} rel="noopener noreferrer nofollow" target="_blank">${text}</a>`;
    },
  },
});

export default function ChangelogModal({ isOpen, onClose }) {
  // A null result is pending. Cache even empty successes, but retry failures on reopen.
  const [result, setResult] = useState(null);
  const { html, error } = result ?? {};

  if (!isOpen && error) setResult(null);

  useEffect(() => {
    if (!isOpen || result) return;

    const controller = new AbortController();
    const { signal } = controller;
    // Let React replay clean up the first effect before sending the GET.
    queueMicrotask(async () => {
      if (signal.aborted) return;
      try {
        const res = await fetch(GITHUB_CONFIG.changelogUrl, { signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const markdown = await res.text();
        if (!signal.aborted) setResult({ html: marked.parse(markdown) });
      } catch (err) {
        if (!signal.aborted) setResult({ error: err?.message || "Failed to load" });
      }
    });
    return () => controller.abort();
  }, [isOpen, result]);

  const retry = () => setResult(null);

  return (
    <Modal open={isOpen} onClose={onClose} title="Change Log" size="lg">
      <div role="status" aria-live="polite" className="sr-only">
        {!result ? "Loading changelog" : error ? "Failed to load changelog" : "Changelog loaded"}
      </div>
      {!result ? (
        <div className="flex min-w-0 items-center justify-center gap-2 py-4 text-[13px] text-dd-muted">
          <MotionIcon name="progress_activity" size={18} className="animate-spin text-dd-muted" />
          Loading…
        </div>
      ) : error ? (
        <div role="alert" className="flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-dd border border-dd-danger bg-dd-danger/10 px-3 py-2 text-[13px] text-dd-danger">
          <span className="flex min-w-0 items-start gap-2">
            <MotionIcon name="error" size={16} className="mt-0.5 shrink-0" />
            <span className="min-w-0 [overflow-wrap:anywhere]">Failed to load changelog: {error}</span>
          </span>
          <Button variant="secondary" size="sm" icon="refresh" onClick={retry}>
            Retry
          </Button>
        </div>
      ) : html ? (
        <div
          className="min-w-0 text-[13px] leading-relaxed text-dd-text [&_a]:rounded-dd [&_a]:text-dd-accent [&_a]:underline [&_a]:outline-none [&_a:focus-visible]:shadow-dd-focus [&_code]:rounded-dd [&_code]:bg-dd-surface-2 [&_code]:px-1 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-dd-text [&_h1]:mb-3 [&_h1]:mt-0 [&_h1]:text-xl [&_h1]:font-semibold [&_h1]:tracking-tight [&_h2]:mb-2 [&_h2]:mt-5 [&_h2]:text-base [&_h2]:font-semibold [&_h3]:mb-1 [&_h3]:mt-4 [&_h3]:text-sm [&_h3]:font-semibold [&_hr]:my-5 [&_hr]:border-dd-border-subtle [&_li]:my-1 [&_ol>li]:list-decimal [&_ul>li]:list-disc [&_p]:my-2 [&_pre]:overflow-x-auto [&_pre]:rounded-dd [&_pre]:bg-dd-bg-alt [&_pre]:p-3 [&_pre]:text-dd-muted [&_strong]:font-semibold [&_strong]:text-dd-text"
          dangerouslySetInnerHTML={{ __html: html }}
        />
      ) : (
        <EmptyState
          icon="article"
          title="No changelog entries"
          message="The changelog is available, but it does not contain any entries yet."
        />
      )}
    </Modal>
  );
}

ChangelogModal.propTypes = {
  isOpen: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
};
