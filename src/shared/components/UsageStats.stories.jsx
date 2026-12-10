import React from "react";
import { expect, userEvent, waitFor, within } from "storybook/test";
import UsageStats from "./UsageStats.js";

const stats = {
  totalRequests: 12,
  byModel: {
    "gpt-4": { rawModel: "gpt-4", provider: "openai", requests: 10, promptTokens: 1200, completionTokens: 340, cachedTokens: 0, reasoningTokens: 0, cacheCreationTokens: 0, cost: 0.02, inputCost: 0.01, cachedCost: 0, cacheCreationCost: 0, outputCost: 0.01, reasoningCost: 0, lastUsed: "2026-01-01T00:00:00Z" },
  },
  byProvider: { openai: { requests: 10, promptTokens: 1200, completionTokens: 340, cachedTokens: 0, reasoningTokens: 0, cacheCreationTokens: 0, cost: 0.02 } },
  byAccount: {}, byApiKey: {}, byEndpoint: {}, pending: { byModel: {} }, activeRequests: [], activeSessions: [], recentRequests: [], errorProvider: "",
};

const apiKeyStats = {
  ...stats,
  byApiKey: {
    "team-key": { rawModel: "gpt-4", provider: "openai", keyName: "team-key", requests: 4, promptTokens: 400, completionTokens: 100, cachedTokens: 0, reasoningTokens: 0, cacheCreationTokens: 0, cost: 0.01, lastUsed: "2026-01-01T00:00:00Z" },
  },
};

const baseFixture = {
  scenario: "default",
  pathname: "/dashboard/usage",
  params: {},
  routes: {
    "GET /api/usage/stats": { body: stats, status: 200 },
    // The fixture serializes each event entry as the SSE `data` payload, and
    // UsageStats replaces its whole snapshot with that parsed object, so the
    // event must be the stats payload itself, not a { data } wrapper.
    "GET /api/usage/stream": { events: [stats] },
    "GET /api/providers": { body: { connections: [] }, status: 200 },
    "GET /api/provider-nodes": { body: { nodes: [] }, status: 200 },
    "GET /api/settings": { body: { disabledFreeProviders: [] }, status: 200 },
  },
};

const meta = { title: "Production/shared-analytics/UsageStats", component: UsageStats, parameters: { layout: "padded" } };
export default meta;

export const Default = {
  args: { hidePeriodSelector: false },
  parameters: { storyFixture: baseFixture },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() => expect(canvas.getByText("gpt-4")).toBeVisible());
    // UsageStats starts in model view; its provider column calls
    // providerBadge(), which renders a neutral badge when no request is pending.
    await expect(canvas.getByText("openai")).toBeVisible();
    await userEvent.click(canvas.getByRole("combobox", { name: /usage grouping/i }));
    await waitFor(() => expect(within(document.body).getByRole("listbox")).toBeVisible());
  }
};

export const ApiKeyGrouping = {
  args: { hidePeriodSelector: true },
  parameters: {
    storyFixture: {
      ...baseFixture,
      routes: {
        ...baseFixture.routes,
        "GET /api/usage/stats": { body: apiKeyStats, status: 200 },
        "GET /api/usage/stream": { events: [apiKeyStats] },
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole("combobox", { name: /usage grouping/i }));
    await userEvent.click(within(document.body).getByRole("option", { name: "Usage by API Key" }));
    await expect(canvas.findByText("team-key")).resolves.toBeVisible();
    expect(canvas.getByText("openai")).toBeVisible();
  },
};

export const CustomRange = {
  args: { period: "custom", customRange: { startDate: "2026-01-01", endDate: "2026-01-05" }, isCustomRange: true, hidePeriodSelector: true },
  parameters: { storyFixture: baseFixture },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() => expect(canvas.getByText(/Chart shows preset ranges only/i)).toBeVisible());
  },
};

export const FailedStats = {
  name: "Persistent loading",
  args: { hidePeriodSelector: true },
  parameters: {
    storyFixture: {
      ...baseFixture,
      routes: {
        ...baseFixture.routes,
        "GET /api/usage/stats": () => new Promise(() => {}),
        "GET /api/usage/stream": { body: stats, status: 200, events: [] },
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const spinners = await canvas.findAllByRole("status");
    expect(spinners).toHaveLength(4);
    for (const spinner of spinners) {
      await expect(spinner).toHaveTextContent("Loading usage statistics");
    }
  },
};

export const PeriodSwitchingStatus = {
  args: { hidePeriodSelector: false },
  parameters: {
    storyFixture: {
      ...baseFixture,
      routes: {
        ...baseFixture.routes,
        "GET /api/usage/stats?period=today": { body: stats, status: 200 },
        "GET /api/usage/stream?period=today": { events: [stats] },
        "GET /api/usage/stats?period=7d": () => new Promise(() => {}),
        "GET /api/usage/stream?period=7d": { events: [] },
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() => expect(canvas.getByText("gpt-4")).toBeVisible());
    const periodGroup = canvas.getByRole("radiogroup", { name: "Usage period" });
    await userEvent.click(within(periodGroup).getByRole("radio", { name: "7D" }));
    await expect(await canvas.findByText("Showing previous Today usage. Updating selected period…")).toBeVisible();
  },
};
