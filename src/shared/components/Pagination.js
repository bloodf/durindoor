"use client";

/**
 * Legacy production Pagination path.
 *
 * The pager has one implementation: the Durin DS component at
 * `@/shared/ui/components/Pagination.jsx`. This module keeps the legacy import
 * path working by re-exporting it, so a fix lands once instead of twice
 * (#2305). The legacy props (`currentPage`, `pageSize`, `totalItems`,
 * `onPageChange`, `onPageSizeChange`, `rowsPerPageOptions`, `className`) are
 * resolved by that component.
 */
export { default } from "@/shared/ui/components/Pagination.jsx";
