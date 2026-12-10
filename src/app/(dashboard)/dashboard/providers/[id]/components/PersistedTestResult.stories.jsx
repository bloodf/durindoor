/**
 * Storybook CSF stories for PersistedTestResult covering passed result,
 * failed result, and null/empty guard rendering.
 */
import React from "react";
import { expect, within } from "storybook/test";
import PersistedTestResult from "./PersistedTestResult";

const meta = {
  title: "Production/providers/components/PersistedTestResult",
  component: PersistedTestResult,
  parameters: {
    layout: "padded",
    storyFixture: {
      scenario: "default",
      pathname: "/dashboard/providers/openai",
      params: { id: "openai" },
      routes: {},
    },
  },
  render: (args) => (
    <div className="rounded-dd border border-dd-border bg-dd-surface p-4 text-sm text-dd-text">
      <p className="mb-1 text-sm font-medium text-dd-text">Connection test status</p>
      <PersistedTestResult {...args} />
    </div>
  ),
};

export default meta;

export const Passed = {
  args: {
    result: {
      status: "success",
      message: "Connected and verified",
      testedAt: "2026-10-08T12:00:00Z",
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const status = canvas.getByTestId("persisted-test-result");
    await expect(status).toHaveAttribute("role", "status");
    await expect(status).toBeVisible();
    await expect(status).toHaveTextContent("Last test passed: Connected and verified");
    const timeEl = status.querySelector("time");
    await expect(timeEl).not.toBeNull();
    await expect(timeEl).toHaveAttribute("dateTime", "2026-10-08T12:00:00Z");
  },
};

export const Failed = {
  args: {
    result: {
      status: "failed",
      message: "Upstream returned HTTP 401",
      testedAt: "2026-10-08T12:15:00Z",
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const status = canvas.getByTestId("persisted-test-result");
    await expect(status).toBeVisible();
    await expect(status).toHaveTextContent("Last test failed: Upstream returned HTTP 401");
  },
};

export const EmptyGuard = {
  args: {
    result: null,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("Connection test status")).toBeVisible();
    await expect(canvas.queryByTestId("persisted-test-result")).toBeNull();
  },
};
