/**
 * Storybook CSF stories for QuotaThresholds covering normal buffer saving,
 * warning thresholds, near-limit error feedback, and empty quotaWindows guard.
 */
import React, { useState } from "react";
import { expect, userEvent, within } from "storybook/test";
import QuotaThresholds from "./QuotaThresholds";

function makeThresholdFixture(connectionId, initialWindows, { failSave = false } = {}) {
  let windows = structuredClone(initialWindows);
  return {
    snapshot: () => structuredClone(windows),
    routes: {
      [`PUT /api/providers/${encodeURIComponent(connectionId)}/quota-threshold`]: async (request) => {
        if (failSave) {
          return { status: 500, body: { error: "Storage error" } };
        }
        const payload = await request.json();
        windows = windows.map((win) =>
          win.key === payload.dimensionKey
            ? { ...win, percent: payload.percent, effectivePercent: payload.percent ?? 15 }
            : win,
        );
        return { status: 200, body: { ok: true } };
      },
    },
    reset: () => {
      windows = structuredClone(initialWindows);
    },
  };
}

const normalWindows = [
  { key: "daily", percent: 10, effectivePercent: 10 },
  { key: "weekly", percent: null, effectivePercent: 15 },
];
const normalFixture = makeThresholdFixture("codex-normal", normalWindows);

const warningWindows = [
  { key: "five_hour", percent: 25, effectivePercent: 25 },
  { key: "weekly", percent: 30, effectivePercent: 30 },
];
const warningFixture = makeThresholdFixture("claude-warning", warningWindows);

const nearLimitWindows = [
  { key: "daily", percent: 90, effectivePercent: 90 },
];
const nearLimitFixture = makeThresholdFixture("codex-near-limit", nearLimitWindows, { failSave: true });

function QuotaThresholdsHarness({ provider, connectionId, fixture, initialWindows }) {
  const [windows, setWindows] = useState(() => structuredClone(initialWindows));
  return (
    <div className="rounded-dd border border-dd-border bg-dd-surface p-4 text-sm text-dd-text">
      <p className="mb-2 text-xs font-medium text-dd-text">{provider} quota buffers</p>
      <QuotaThresholds
        connection={{ id: connectionId, provider, quotaWindows: windows }}
        onSaved={async () => {
          if (fixture) setWindows(fixture.snapshot());
        }}
      />
    </div>
  );
}

const meta = {
  title: "Production/usage/QuotaThresholds",
  component: QuotaThresholds,
  beforeEach: () => {
    normalFixture.reset();
    warningFixture.reset();
    nearLimitFixture.reset();
  },
  parameters: {
    layout: "padded",
    storyFixture: {
      scenario: "default",
      pathname: "/dashboard/usage",
      routes: normalFixture.routes,
    },
  },
};

export default meta;

export const NormalThreshold = {
  render: () => (
    <QuotaThresholdsHarness
      provider="codex"
      connectionId="codex-normal"
      fixture={normalFixture}
      initialWindows={normalWindows}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("daily (effective 10%)")).toBeVisible();
    await expect(canvas.getByText("weekly (effective 15%)")).toBeVisible();
    const dailyInput = canvas.getByRole("spinbutton", { name: "codex daily quota buffer" });
    await userEvent.clear(dailyInput);
    await userEvent.type(dailyInput, "12");
    await userEvent.click(canvas.getByRole("button", { name: "Save codex daily quota buffer" }));
    await expect(await canvas.findByText("daily (effective 12%)")).toBeVisible();
    await expect(canvas.queryByRole("alert")).toBeNull();
  },
};

export const WarningThreshold = {
  parameters: {
    storyFixture: {
      scenario: "default",
      pathname: "/dashboard/usage",
      routes: warningFixture.routes,
    },
  },
  render: () => (
    <QuotaThresholdsHarness
      provider="claude"
      connectionId="claude-warning"
      fixture={warningFixture}
      initialWindows={warningWindows}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("five_hour (effective 25%)")).toBeVisible();
    await expect(canvas.getByText("weekly (effective 30%)")).toBeVisible();
    await expect(canvas.getByRole("spinbutton", { name: "claude five_hour quota buffer" })).toHaveValue(25);
    await expect(canvas.getByRole("spinbutton", { name: "claude weekly quota buffer" })).toHaveValue(30);
    await expect(canvas.getByRole("button", { name: "Save claude five_hour quota buffer" })).toBeEnabled();
    await expect(canvas.getByRole("button", { name: "Save claude weekly quota buffer" })).toBeEnabled();
  },
};

export const NearLimitThresholdError = {
  parameters: {
    storyFixture: {
      scenario: "default",
      pathname: "/dashboard/usage",
      routes: nearLimitFixture.routes,
    },
  },
  render: () => (
    <QuotaThresholdsHarness
      provider="codex"
      connectionId="codex-near-limit"
      fixture={nearLimitFixture}
      initialWindows={nearLimitWindows}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("daily (effective 90%)")).toBeVisible();
    await expect(canvas.getByRole("spinbutton", { name: "codex daily quota buffer" })).toHaveValue(90);
    await userEvent.click(canvas.getByRole("button", { name: "Save codex daily quota buffer" }));
    await expect(await canvas.findByRole("alert")).toHaveTextContent("Could not save quota buffer.");
  },
};

export const EmptyGuard = {
  render: () => (
    <QuotaThresholdsHarness
      provider="codex"
      connectionId="codex-empty"
      fixture={null}
      initialWindows={[]}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("codex quota buffers")).toBeVisible();
    await expect(canvas.queryByRole("spinbutton")).toBeNull();
  },
};
