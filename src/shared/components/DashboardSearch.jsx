"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { translate } from "@/i18n/runtime";
import { prepareDashboardSearch } from "@/shared/utils/dashboardSearch.js";
import Modal from "@/shared/ui/components/Modal.jsx";
import { DASHBOARD_PAGES, SETTINGS_ANCHOR_PAGES, NavIcon } from "./SidebarNavIcons";
import { SETTINGS_ANCHOR_EVENT } from "./SidebarSettingsAnchor";

const SEARCHABLE_PAGES = [...DASHBOARD_PAGES, ...SETTINGS_ANCHOR_PAGES];

/** A local list of destinations. Searching never sends a query to the gateway. */
export default function DashboardSearch({ group, enableTranslator, onClose, onNavigate, pinned = [], onTogglePin }) {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const resultsRef = useRef(null);
  const matches = prepareDashboardSearch(query);
  const pages = SEARCHABLE_PAGES.filter((page) => {
    if (page.requiresTranslator && !enableTranslator) return false;
    if (group && page.group !== group) return false;
    return matches(page.label, page.group, translate(page.label), translate(page.group), page.href.replace("/dashboard/", ""));
  });
  const current = Math.min(selected, pages.length - 1);

  useEffect(() => {
    resultsRef.current?.children[current]?.scrollIntoView?.({ block: "nearest" });
  }, [current, query]);

  const onKeyDown = (event) => {
    if (event.nativeEvent.isComposing || !pages.length) return;
    if (event.key === "Enter") {
      event.preventDefault();
      resultsRef.current?.children[current]?.querySelector("a")?.click();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setSelected((current + (event.key === "ArrowDown" ? 1 : -1) + pages.length) % pages.length);
    }
  };

  return (
    <Modal open onClose={onClose} title={group || "Find a page"} initialFocus="input" size="sm">
      <div className="relative">
        <span aria-hidden="true" className="material-symbols-outlined pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-[18px] text-dd-subtle">search</span>
        <input
          aria-label="Search pages"
          placeholder="Search pages…"
          type="search"
          value={query}
          autoComplete="off"
          onChange={(event) => { setSelected(0); setQuery(event.target.value); }}
          onKeyDown={onKeyDown}
          className="min-h-dd-control w-full rounded-dd border border-dd-border bg-dd-bg pe-3 ps-9 text-sm outline-none focus:border-dd-accent"
        />
      </div>
      <nav aria-label="Matching pages" ref={resultsRef} className="mt-3 max-h-[min(50dvh,24rem)] overflow-y-auto">
        {pages.map((page, index) => {
          const isPinned = pinned.includes(page.href);
          return (
            <div key={page.href} className="flex min-w-0 items-center gap-1">
              <Link
                href={page.href}
                prefetch={false}
                onClick={() => {
                  // Settings subsections open a tab, then expand and focus once that panel exists.
                  if (page.anchorId) window.dispatchEvent(new CustomEvent(SETTINGS_ANCHOR_EVENT, { detail: { id: page.anchorId } }));
                  onNavigate?.();
                }}
                onFocus={() => setSelected(index)}
                className={[
                  "flex min-h-dd-control min-w-0 flex-1 items-center gap-2.5 rounded-dd px-2.5 py-1.5 outline-none",
                  "hover:bg-dd-surface-2 focus-visible:shadow-dd-focus",
                  index === current ? "bg-dd-accent-soft text-dd-accent" : "",
                ].filter(Boolean).join(" ")}
              >
                <NavIcon icon={page.icon} size={16} />
                <span className="font-medium">{page.label}</span>
                <span className="ms-auto text-end text-xs text-dd-muted">{page.group}</span>
              </Link>
              {onTogglePin ? (
                <button
                  type="button"
                  aria-pressed={isPinned}
                  aria-label={`${isPinned ? "Unpin" : "Pin"} ${page.label}`}
                  title={`${isPinned ? "Unpin" : "Pin"} ${page.label}`}
                  onClick={() => onTogglePin(page.href)}
                  className={[
                    "inline-flex size-dd-control-sm shrink-0 items-center justify-center rounded-dd outline-none",
                    "transition-colors hover:bg-dd-surface-2 focus-visible:shadow-dd-focus",
                    isPinned ? "text-dd-accent" : "text-dd-subtle",
                  ].filter(Boolean).join(" ")}
                >
                  <span aria-hidden="true" className="material-symbols-outlined text-[16px]">push_pin</span>
                </button>
              ) : null}
            </div>
          );
        })}
      </nav>
      {!pages.length && <p role="status" className="py-4 text-center text-dd-muted">No matching pages. Try another name.</p>}
    </Modal>
  );
}
