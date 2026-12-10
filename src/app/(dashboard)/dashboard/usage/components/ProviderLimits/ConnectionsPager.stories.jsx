/**
 * Storybook CSF stories for ConnectionsPager covering multi-page navigation
 * (totalPages > 1), middle page ellipsis layout, preselected custom page size,
 * and switching from preset size to custom page size input.
 */
import React, { useState } from "react";
import { expect, userEvent, within } from "storybook/test";
import ConnectionsPager from "./ConnectionsPager";

function ConnectionsPagerHarness({
  total = 64,
  initialPage = 1,
  initialPageSize = 20,
  initialCustomMode = false,
}) {
  const [page, setPage] = useState(initialPage);
  const [pageSize, setPageSize] = useState(initialPageSize);
  const [customPageSizeMode, setCustomPageSizeMode] = useState(initialCustomMode);
  const [customPageSizeInput, setCustomPageSizeInput] = useState(String(initialPageSize));

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const clampedPage = Math.min(Math.max(1, page), totalPages);
  const start = total > 0 ? (clampedPage - 1) * pageSize + 1 : 0;
  const end = Math.min(clampedPage * pageSize, total);
  const connectionsPageSummary = `Showing ${start}-${end} of ${total} accounts`;

  const updatePageSize = (nextRaw) => {
    const parsed = Number(nextRaw);
    if (!Number.isFinite(parsed) || parsed < 1) return;
    const bounded = Math.min(500, Math.floor(parsed));
    setPageSize(bounded);
    setCustomPageSizeInput(String(bounded));
    setPage(1);
  };

  return (
    <ConnectionsPager
      connectionsPageSummary={connectionsPageSummary}
      customPageSizeMode={customPageSizeMode}
      pageSize={pageSize}
      setCustomPageSizeMode={setCustomPageSizeMode}
      updatePageSize={updatePageSize}
      customPageSizeInput={customPageSizeInput}
      setCustomPageSizeInput={setCustomPageSizeInput}
      pagination={{ page: clampedPage, pageSize, total, totalPages }}
      updatePage={setPage}
    />
  );
}

const meta = {
  title: "Production/usage/ConnectionsPager",
  component: ConnectionsPager,
  args: {
    total: 64,
    initialPage: 1,
    initialPageSize: 20,
    initialCustomMode: false,
  },
  render: (args) => <ConnectionsPagerHarness {...args} />,
  parameters: {
    layout: "padded",
    storyFixture: {
      scenario: "default",
      pathname: "/dashboard/usage",
      routes: {},
    },
  },
};

export default meta;

export const MultiPage = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText("Showing 1-20 of 64 accounts")).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Previous page" })).toBeDisabled();
    await userEvent.click(canvas.getByRole("button", { name: "Next page" }));
    await expect(await canvas.findByText("Showing 21-40 of 64 accounts")).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Previous page" })).toBeEnabled();
  },
};

export const MiddlePageWithGaps = {
  args: {
    total: 240,
    initialPage: 6,
    initialPageSize: 20,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText("Showing 101-120 of 240 accounts")).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Previous page" })).toBeEnabled();
    await expect(canvas.getByRole("button", { name: "Next page" })).toBeEnabled();
  },
};

export const CustomPageSizeMode = {
  args: {
    total: 140,
    initialPage: 1,
    initialPageSize: 35,
    initialCustomMode: true,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText("Showing 1-35 of 140 accounts")).toBeVisible();
    await expect(canvas.getByRole("spinbutton", { name: "Custom accounts per page" })).toHaveValue(35);
  },
};

export const SwitchToCustomPageSize = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const picker = await canvas.findByRole("combobox", { name: "Accounts per page" });
    await userEvent.click(picker);
    await userEvent.click(await within(document.body).findByRole("option", { name: "Custom" }));
    await expect(await canvas.findByRole("spinbutton", { name: "Custom accounts per page" })).toBeVisible();
  },
};
