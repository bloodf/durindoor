import React from "react";
import { expect, userEvent, within } from "storybook/test";
import CheckinClient from "./CheckinClient";

const accounts = [
  { id: "storybook-checkin-codebuddy", provider: "codebuddy-intl", name: "Fixture CodeBuddy account", isActive: true },
  { id: "storybook-checkin-qoder", provider: "qoder", name: "Fixture Qoder account", isActive: true },
];
const stopped = { lifecycle: "stopped", config: { enabled: false, selections: [] } };
const fixture = (settings, connections = accounts) => ({ storyFixture: {
  scenario: "default",
  pathname: "/dashboard/checkin",
  routes: {
    "GET /api/checkin": settings,
    "GET /api/providers": { body: { connections } },
  },
} });

/** Actual private dashboard client with synthetic, read-only route fixtures.
 * No PATCH or POST is registered: settings, probes and claims are never sent.
 * Story registration and browser checks grant no source or runtime approval. */
const meta = {
  title: "Production/Pages/Checkin",
  component: CheckinClient,
  parameters: { layout: "fullscreen" },
  render: () => <CheckinClient />,
};
export default meta;

function expectActionsAbsent(canvas) {
  expect(canvas.queryByRole("button", { name: /^Probe\b/i })).not.toBeInTheDocument();
  expect(canvas.queryByRole("button", { name: /^Claim\b/i })).not.toBeInTheDocument();
}

export const Loading = {
  parameters: fixture(() => new Promise(() => {})),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(await canvas.findByText("Loading…")).toHaveAttribute("role", "status");
    expect(canvas.getByRole("checkbox", { name: "Enable check-in opt-in" })).toBeDisabled();
    expect(canvas.getByRole("button", { name: "Reload saved settings" })).toBeDisabled();
    expect(canvas.getByRole("button", { name: "Save settings" })).toBeDisabled();
    expectActionsAbsent(canvas);
  },
};

export const Populated = {
  parameters: fixture({ body: stopped }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(await canvas.findByText("Saved opt-in: disabled. Lifecycle: stopped.")).toBeVisible();
    expect(canvas.getByText("Provider check-in", { selector: "header h1" })).toBeInTheDocument();
    expect(canvas.getByRole("checkbox", { name: "Fixture CodeBuddy account (codebuddy-intl)" })).not.toBeChecked();
    expect(canvas.getByRole("checkbox", { name: "Fixture Qoder account (qoder)" })).not.toBeChecked();
    expect(canvas.getByRole("button", { name: "Save settings" })).toBeEnabled();
    expectActionsAbsent(canvas);
    // Focus traversal only. Never activate Save, Probe or Claim.
    canvas.getByRole("button", { name: "Reload saved settings" }).focus();
    await userEvent.tab();
    expect(canvas.getByRole("checkbox", { name: "Enable check-in opt-in" })).toHaveFocus();
    await userEvent.tab({ shift: true });
    expect(canvas.getByRole("button", { name: "Reload saved settings" })).toHaveFocus();
  },
};

export const Empty = {
  parameters: fixture({ body: stopped }, []),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const providers = await canvas.findByRole("link", { name: "Providers" });
    expect(providers).toBeVisible();
    expect(providers).toHaveAttribute("href", "/dashboard/providers");
    expect(providers.closest("p")).toHaveTextContent("No eligible accounts match. Add or enable a supported account in Providers, then reload.");
    expect(canvas.getByRole("button", { name: "Reload saved settings" })).toBeEnabled();
    expect(canvas.getByRole("button", { name: "Save settings" })).toBeEnabled();
    expectActionsAbsent(canvas);
  },
};

export const LoadError = {
  parameters: fixture({ status: 503, body: { error: "Fixture check-in unavailable" } }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(await canvas.findByRole("alert")).toHaveTextContent("Check-in unavailable. Reload before continuing.");
    expect(canvas.getByRole("button", { name: "Reload saved settings" })).toBeEnabled();
    expect(canvas.getByRole("checkbox", { name: "Enable check-in opt-in" })).toBeDisabled();
    expect(canvas.getByRole("button", { name: "Save settings" })).toBeDisabled();
    expectActionsAbsent(canvas);
  },
};
