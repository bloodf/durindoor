// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import UsageTable from "@/app/(dashboard)/dashboard/usage/components/UsageTable.js";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let root, host;
const render = async (storageKey, count = 3) => {
  const groupedData = Array.from({ length: count }, (_, i) => ({ groupKey: `group-${i}`, items: [], summary: {} }));
  await act(async () => root.render(React.createElement(UsageTable, {
    storageKey, groupedData, tableType: "model", groupColumns: [], detailColumns: [],
    sortBy: "requests", sortOrder: "desc", onToggleSort: vi.fn(),
  })));
};

beforeEach(() => {
  localStorage.clear();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  localStorage.clear();
  host.remove();
});

it("preserves each grouping's saved rows and writes only in response to disclosure changes", async () => {
  localStorage.setItem("model", '["group-1"]');
  await render("model");
  expect(host.querySelector('[aria-label="Collapse Group group-1"]')).toBeTruthy();
  await render("provider");
  expect(localStorage.getItem("provider")).toBeNull();
  expect(host.querySelector('[aria-label="Collapse Group group-1"]')).toBeNull();
  await act(async () => host.querySelector('[aria-label="Expand Group group-2"]').click());
  expect(localStorage.getItem("provider")).toBe('["group-2"]');
  await render("model");
  expect(host.querySelector('[aria-label="Collapse Group group-1"]')).toBeTruthy();
  expect(localStorage.getItem("model")).toBe('["group-1"]');
});

it("keeps page size available after choosing All, even when storage is malformed", async () => {
  localStorage.setItem("model", "invalid");
  await render("model", 21);
  const picker = () => host.querySelector('select[aria-label="Rows per page"]');
  await act(async () => {
    picker().value = "all";
    picker().dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(picker().value).toBe("all");
  expect(host.querySelectorAll("tbody tr")).toHaveLength(21);
  expect(localStorage.getItem("model")).toBe("invalid");
});
