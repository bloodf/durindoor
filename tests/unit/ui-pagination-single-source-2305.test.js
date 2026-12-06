// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, expect, it, vi } from "vitest";
import LegacyPagination from "../../src/shared/components/Pagination.js";
import DsPagination from "../../src/shared/ui/components/Pagination.jsx";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

/** Locate a repository file from either the module URL or the working directory. */
function repoFile(relative) {
  try {
    const fromUrl = fileURLToPath(new URL(relative, import.meta.url));
    if (existsSync(fromUrl)) return fromUrl;
  } catch {
    // The happy-dom environment exposes a non-file module URL.
  }
  let dir = process.cwd();
  for (let depth = 0; depth < 6; depth += 1) {
    const candidate = resolve(dir, relative);
    if (existsSync(candidate)) return candidate;
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  throw new Error(`cannot locate ${relative}`);
}

const roots = [];

async function render(element) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  roots.push([root, container]);
  await act(async () => root.render(element));
  return container;
}

afterEach(async () => {
  while (roots.length) {
    const [root, container] = roots.pop();
    await act(async () => root.unmount());
    container.remove();
  }
  delete document.documentElement.dataset.ui;
});

it("resolves both import paths to the same component", () => {
  expect(LegacyPagination).toBe(DsPagination);
});

it("keeps the legacy module a re-export without a second implementation", () => {
  const source = readFileSync(repoFile("src/shared/components/Pagination.js"), "utf8");
  expect(source).toMatch(/export\s*\{\s*default\s*\}\s*from\s*["']@\/shared\/ui\/components\/Pagination\.jsx["']/);
  expect(source).not.toMatch(/^\s*import\s/m);
  expect(source).not.toMatch(/\bfunction\s+[A-Za-z_$]/);
  expect(source).not.toMatch(/\bclass\s+[A-Za-z_$]/);
});

it("applies every legacy prop", async () => {
  const onPageChange = vi.fn();
  const onPageSizeChange = vi.fn();
  const container = await render(React.createElement(LegacyPagination, {
    currentPage: 2,
    pageSize: 20,
    totalItems: 45,
    onPageChange,
    onPageSizeChange,
    rowsPerPageOptions: [10, 20, 50, "all"],
    className: "legacy-pager",
  }));

  const wrapper = container.firstElementChild;
  expect(wrapper.className).toContain("legacy-pager");
  expect(wrapper.className).toContain("flex-col");
  expect(wrapper.textContent).toContain("Showing 21 to 40 of 45 results");

  const nav = container.querySelector('nav[aria-label="Pagination"]');
  expect(nav.querySelector('button[aria-current="page"]').textContent).toBe("2");
  await act(async () => nav.querySelector('button[aria-label="Next page"]').click());
  expect(onPageChange).toHaveBeenCalledWith(3);

  const select = nav.querySelector('select[aria-label="Rows per page"]');
  expect(select.value).toBe("20");
  expect(Array.from(select.options).map((option) => option.value)).toEqual(["10", "20", "50", "all"]);
  await act(async () => {
    select.value = "all";
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(onPageSizeChange).toHaveBeenCalledWith("all");
});

it("keeps the legacy rows-per-page select hidden without a size change handler", async () => {
  const container = await render(React.createElement(LegacyPagination, {
    currentPage: 1,
    pageSize: 25,
    totalItems: 45,
    onPageChange: () => {},
  }));
  expect(container.querySelector('select[aria-label="Rows per page"]')).toBeNull();
  expect(container.textContent).toContain("Showing 1 to 25 of 45 results");
});

it("keeps the legacy all-rows mode", async () => {
  const container = await render(React.createElement(LegacyPagination, {
    currentPage: 1,
    pageSize: "all",
    totalItems: 180,
    onPageChange: () => {},
    onPageSizeChange: () => {},
  }));
  expect(container.textContent).toContain("Showing 1 to 180 of 180 results");
  const select = container.querySelector('select[aria-label="Rows per page"]');
  expect(select.value).toBe("all");
  expect(Array.from(select.options).map((option) => option.value)).toEqual(["10", "25", "50", "100", "all"]);
  expect(container.querySelectorAll('button[aria-label^="Page "]').length).toBe(1);
});

for (const v5 of [false, true]) {
  it(`renders the same navigation from both paths with V5 ${v5}`, async () => {
    document.documentElement.dataset.ui = v5 ? "v5" : "";
    const legacyContainer = await render(React.createElement(LegacyPagination, {
      currentPage: 1,
      pageSize: 20,
      totalItems: 45,
      onPageChange: () => {},
      onPageSizeChange: () => {},
    }));
    const dsContainer = await render(React.createElement(DsPagination, {
      page: 1,
      pageCount: 3,
      total: 45,
      rowsLabel: "",
      onPage: () => {},
      rowsPerPage: 20,
      rowsPerPageOptions: [10, 20, 25, 50, 100, "all"],
      onRowsPerPageChange: () => {},
    }));
    expect(legacyContainer.querySelector("nav").outerHTML).toBe(dsContainer.querySelector("nav").outerHTML);
  });
}

it("keeps the DS API, defaults and markup unchanged", async () => {
  const container = await render(React.createElement(DsPagination, { page: 1, pageCount: 3, total: 45 }));
  expect(container.firstElementChild.tagName).toBe("NAV");
  expect(container.textContent).toContain("45 results");
  expect(container.querySelector('button[aria-current="page"]').textContent).toBe("1");
  expect(container.querySelector('button[aria-label="Previous page"]').disabled).toBe(true);
});
