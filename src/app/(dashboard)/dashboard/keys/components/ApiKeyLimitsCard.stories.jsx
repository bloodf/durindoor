import React from "react";
import { expect, within } from "storybook/test";
import ApiKeyLimitsCard from "./ApiKeyLimitsCard";

const key = { id: "key-1", name: "Production key" };
const routes = {
  "GET /api/keys": { body: { keys: [key] } },
  "GET /api/keys/usage": { body: { usage: { "key-1": {
    rpm: { used: 19, limit: 20 },
    tpm: { used: 1200, limit: 5000 },
    limits: [{ field: "monthlyBudget", label: "Monthly cost", used: 0.00499, limit: 0.005, money: true }],
  } } } },
};

const meta = {
  title: "Production/keys/ApiKeyLimitsCard",
  component: ApiKeyLimitsCard,
  parameters: { storyFixture: { scenario: "default", pathname: "/dashboard/keys", routes } },
};

export default meta;

export const ConfiguredLimits = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText("API key limits")).toBeVisible();
    await expect(await canvas.findByText("Requests / minute")).toBeVisible();
    await expect(canvas.getByRole("cell", { name: "19 / 20" })).toBeVisible();
    await expect(canvas.getByRole("cell", { name: "$0.00499 / $0.0050" })).toBeVisible();
    await expect(canvas.getByText("<100%")).toBeVisible();
    await expect(canvas.getByText("<$0.0001")).toBeVisible();
    await expect(canvas.queryByText("Exhausted")).not.toBeInTheDocument();
    const limits = canvas.getByRole("region", { name: "API key limits for Production key" });
    await expect(limits.scrollWidth).toBeLessThanOrEqual(limits.clientWidth + 1);
  },
};

export const NoConfiguredLimits = {
  // Null clears meta-level objects during Storybook's recursive parameter merge.
  parameters: { storyFixture: { scenario: "empty", pathname: "/dashboard/keys", routes: { ...routes, "GET /api/keys/usage": { body: { usage: { "key-1": { rpm: null, tpm: null, limits: [] } } } } } } },
  play: async ({ canvasElement }) => {
    await expect(await within(canvasElement).findByText("No limits set. Edit them on the Keys page.")).toBeVisible();
  },
};
