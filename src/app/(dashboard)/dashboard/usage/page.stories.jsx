import React, { Suspense } from "react";
import { expect, within, waitFor } from "storybook/test";
import UsagePage from "./page.js";
import { usageFixture } from "@/shared/ui/v5/usage/fixtures.js";

// Hourly points for Today add up to the shared 6,000 tokens and $0.38.
const today = [
  [180, 0.01], [640, 0.05], [380, 0.02], [940, 0.05], [720, 0.03],
  [460, 0.04], [1140, 0.07], [900, 0.06], [640, 0.05],
].map(([tokens, cost], index) => ({
  label: `${String(4 + index).padStart(2, "0")}:00`, tokens, cost,
}));

const meta = {
  title: "Production/usage/Page",
  parameters: {
    layout: "padded",
    storyFixture: {
      ...usageFixture,
      routes: { ...usageFixture.routes, "GET /api/usage/chart": { body: today } },
    },
  },
};

export default meta;

export const Overview = {
  render: () => (
    <Suspense fallback={<div>Loading…</div>}>
      <UsagePage />
    </Suspense>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() => expect(canvas.getByText("Total requests")).toBeInTheDocument());
    await expect(canvas.getByText("Overview")).toBeVisible();
    await expect(await canvas.findByText("Gateway")).toBeVisible();
    await expect(await canvas.findByText("Review coding fallback")).toBeVisible();
    await expect(await canvas.findByText("Requests / minute")).toBeVisible();
    await expect(canvas.getByText("openai · gpt-5 · Primary")).toBeVisible();
    await expect(within(canvas.getByRole("region", { name: "Recorded provider health" })).getByRole("cell", { name: "OpenAI", exact: true })).toBeVisible();
  },
};
