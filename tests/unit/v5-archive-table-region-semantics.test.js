// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";

import DataTable from "../../src/shared/ui/v5/DataTable.jsx";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

/**
 * Rows keep a mixed status vocabulary so sorting by status reorders the page
 * differently from the default name order, and there are more rows than one
 * page so pagination has a second page to reach.
 */
const ROWS = [
  { id: "r1", name: "Alpha", status: "Healthy", value: "1.0k", time: "2m ago", latency: "120ms", detail: "Route one" },
  { id: "r2", name: "Bravo", status: "Degraded", value: "2.0k", time: "3m ago", latency: "220ms", detail: "Route two" },
  { id: "r3", name: "Charlie", status: "Active", value: "3.0k", time: "4m ago", latency: "320ms", detail: "Route three" },
  { id: "r4", name: "Delta", status: "Healthy", value: "4.0k", time: "5m ago", latency: "420ms", detail: "Route four" },
  { id: "r5", name: "Echo", status: "Failed", value: "5.0k", time: "6m ago", latency: "520ms", detail: "Route five" },
  { id: "r6", name: "Foxtrot", status: "Active", value: "6.0k", time: "7m ago", latency: "620ms", detail: "Route six" },
  { id: "r7", name: "Golf", status: "Healthy", value: "7.0k", time: "8m ago", latency: "720ms", detail: "Route seven" },
  { id: "r8", name: "Hotel", status: "Degraded", value: "8.0k", time: "9m ago", latency: "820ms", detail: "Route eight" },
  { id: "r9", name: "India", status: "Active", value: "9.0k", time: "10m ago", latency: "920ms", detail: "Route nine" },
  { id: "r10", name: "Juliett", status: "Healthy", value: "10.0k", time: "11m ago", latency: "1020ms", detail: "Route ten" },
  { id: "r11", name: "Kilo", status: "Failed", value: "11.0k", time: "12m ago", latency: "1120ms", detail: "Route eleven" },
  { id: "r12", name: "Lima", status: "Active", value: "12.0k", time: "13m ago", latency: "1220ms", detail: "Route twelve" },
];

function mountTable(props = {}) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  return {
    container,
    async render() {
      await act(async () =>
        root.render(
          React.createElement(DataTable, {
            rows: ROWS,
            onInspect: vi.fn(),
            ...props,
          }),
        ),
      );
    },
    async unmount() {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

async function click(element) {
  await act(async () => {
    element.click();
  });
}

async function typeInto(input, value) {
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    ).set;
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

/** Row names as rendered, in the order the region currently shows them. */
const rowNames = (region) =>
  [...region.querySelectorAll("tbody > tr")].map(
    (row) => row.querySelector("td button.v5-row-link")?.textContent ?? "",
  );

/** Pagination copy without the line breaks the markup introduces. */
const paginationText = (container) =>
  container
    .querySelector(".v5-pagination span")
    .textContent.replace(/\s+/g, " ")
    .trim();

it("exposes the scrollable results as a named, keyboard-focusable region around the native table", async () => {
  const view = mountTable();
  try {
    await view.render();
    const region = view.container.querySelector(".v5-table-scroll");
    expect(region).not.toBeNull();
    // An explicit role is what lets the container carry a name at all: on a
    // role-less div aria-label is prohibited and stays unresolved for review.
    expect(region.getAttribute("role")).toBe("region");
    expect(region.getAttribute("aria-label")).toBe("Scrollable results");
    expect(view.container.querySelector("[role='region']")).toBe(region);
    // Keyboard reach is preserved, not traded away for the named region.
    expect(region.getAttribute("tabindex")).toBe("0");
    expect(region.tabIndex).toBe(0);
    region.focus();
    expect(document.activeElement).toBe(region);
    // The table inside stays a real table; the region only names the scroller.
    const table = region.querySelector("table");
    expect(table).not.toBeNull();
    expect(table.getAttribute("role")).toBeNull();
    expect(table.querySelector("thead > tr > th")).not.toBeNull();
    expect(table.querySelector("tbody > tr > td")).not.toBeNull();
    expect(region.querySelectorAll("tbody > tr")).toHaveLength(5);
  } finally {
    await view.unmount();
  }
});

it("keeps sorting, selection, pagination and search working inside the named region", async () => {
  const view = mountTable();
  try {
    await view.render();
    const region = view.container.querySelector(".v5-table-scroll");
    expect(region).not.toBeNull();
    expect(paginationText(view.container)).toBe("1–5 of 12");

    // Selection: the row checkbox inside the region drives the selection bar.
    const rowCheckbox = region.querySelector("input[aria-label='Select Alpha']");
    expect(rowCheckbox).not.toBeNull();
    await click(rowCheckbox);
    expect(
      view.container.querySelector(".v5-selection-bar strong").textContent,
    ).toBe("1 selected");
    expect(
      region.querySelector("tr[data-selected='true'] td button.v5-row-link")
        .textContent,
    ).toBe("Alpha");

    // Sorting: the control lives inside the region and reorders the rows.
    const statusHeader = [...region.querySelectorAll("thead th")].find((cell) =>
      cell.textContent.includes("Status"),
    );
    expect(statusHeader).toBeDefined();
    const sortButton = statusHeader.querySelector("button");
    expect(sortButton).not.toBeNull();
    await click(sortButton);
    expect(statusHeader.getAttribute("aria-sort")).toBe("ascending");
    expect(rowNames(region)).toEqual([
      "Charlie",
      "Foxtrot",
      "India",
      "Lima",
      "Bravo",
    ]);
    await click(sortButton);
    expect(statusHeader.getAttribute("aria-sort")).toBe("descending");
    expect(rowNames(region)).toEqual([
      "Alpha",
      "Delta",
      "Golf",
      "Juliett",
      "Echo",
    ]);

    // Pagination: the next-page control advances the page the region shows.
    const nextPage = view.container.querySelector(
      "button[aria-label='Next page']",
    );
    expect(nextPage).not.toBeNull();
    await click(nextPage);
    expect(paginationText(view.container)).toBe("6–10 of 12");
    expect(rowNames(region)).toEqual([
      "Kilo",
      "Bravo",
      "Hotel",
      "Charlie",
      "Foxtrot",
    ]);

    // Search: filtering still narrows the rows the region shows.
    const search = view.container.querySelector(
      "input[aria-label='Search table']",
    );
    expect(search).not.toBeNull();
    await typeInto(search, "Foxtrot");
    expect(rowNames(region)).toEqual(["Foxtrot"]);
    expect(paginationText(view.container)).toBe("1–1 of 1");
  } finally {
    await view.unmount();
  }
});

it("leaves no accessible name stranded on a container that cannot carry one", async () => {
  const view = mountTable();
  try {
    await view.render();
    // A name is only permitted where the element can hold one: a native form
    // control, or an element with an explicit role whose own definition
    // allows naming. Everything else is a name axe cannot resolve.
    const nativelyNameable = new Set([
      "INPUT",
      "SELECT",
      "TEXTAREA",
      "BUTTON",
    ]);
    const unnamedGeneric = [
      ...view.container.querySelectorAll("[aria-label], [aria-labelledby]"),
    ]
      .filter(
        (element) =>
          !element.getAttribute("role") &&
          !nativelyNameable.has(element.tagName),
      )
      .map((element) => element.outerHTML);
    expect(unnamedGeneric).toEqual([]);
    // An explicit role is judged by that role, and these roles forbid naming.
    const namingProhibitedRoles = new Set([
      "caption",
      "code",
      "deletion",
      "emphasis",
      "generic",
      "insertion",
      "mark",
      "none",
      "paragraph",
      "presentation",
      "strong",
      "subscript",
      "superscript",
      "suggestion",
    ]);
    const prohibitedRole = [...view.container.querySelectorAll("[role]")]
      .filter((element) =>
        namingProhibitedRoles.has(element.getAttribute("role")),
      )
      .map((element) => element.outerHTML);
    expect(prohibitedRole).toEqual([]);
  } finally {
    await view.unmount();
  }
});
