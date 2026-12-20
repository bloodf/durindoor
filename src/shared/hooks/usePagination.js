"use client";

import { useMemo, useState } from "react";
import { isString } from "@/shared/utils/typeChecks.js";

const ALL_PAGES = 1;

function isAllPageSize(pageSize) {
  return pageSize === "all";
}

// Restored filters can contain numeric strings. Non-finite or fractional
// offsets must never turn a populated table into an apparently blank page.
function positiveInteger(value) {
  const number = isString(value) ? Number(value) : value;
  return Number.isFinite(number) ? Math.max(1, Math.floor(number)) : 1;
}

function safePageSize(pageSize) {
  return isAllPageSize(pageSize) ? "all" : positiveInteger(pageSize);
}

/**
 * Minimal client-side pagination hook.
 *
 * @param {object} options
 * @param {Array} options.items - Full collection to paginate (already filtered/sorted)
 * @param {number|"all"} [options.pageSize=20] - Rows per page; "all" returns every item on page 1.
 * @param {string|number} [options.resetKey] - When this changes, page resets to 1
 * @returns {{
 *   page: number,
 *   pageSize: number|"all",
 *   setPage: (page: number) => void,
 *   setPageSize: (size: number|"all") => void,
 *   pageItems: Array,
 *   totalItems: number,
 *   totalPages: number,
 * }}
 */
export function usePagination({ items = [], pageSize = 20, resetKey = null } = {}) {
  const [position, setPosition] = useState({ key: resetKey, page: 1 });
  const [currentPageSize, setCurrentPageSize] = useState(() => safePageSize(pageSize));

  const totalItems = items.length;
  const totalPages = isAllPageSize(currentPageSize) ? ALL_PAGES : Math.max(1, Math.ceil(totalItems / currentPageSize));

  // Reconcile before children render. A filter change must never briefly
  // display page N of the new results or resurrect it when rows grow back.
  const reset = !Object.is(position.key, resetKey);
  const safePage = reset ? 1 : clampPage(position.page, totalPages);
  if (reset || position.page !== safePage) setPosition({ key: resetKey, page: safePage });

  const pageItems = useMemo(() => paginate(items, safePage, currentPageSize), [items, safePage, currentPageSize]);
  const setPageSafe = (next) => setPosition({ key: resetKey, page: clampPage(next, totalPages) });

  const setPageSize = (size) => {
    const next = safePageSize(size);
    setCurrentPageSize(next);
    setPageSafe(1);
  };

  return {
    page: safePage,
    pageSize: currentPageSize,
    setPage: setPageSafe,
    setPageSize,
    pageItems,
    totalItems,
    totalPages,
  };
}

/**
 * Helper: compute a safe slice for a given page without state. `pageSize="all"`
 * returns every item on page 1.
 */
export function paginate(items, page, pageSize) {
  const safePage = positiveInteger(page);
  const size = safePageSize(pageSize);
  if (isAllPageSize(size)) return safePage === 1 ? items.slice() : [];
  const start = (safePage - 1) * size;
  return items.slice(start, start + size);
}
export function clampPage(page, totalPages) {
  return Math.min(positiveInteger(page), positiveInteger(totalPages));
}
