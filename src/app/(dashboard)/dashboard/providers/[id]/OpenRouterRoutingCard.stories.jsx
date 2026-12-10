/**
 * Storybook CSF stories for OpenRouterRoutingCard covering loaded routing policy,
 * saving updated ZDR/precision preferences, and load/save error feedback.
 */
import React from "react";
import { expect, userEvent, waitFor, within } from "storybook/test";
import { useNotificationStore } from "@/store/notificationStore";
import OpenRouterRoutingCard from "./OpenRouterRoutingCard";

function makeRoutingFixture(initialRouting = {}, { putError = null, getError = null } = {}) {
  let routing = structuredClone(initialRouting);
  return {
    routes: {
      "GET /api/providers/openrouter/routing": () =>
        getError
          ? { status: getError.status, body: { error: getError.message } }
          : { status: 200, body: { routing: structuredClone(routing) } },
      "PUT /api/providers/openrouter/routing": async (request) => {
        if (putError) {
          return { status: putError.status, body: { error: putError.message } };
        }
        const payload = await request.json();
        routing = payload?.routing ? structuredClone(payload.routing) : {};
        return { status: 200, body: { routing: structuredClone(routing) } };
      },
    },
    reset: () => {
      routing = structuredClone(initialRouting);
      useNotificationStore.getState().clearAll();
    },
  };
}

const loadedFixture = makeRoutingFixture({
  zdr: true,
  allowImageWithoutZdr: true,
  allowVideoWithoutZdr: false,
  quantizations: ["fp16", "bf16", "fp32"],
});

const saveFixture = makeRoutingFixture({});
const loadErrorFixture = makeRoutingFixture({}, {
  getError: { status: 503, message: "Routing policy storage unavailable" },
});
const saveErrorFixture = makeRoutingFixture({}, {
  putError: { status: 500, message: "Could not persist routing policy" },
});

const meta = {
  title: "Production/providers/OpenRouterRoutingCard",
  component: OpenRouterRoutingCard,
  args: { providerId: "openrouter" },
  beforeEach: () => {
    loadedFixture.reset();
    saveFixture.reset();
  },
  parameters: {
    layout: "padded",
    storyFixture: {
      scenario: "default",
      pathname: "/dashboard/providers/openrouter",
      params: { id: "openrouter" },
      routes: loadedFixture.routes,
    },
  },
};

export default meta;

export const LoadedPolicy = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText("Active")).toBeVisible();
    await expect(canvas.getByText("ZDR exceptions")).toBeVisible();
    const toggleButton = canvas.getByRole("button", { name: /OpenRouter Routing Policy/i });
    await userEvent.click(toggleButton);
    await expect(toggleButton).toHaveAttribute("aria-expanded", "true");
    await expect(canvas.getByRole("switch", { name: "Require zero data retention (ZDR)" })).toBeChecked();
    await expect(canvas.getByRole("switch", { name: "Allow image generation without verified ZDR" })).toBeChecked();
    await expect(canvas.getByRole("switch", { name: "Allow video generation without ZDR" })).not.toBeChecked();
    await expect(canvas.getByLabelText("Precision filter")).toHaveValue("sixteenBit");
    await expect(canvas.getByText("Allowed formats: fp16, bf16, fp32.")).toBeVisible();
  },
};

export const SaveAndUpdatePreferences = {
  parameters: {
    storyFixture: {
      scenario: "default",
      pathname: "/dashboard/providers/openrouter",
      params: { id: "openrouter" },
      routes: saveFixture.routes,
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const toggleButton = await canvas.findByRole("button", { name: /OpenRouter Routing Policy/i });
    await userEvent.click(toggleButton);
    const zdrSwitch = await canvas.findByRole("switch", { name: "Require zero data retention (ZDR)" });
    await waitFor(() => expect(zdrSwitch).toBeEnabled());
    await userEvent.click(zdrSwitch);
    await expect(zdrSwitch).toBeChecked();
    const videoSwitch = await canvas.findByRole("switch", { name: "Allow video generation without ZDR" });
    await userEvent.click(videoSwitch);
    await expect(videoSwitch).toBeChecked();
    const precisionSelect = canvas.getByLabelText("Precision filter");
    await userEvent.selectOptions(precisionSelect, "eightBit");
    await expect(canvas.getByText("Allowed formats: int8, fp8, fp16, bf16, fp32.")).toBeVisible();
    await userEvent.selectOptions(precisionSelect, "custom");
    await expect(canvas.getByRole("checkbox", { name: /unknown \(unspecified precision\)/i })).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Save" }));
    await expect(await canvas.findByText("Active")).toBeVisible();
    await expect(canvas.getByText("ZDR exceptions")).toBeVisible();
    await expect(canvas.queryByRole("alert")).toBeNull();
  },
};

export const LoadError = {
  parameters: {
    storyFixture: {
      scenario: "default",
      pathname: "/dashboard/providers/openrouter",
      params: { id: "openrouter" },
      routes: loadErrorFixture.routes,
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole("alert")).toHaveTextContent("Routing policy storage unavailable");
  },
};

export const SaveError = {
  parameters: {
    storyFixture: {
      scenario: "default",
      pathname: "/dashboard/providers/openrouter",
      params: { id: "openrouter" },
      routes: saveErrorFixture.routes,
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole("button", { name: /OpenRouter Routing Policy/i }));
    const zdrSwitch = await canvas.findByRole("switch", { name: "Require zero data retention (ZDR)" });
    await waitFor(() => expect(zdrSwitch).toBeEnabled());
    await userEvent.click(zdrSwitch);
    await userEvent.click(canvas.getByRole("button", { name: "Save" }));
    await expect(await canvas.findByRole("alert")).toHaveTextContent("Could not persist routing policy");
  },
};
