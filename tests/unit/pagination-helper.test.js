// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { clampPage, paginate, usePagination } from "@/shared/hooks/usePagination.js";

describe("client pagination helpers", () => {
  it("slices pages and clamps page bounds", () => {
    expect(paginate([1, 2, 3, 4, 5], 2, 2)).toEqual([3, 4]);
    expect(clampPage(9, 3)).toBe(3);
    expect(clampPage(0, 3)).toBe(1);
  });

  it("returns every item only on first page when page size is all", () => {
    expect(paginate([1, 2, 3], 1, "all")).toEqual([1, 2, 3]);
    expect(paginate([1, 2, 3], 2, "all")).toEqual([]);
  });

  it("normalizes a restored page and size before computing the item offset", () => {
    const rows = [1, 2, 3, 4, 5, 6];
    expect(paginate(rows, "3.9", "2.5")).toEqual([5, 6]);
    expect(paginate(rows, 1, Infinity)).toEqual([1]);
    expect(paginate(rows, "invalid", 2)).toEqual([1, 2]);
    expect(clampPage(NaN, 3)).toBe(1);
    expect(clampPage(2.9, "5")).toBe(2);
    expect(clampPage(2, Infinity)).toBe(1);
    expect(paginate(rows, 3, 5)).toEqual([]);
  });

  it("clamps after shrinkage and resets before rendering rows for a new filter", async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    const host = document.createElement("div");
    const root = createRoot(host);
    const rows = [1, 2, 3, 4, 5, 6];
    let state;
    const displays = [];
    function List(props) {
      state = usePagination(props);
      return React.createElement(Rows, { items: state.pageItems });
    }
    function Rows({ items }) {
      displays.push(items);
      return items.join(",");
    }
    const render = (items, resetKey) => act(async () => {
      root.render(React.createElement(List, { items, pageSize: 2, resetKey }));
    });
    try {
      await render(rows, "all");
      await act(async () => state.setPage(3));
      expect(host.textContent).toBe("5,6");
      await render(rows.slice(0, 3), "all");
      expect(host.textContent).toBe("3");
      await render(rows, "all");
      expect(host.textContent).toBe("3,4");
      displays.length = 0;
      await render(rows, "new filter");
      expect(displays).toEqual([[1, 2]]);
      await act(async () => state.setPageSize("all"));
      expect(state.totalPages).toBe(1);
      expect(state.pageItems).toEqual(rows);
    } finally {
      await act(async () => root.unmount());
    }
  });
});
