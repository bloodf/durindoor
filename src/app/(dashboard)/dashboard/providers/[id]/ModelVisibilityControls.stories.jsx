/**
 * Storybook CSF stories for ModelVisibilityControls covering visible/combos-only/hidden
 * states, modality scope and search filtering, toggle/visibility updates, loading, and
 * load error with retry.
 */
import React from "react";
import { expect, userEvent, waitFor, within } from "storybook/test";
import ModelVisibilityControls from "./ModelVisibilityControls";

const DEFAULT_MODELS = [
  { id: "gpt-4.1" },
  { id: "gpt-4.1-mini" },
  { id: "o3-mini" },
];

const DEFAULT_CUSTOM_MODELS = [
  { id: "custom-vision-1", providerAlias: "openai" },
];

function makeInitialVisibility() {
  return {
    providerCombosOnly: false,
    records: {
      openai: {
        "gpt-4.1-mini": { visibilityMode: "combos_only" },
        "o3-mini": { visibilityMode: "hidden" },
      },
    },
  };
}

function makeStatefulRoutes() {
  let state = makeInitialVisibility();
  return {
    routes: {
      "GET /api/provider-models?provider=openai": () => ({
        body: structuredClone(state),
      }),
      "PATCH /api/provider-models?provider=openai": async (request) => {
        const payload = await request.json();
        const targetRecords = state.records.openai;
        for (const id of payload.modelIds || []) {
          const current = targetRecords[id] || {};
          if (payload.modality) {
            targetRecords[id] = {
              ...current,
              visibilityModalities: {
                ...(current.visibilityModalities || {}),
                [payload.modality]: payload.visibilityMode,
              },
            };
          } else {
            targetRecords[id] = {
              ...current,
              visibilityMode: payload.visibilityMode,
            };
          }
        }
        return { body: { success: true, records: structuredClone(state.records) } };
      },
      "PATCH /api/settings": async (request) => {
        const payload = await request.json();
        if (payload.combosOnlyProviderChange) {
          state.providerCombosOnly = payload.combosOnlyProviderChange.enabled === true;
        }
        return { body: { ok: true } };
      },
    },
    reset: () => {
      state = makeInitialVisibility();
    },
  };
}

/** Drive a visible select control in both native and V5 custom-combobox shells. */
async function chooseSelectOption(scope, accessibleName, value, label) {
  const control = scope.getByRole("combobox", { name: accessibleName });
  if (control.tagName === "SELECT") {
    await userEvent.selectOptions(control, value);
    return;
  }
  await userEvent.click(control);
  await userEvent.click(await within(document.body).findByRole("option", { name: label }));
}

const meta = {
  title: "Production/providers/ModelVisibilityControls",
  component: ModelVisibilityControls,
  args: {
    provider: "openai",
    models: DEFAULT_MODELS,
    customModels: DEFAULT_CUSTOM_MODELS,
  },
  parameters: {
    storyFixture: {
      scenario: "default",
      pathname: "/dashboard/providers/openai",
      routes: {
        "GET /api/provider-models?provider=openai": {
          body: makeInitialVisibility(),
        },
      },
    },
  },
};

export default meta;

export const VisibleAndHiddenStates = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole("heading", { name: "Model visibility" })).toBeVisible();
    await expect(await canvas.findByText("gpt-4.1")).toBeVisible();
    await expect(canvas.getByText("gpt-4.1-mini")).toBeVisible();
    await expect(canvas.getByText("o3-mini")).toBeVisible();
    await expect(canvas.getByText("custom-vision-1")).toBeVisible();
    await expect(canvas.getAllByText("Explicit override")).toHaveLength(2);
    await expect(canvas.getAllByText("Default visibility")).toHaveLength(2);
  },
};

export const SearchAndModalityFilter = {
  parameters: {
    storyFixture: {
      scenario: "default",
      pathname: "/dashboard/providers/openai",
      routes: {
        "GET /api/provider-models?provider=openai": {
          body: {
            providerCombosOnly: false,
            records: {
              openai: {
                "gpt-4.1": {
                  visibilityMode: "visible",
                  visibilityModalities: { image: "hidden" },
                },
                "o3-mini": { visibilityMode: "hidden" },
              },
            },
          },
        },
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText("o3-mini")).toBeVisible();
    await chooseSelectOption(canvas, "Visibility scope", "image", "Image");
    await userEvent.type(canvas.getByLabelText("Search models"), "gpt-4.1");
    await expect(canvas.getByText("gpt-4.1")).toBeVisible();
    await expect(canvas.getByText("gpt-4.1-mini")).toBeVisible();
    await expect(canvas.queryByText("o3-mini")).not.toBeInTheDocument();
  },
};

const toggleVisibilityFixture = makeStatefulRoutes();

export const ToggleVisibilityAndDefault = {
  beforeEach: () => {
    toggleVisibilityFixture.reset();
  },
  parameters: {
    storyFixture: {
      scenario: "default",
      pathname: "/dashboard/providers/openai",
      routes: toggleVisibilityFixture.routes,
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const defaultCheckbox = await canvas.findByRole("checkbox", { name: "Default this provider to combos only" });
    await userEvent.click(defaultCheckbox);
    await expect(await canvas.findByText("Provider default saved.")).toBeVisible();
    await waitFor(() => expect(defaultCheckbox).toBeChecked());
    await chooseSelectOption(canvas, "Visibility for gpt-4.1", "hidden", "Hidden");
    await expect(await canvas.findByText("Saved visibility for gpt-4.1.")).toBeVisible();
  },
};

export const Loading = {
  parameters: {
    storyFixture: {
      scenario: "default",
      pathname: "/dashboard/providers/openai",
      routes: {
        "GET /api/provider-models?provider=openai": () => new Promise(() => {}),
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole("status")).toHaveTextContent("Loading model visibility...");
  },
};

export const LoadError = {
  parameters: {
    storyFixture: {
      scenario: "default",
      pathname: "/dashboard/providers/openai",
      routes: {
        "GET /api/provider-models?provider=openai": {
          status: 503,
          body: { error: "Model visibility store unavailable" },
        },
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole("alert")).toHaveTextContent("Model visibility store unavailable");
    await expect(canvas.getByRole("button", { name: "Retry loading" })).toBeVisible();
  },
};
