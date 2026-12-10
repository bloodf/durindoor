/**
 * Storybook CSF stories for QuotaTable covering comfortable and compact
 * resetNode branches: standard reset countdown/timestamp, neverExpires, and
 * detailUrl without resetAt ("See details" link).
 */
import React from "react";
import { expect, within } from "storybook/test";
import QuotaTable from "./QuotaTable";

const ONE_HOUR_FROM_NOW = new Date(Date.now() + 3_600_000).toISOString();

const resetBranchQuotas = [
  {
    name: "5h window",
    used: 1200,
    total: 10000,
    remaining: 88,
    resetAt: ONE_HOUR_FROM_NOW,
    recurring: true,
  },
  {
    name: "Open-ended plan",
    used: 2500,
    total: 10000,
    remaining: 75,
    resetAt: null,
    neverExpires: true,
    recurring: false,
  },
  {
    name: "Add-on grant",
    used: 500,
    total: 5000,
    remaining: 90,
    resetAt: null,
    neverExpires: false,
    detailUrl: "https://provider.example.test/usage/addon",
    recurring: false,
  },
];

const meta = {
  title: "Production/usage/QuotaTable",
  component: QuotaTable,
  parameters: {
    layout: "padded",
    storyFixture: {
      scenario: "default",
      pathname: "/dashboard/usage",
      routes: {},
    },
  },
  render: (args) => (
    <div className="rounded-dd border border-dd-border bg-dd-surface p-4">
      <QuotaTable {...args} />
    </div>
  ),
};

export default meta;

export const ComfortableResetModes = {
  args: {
    quotas: resetBranchQuotas,
    compact: false,
    onHideQuota: () => {},
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("Never expires")).toBeVisible();
    const detailsLink = canvas.getByRole("link", { name: "Open usage details for Add-on grant" });
    await expect(detailsLink).toBeVisible();
    await expect(detailsLink).toHaveTextContent("See details");
    await expect(detailsLink).toHaveAttribute("href", "https://provider.example.test/usage/addon");
    const windowRow = canvas.getByText("5h window").closest("tr");
    await expect(within(windowRow).getByText(/^in /)).toBeVisible();
  },
};

export const CompactResetModes = {
  args: {
    quotas: resetBranchQuotas,
    compact: true,
    onHideQuota: () => {},
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("Never expires")).toBeVisible();
    const detailsLink = canvas.getByRole("link", { name: "Open usage details for Add-on grant" });
    await expect(detailsLink).toBeVisible();
    await expect(detailsLink).toHaveTextContent("See details");
  },
};
