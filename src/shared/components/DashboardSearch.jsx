"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { translate } from "@/i18n/runtime";
import { prepareDashboardSearch } from "@/shared/utils/dashboardSearch.js";
import Modal from "@/shared/ui/components/Modal.jsx";
import { DASHBOARD_PAGES, NavIcon } from "./SidebarNavIcons";

/** A local list of destinations. Searching never sends a query to the gateway. */
export default function DashboardSearch({ group, enableTranslator, onClose, onNavigate }) {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const resultsRef = useRef(null);
  const matches = prepareDashboardSearch(query);
  const pages = DASHBOARD_PAGES.filter((page) => {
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
      resultsRef.current?.children[current]?.click();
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
        {pages.map((page, index) => (
          <Link
            key={page.href}
            href={page.href}
            prefetch={false}
            onClick={onNavigate}
            onFocus={() => setSelected(index)}
            className={`flex min-h-dd-control items-center gap-2.5 rounded-dd px-2.5 py-1.5 outline-none hover:bg-dd-surface-2 focus-visible:shadow-dd-focus ${index === current ? "bg-dd-accent-soft text-dd-accent" : ""}`}
          >
            <NavIcon icon={page.icon} size={16} />
            <span className="font-medium">{page.label}</span>
            <span className="ms-auto text-end text-xs text-dd-muted">{page.group}</span>
          </Link>
        ))}
      </nav>
      {!pages.length && <p role="status" className="py-4 text-center text-dd-muted">No matching pages. Try another name.</p>}
    </Modal>
  );
}
