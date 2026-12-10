/**
 * Storybook CSF stories for CodexProfileControls covering loaded profiles,
 * empty state, add profile modal, edit/save modal flow, delete confirmation
 * dialog, loading, and error states.
 */
import React from "react";
import { expect, userEvent, waitFor, within } from "storybook/test";
import CodexProfileControls from "./CodexProfileControls";

const SAMPLE_PROFILES = [
  {
    name: "fast",
    model: "openai/gpt-4.1-mini",
    command: "codex --profile fast",
    contextWindow: "256000",
  },
  {
    name: "deep-review",
    model: "anthropic/claude-opus-4-1",
    command: "codex --profile deep-review",
    contextWindow: null,
  },
];

function makeStatefulProfileRoutes(initial = SAMPLE_PROFILES) {
  let profiles = structuredClone(initial);
  return {
    routes: {
      "GET /api/cli-tools/codex-profiles": () => ({
        body: { profiles: structuredClone(profiles) },
      }),
      "POST /api/cli-tools/codex-profiles": async (request) => {
        const payload = await request.json();
        const saved = {
          name: payload.name,
          model: payload.model,
          command: `codex --profile ${payload.name}`,
          contextWindow: payload.contextWindow ?? null,
        };
        profiles = [...profiles.filter((item) => item.name !== saved.name), saved];
        return { body: { profile: saved } };
      },
      "DELETE /api/cli-tools/codex-profiles": async (request) => {
        const payload = await request.json();
        profiles = profiles.filter((item) => item.name !== payload.name);
        return { body: { ok: true } };
      },
    },
    reset: () => {
      profiles = structuredClone(initial);
    },
  };
}

const defaultProfileFixture = makeStatefulProfileRoutes();
const addProfileFixture = makeStatefulProfileRoutes([]);
const editProfileFixture = makeStatefulProfileRoutes();

const meta = {
  title: "Durin DS/Production Pages/cli-tools/CodexProfileControls",
  component: CodexProfileControls,
  beforeEach: () => {
    defaultProfileFixture.reset();
  },
  parameters: {
    storyFixture: {
      scenario: "default",
      pathname: "/dashboard/cli-tools/codex",
      routes: defaultProfileFixture.routes,
    },
  },
};

export default meta;

export const LoadedProfiles = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole("heading", { name: "Codex profiles" })).toBeVisible();
    await expect(await canvas.findByText("fast")).toBeVisible();
    await expect(canvas.getByText("deep-review")).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Edit profile fast" })).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Delete profile fast" })).toBeVisible();
  },
};

export const EmptyState = {
  parameters: {
    storyFixture: {
      scenario: "default",
      pathname: "/dashboard/cli-tools/codex",
      routes: {
        "GET /api/cli-tools/codex-profiles": { body: { profiles: [] } },
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText("No profiles yet. Add a profile to choose a model and context window.")).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Add profile" })).toBeEnabled();
  },
};

export const AddProfileModal = {
  beforeEach: () => {
    addProfileFixture.reset();
  },
  parameters: {
    storyFixture: {
      scenario: "default",
      pathname: "/dashboard/cli-tools/codex",
      routes: addProfileFixture.routes,
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const addButton = await canvas.findByRole("button", { name: "Add profile" });
    await waitFor(() => expect(addButton).toBeEnabled());
    await userEvent.click(addButton);
    const dialog = within(await within(document.body).findByRole("dialog", { name: "Add Codex profile" }));
    const nameInput = dialog.getByLabelText(/^Profile name\s*\*?$/);
    const modelInput = dialog.getByLabelText(/^Profile model\s*\*?$/);
    await userEvent.type(nameInput, "ci-runner");
    await userEvent.type(modelInput, "openai/o4-mini");
    await expect(nameInput).toHaveValue("ci-runner");
    await expect(modelInput).toHaveValue("openai/o4-mini");
    await expect(dialog.getByRole("button", { name: "Save profile" })).toBeEnabled();
  },
};

export const EditProfileModalAndSave = {
  beforeEach: () => {
    editProfileFixture.reset();
  },
  parameters: {
    storyFixture: {
      scenario: "default",
      pathname: "/dashboard/cli-tools/codex",
      routes: editProfileFixture.routes,
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole("button", { name: "Edit profile fast" }));
    const dialog = within(await within(document.body).findByRole("dialog", { name: "Edit Codex profile" }));
    const modelInput = dialog.getByLabelText(/^Profile model\s*\*?$/);
    await userEvent.clear(modelInput);
    await userEvent.type(modelInput, "openai/gpt-4.1");
    await userEvent.click(dialog.getByRole("button", { name: "Save profile" }));
    await expect(await canvas.findByText("Profile saved. Restart or reopen Codex manually to use the change.")).toBeVisible();
    await expect(await canvas.findByText("openai/gpt-4.1")).toBeVisible();
  },
};

export const DeleteConfirmDialog = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole("button", { name: "Delete profile fast" }));
    const dialog = within(await within(document.body).findByRole("dialog", { name: "Delete Codex profile?" }));
    await expect(dialog.getByText(/Delete fast\?/)).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Delete profile" })).toBeVisible();
  },
};

export const Loading = {
  parameters: {
    storyFixture: {
      scenario: "default",
      pathname: "/dashboard/cli-tools/codex",
      routes: {
        "GET /api/cli-tools/codex-profiles": () => new Promise(() => {}),
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole("status")).toHaveTextContent(/Loading profiles/);
    await expect(canvas.getByRole("button", { name: "Add profile" })).toBeDisabled();
  },
};

export const LoadError = {
  parameters: {
    storyFixture: {
      scenario: "default",
      pathname: "/dashboard/cli-tools/codex",
      routes: {
        "GET /api/cli-tools/codex-profiles": {
          status: 503,
          body: { error: "Could not read Codex config" },
        },
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole("alert")).toHaveTextContent("Could not read Codex config");
    await expect(canvas.getByRole("button", { name: "Retry profiles" })).toBeVisible();
  },
};
