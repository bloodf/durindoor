import { cn } from "@/shared/utils/cn";

/**
 * Durin DS — Pagination.
 *
 * @param {object} props
 * @param {number} props.page Current page (1-based).
 * @param {number} props.pageCount Total page count.
 * @param {number} [props.total]
 * @param {boolean} [props.hideSinglePageNavigation] Keep the row picker and count when one page fits.
 * @param {string} [props.rowsLabel]
 * @param {(page: number) => void} [props.onPage]
 * @param {number|"all"} [props.rowsPerPage]
 * @param {Array<number|"all">} [props.rowsPerPageOptions=[10,25,50,100,"all"]]
 * @param {(value: number|"all") => void} [props.onRowsPerPageChange]
 *
 * The legacy production API is resolved here too, so the legacy module
 * (`@/shared/components/Pagination`) re-exports this component instead of
 * carrying a second implementation (#2305). Legacy props map onto the DS
 * props: `currentPage` → `page`, `pageSize` → `rowsPerPage`, `totalItems` →
 * `total`, `onPageChange` → `onPage`, `onPageSizeChange` →
 * `onRowsPerPageChange`; the legacy-only `className` lands on the legacy
 * wrapper row.
 * Small screens show the current page and previous/next controls.
 */
function toSafePage(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 1;
}

function toSafePageCount(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 1) return 1;
  return Math.floor(n);
}

function getPageItems(page, pageCount) {
  if (pageCount <= 1) return [{ kind: "page", n: 1 }];
  if (pageCount <= 7) return Array.from({ length: pageCount }, (_, i) => ({ kind: "page", n: i + 1 }));
  const current = Math.min(Math.max(page, 1), pageCount);
  const pages = new Set([1, pageCount, current - 1, current, current + 1]);
  if (current <= 3) [2, 3, 4].forEach((p) => pages.add(p));
  if (current >= pageCount - 2) [pageCount - 3, pageCount - 2, pageCount - 1].forEach((p) => pages.add(p));
  const sorted = [...pages].filter((p) => p >= 1 && p <= pageCount).sort((a, b) => a - b);
  const items = [];
  let previous = 0;
  for (const p of sorted) {
    if (p - previous > 1) items.push({ kind: "gap", key: `gap-${p}` });
    items.push({ kind: "page", n: p });
    previous = p;
  }
  return items;
}

const NAV_BUTTON = "flex min-h-dd-control-sm min-w-dd-control-sm items-center justify-center rounded-dd px-1.5 text-dd-muted outline-none transition-colors hover:bg-dd-surface-2 hover:text-dd-text focus-visible:shadow-dd-focus disabled:pointer-events-none disabled:opacity-40";
const PAGE_BUTTON = "flex min-h-dd-control-sm min-w-dd-control-sm items-center justify-center rounded-dd px-2 text-xs font-medium dd-tnum outline-none transition-colors focus-visible:shadow-dd-focus";
const PAGE_GHOST = `${PAGE_BUTTON} text-dd-muted hover:bg-dd-surface-2 hover:text-dd-text`;
const PAGE_CURRENT = `${PAGE_BUTTON} bg-dd-accent text-dd-on-accent`;
const DEFAULT_ROWS_PER_PAGE_OPTIONS = [10, 25, 50, 100, "all"];
const LEGACY_WRAPPER = "flex flex-col items-center justify-between gap-4 py-4 px-2 sm:flex-row";
const LEGACY_ROWS_LABEL = "text-xs text-dd-muted";

/**
 * The single pager markup: navigation, page items and the rows-per-page select.
 * Appends an unlisted `rowsPerPage` value as an `<option>` unconditionally.
 */
function PaginationNav({
  page,
  pageCount,
  total,
  rowsLabel,
  onPage,
  rowsPerPage,
  rowsPerPageOptions = DEFAULT_ROWS_PER_PAGE_OPTIONS,
  onRowsPerPageChange,
  hideSinglePageNavigation = false,
}) {
  const safePage = toSafePage(page);
  const safePageCount = toSafePageCount(pageCount);
  const clampedPage = Math.min(safePage, safePageCount);
  const summary = rowsLabel ?? (Number.isFinite(total) && total !== null ? `${total.toLocaleString()} results` : null);

  return (
    <nav aria-label="Pagination" className="flex flex-wrap items-center gap-x-4 gap-y-2">
      {rowsPerPage !== undefined ? (
        <label className="flex items-center gap-1.5 text-xs text-dd-muted">
          Rows:
          <span className="relative inline-block">
            {/* Native select: no appearance-none / no overlay. The browser draws
                its own arrow inside the field against the opaque surface token,
                so axe resolves the select's effective background rather than
                reporting an indeterminate "bgOverlap" stack. */}
            <select aria-label="Rows per page" value={rowsPerPage} onChange={(event) => onRowsPerPageChange?.(event.target.value === "all" ? "all" : Number(event.target.value))} className="h-dd-control-sm rounded-dd border border-dd-border bg-dd-surface pe-4 ps-3 text-xs text-dd-text outline-none hover:border-dd-border-subtle focus-visible:border-dd-accent focus-visible:shadow-dd-focus">
              {(!rowsPerPageOptions.includes(rowsPerPage) ? [...rowsPerPageOptions, rowsPerPage] : rowsPerPageOptions).map((option) => <option key={String(option)} value={option}>{option === "all" ? "All" : option}</option>)}
            </select>
          </span>
        </label>
      ) : null}
      {summary ? <span className="text-xs text-dd-muted">{summary}</span> : null}
      {(!hideSinglePageNavigation || safePageCount > 1) && <div className="ms-auto flex items-center gap-1">
        <button type="button" aria-label="Previous page" disabled={clampedPage <= 1} onClick={() => onPage?.(clampedPage - 1)} className={NAV_BUTTON}>
          <span aria-hidden="true" className="material-symbols-outlined rtl:rotate-180 text-[18px] leading-none">chevron_left</span>
        </button>
        <span className="whitespace-nowrap px-2 text-xs text-dd-muted sm:hidden" aria-label={`Page ${clampedPage} of ${safePageCount}`}>{clampedPage} / {safePageCount}</span>
        <span className="hidden items-center gap-1 sm:flex">
        {getPageItems(clampedPage, safePageCount).map((item) => item.kind === "gap" ? (
          <span key={item.key} aria-hidden="true" className="flex size-dd-control-sm items-center justify-center text-xs text-dd-subtle">…</span>
        ) : (
          <button key={item.n} type="button" aria-label={`Page ${item.n}`} aria-current={item.n === clampedPage ? "page" : undefined} onClick={() => onPage?.(item.n)} className={item.n === clampedPage ? PAGE_CURRENT : PAGE_GHOST}>{item.n}</button>
        ))}
        </span>
        <button type="button" aria-label="Next page" disabled={clampedPage >= safePageCount} onClick={() => onPage?.(clampedPage + 1)} className={NAV_BUTTON}>
          <span aria-hidden="true" className="material-symbols-outlined rtl:rotate-180 text-[18px] leading-none">chevron_right</span>
        </button>
      </div>}
    </nav>
  );
}

/** A legacy prop is present, so the caller uses the production API. */
function isLegacyPagination(props) {
  return props.currentPage !== undefined
    || props.pageSize !== undefined
    || props.totalItems !== undefined
    || props.onPageChange !== undefined
    || props.onPageSizeChange !== undefined;
}

export default function Pagination(props) {
  if (!isLegacyPagination(props)) {
    const {
      page,
      pageCount,
      total,
      rowsLabel,
      onPage,
      rowsPerPage,
      rowsPerPageOptions = DEFAULT_ROWS_PER_PAGE_OPTIONS,
      onRowsPerPageChange,
      hideSinglePageNavigation,
    } = props;
    return (
      <PaginationNav
        page={page}
        pageCount={pageCount}
        total={total}
        rowsLabel={rowsLabel}
        onPage={onPage}
        rowsPerPage={rowsPerPage}
        rowsPerPageOptions={rowsPerPageOptions}
        onRowsPerPageChange={onRowsPerPageChange}
        hideSinglePageNavigation={hideSinglePageNavigation}
      />
    );
  }

  const {
    currentPage,
    pageSize,
    totalItems,
    onPageChange,
    onPageSizeChange,
    rowsPerPageOptions = DEFAULT_ROWS_PER_PAGE_OPTIONS,
    className,
  } = props;
  const isAll = pageSize === "all";
  // Guarantee the controlled value always has a matching <option>: a caller
  // mid-migration to the canonical `[10,25,50,100,"all"]` set (e.g. still
  // passing `pageSize={20}`) must not render a phantom-selected native select.
  const resolvedOptions = !isAll && !rowsPerPageOptions.includes(pageSize)
    ? [...rowsPerPageOptions.filter((option) => option !== "all"), pageSize].sort((a, b) => a - b).concat(rowsPerPageOptions.includes("all") ? ["all"] : [])
    : rowsPerPageOptions;
  const totalPages = isAll ? 1 : Math.max(1, Math.ceil(totalItems / pageSize));
  const startItem = totalItems > 0 ? (isAll ? 1 : (currentPage - 1) * pageSize + 1) : 0;
  const endItem = isAll ? totalItems : Math.min(currentPage * pageSize, totalItems);
  const legacyRowsLabel = totalItems > 0 ? `Showing ${startItem} to ${endItem} of ${totalItems} results` : "No results";

  return (
    <div className={cn(LEGACY_WRAPPER, className)}>
      <div className={LEGACY_ROWS_LABEL}>{legacyRowsLabel}</div>
      <PaginationNav
        page={currentPage}
        pageCount={totalPages}
        total={totalItems}
        rowsLabel=""
        onPage={onPageChange}
        rowsPerPage={onPageSizeChange ? pageSize : undefined}
        rowsPerPageOptions={resolvedOptions}
        onRowsPerPageChange={onPageSizeChange}
      />
    </div>
  );
}
