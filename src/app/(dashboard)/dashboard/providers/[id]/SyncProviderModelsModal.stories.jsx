/**
 * Storybook CSF stories for SyncProviderModelsModal covering open/ready,
 * syncing/loading, successful sync save, discovery error, and save error states.
 */
import React from "react";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import SyncProviderModelsModal from "./SyncProviderModelsModal";

const DEFAULT_CONNECTIONS = [
  { id: "conn-openai-1", name: "Primary OpenAI" },
  { id: "conn-openai-2", name: "Backup OpenAI" },
];

const DISCOVERED_MODELS = [
  { id: "gpt-4.1", name: "GPT-4.1" },
  { id: "gpt-4.1-mini", name: "GPT-4.1 Mini" },
  { id: "o4-mini", name: "o4-mini" },
];

const meta = {
  title: "Production/providers/SyncProviderModelsModal",
  component: SyncProviderModelsModal,
  args: {
    connections: DEFAULT_CONNECTIONS,
    existingIds: ["gpt-4.1"],
    providerAlias: "openai",
    passthrough: false,
    onClose: fn(),
    onSaved: fn(),
  },
  parameters: {
    storyFixture: {
      scenario: "default",
      pathname: "/dashboard/providers/openai",
      routes: {
        "GET /api/providers/conn-openai-1/models": {
          body: { models: DISCOVERED_MODELS },
        },
        "POST /api/models/discovered": {
          body: { ok: true },
        },
      },
    },
  },
};

export default meta;

export const OpenReady = {
  play: async () => {
    const dialog = within(await within(document.body).findByRole("dialog", { name: "Sync upstream models" }));
    const existingCheckbox = await dialog.findByRole("checkbox", { name: "gpt-4.1 (added)" });
    await expect(existingCheckbox).toBeDisabled();
    const miniCheckbox = dialog.getByRole("checkbox", { name: "gpt-4.1-mini" });
    await userEvent.click(miniCheckbox);
    await expect(miniCheckbox).toBeChecked();
    await expect(dialog.getByText("1 selected")).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Add selected" })).toBeEnabled();
  },
};

export const SyncingLoading = {
  parameters: {
    storyFixture: {
      scenario: "default",
      pathname: "/dashboard/providers/openai",
      routes: {
        "GET /api/providers/conn-openai-1/models": () => new Promise(() => {}),
      },
    },
  },
  play: async () => {
    const dialog = within(await within(document.body).findByRole("dialog", { name: "Sync upstream models" }));
    await expect(await dialog.findByRole("status")).toHaveTextContent(/Loading models/);
    await expect(dialog.getByRole("button", { name: "Refresh models" })).toBeDisabled();
    await expect(dialog.getByRole("button", { name: "Add selected" })).toBeDisabled();
  },
};

export const SyncResult = {
  args: {
    existingIds: [],
    onClose: fn(),
    onSaved: fn(),
  },
  parameters: {
    storyFixture: {
      scenario: "default",
      pathname: "/dashboard/providers/openai",
      routes: {
        "GET /api/providers/conn-openai-1/models": {
          body: {
            models: [
              { id: "gpt-4.1-mini", name: "GPT-4.1 Mini" },
              { id: "o4-mini", name: "o4-mini" },
            ],
            warning: "2 models discovered from upstream.",
          },
        },
        "POST /api/models/discovered": {
          body: { ok: true, added: ["gpt-4.1-mini", "o4-mini"] },
        },
      },
    },
  },
  play: async ({ args }) => {
    const dialog = within(await within(document.body).findByRole("dialog", { name: "Sync upstream models" }));
    await expect(await dialog.findByText("2 models discovered from upstream.")).toBeVisible();
    await userEvent.click(dialog.getByRole("button", { name: "Select all" }));
    await expect(dialog.getByText("2 selected")).toBeVisible();
    await userEvent.click(dialog.getByRole("button", { name: "Add selected" }));
    await waitFor(() => expect(args.onSaved).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(args.onClose).toHaveBeenCalledTimes(1));
  },
};

export const DiscoveryError = {
  parameters: {
    storyFixture: {
      scenario: "default",
      pathname: "/dashboard/providers/openai",
      routes: {
        "GET /api/providers/conn-openai-1/models": {
          status: 502,
          body: { error: "Upstream catalog returned 502" },
        },
      },
    },
  },
  play: async () => {
    const dialog = within(await within(document.body).findByRole("dialog", { name: "Sync upstream models" }));
    await expect(await dialog.findByText("Upstream catalog returned 502")).toBeVisible();
    await expect(dialog.queryByText("No matching models.")).toBeNull();
    await expect(dialog.getByRole("button", { name: "Add selected" })).toBeDisabled();
  },
};

export const SaveError = {
  parameters: {
    storyFixture: {
      scenario: "default",
      pathname: "/dashboard/providers/openai",
      routes: {
        "GET /api/providers/conn-openai-1/models": {
          body: { models: DISCOVERED_MODELS },
        },
        "POST /api/models/discovered": {
          status: 500,
          body: { error: "Could not persist models" },
        },
      },
    },
  },
  play: async () => {
    const dialog = within(await within(document.body).findByRole("dialog", { name: "Sync upstream models" }));
    await userEvent.click(await dialog.findByRole("checkbox", { name: "gpt-4.1-mini" }));
    await userEvent.click(dialog.getByRole("button", { name: "Add selected" }));
    await expect(await dialog.findByText("Could not persist models. Your selection is kept; retry.")).toBeVisible();
    await expect(dialog.getByText("1 selected")).toBeVisible();
  },
};

export const NoConnections = {
  args: { connections: [] },
  play: async () => {
    const dialog = within(await within(document.body).findByRole("dialog", { name: "Sync upstream models" }));
    await expect(dialog.getByText("No active connections.")).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Add selected" })).toBeDisabled();
  },
};
