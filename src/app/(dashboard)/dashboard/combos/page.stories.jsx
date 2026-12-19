import React from "react";

globalThis.React ??= React;

import { expect, userEvent, waitFor, within } from "storybook/test";

import { settleImages } from "../../../../../.storybook/settle-images.js";
import CombosPage from "./page.js";
import CombosError from "./error.js";

const meta = {
  title: "Production/Combos/CombosPage",
  component: CombosPage,
  parameters: { layout: "fullscreen" },
};

export default meta;

const baseCombos = [
  {
    id: "combo-prod-1",
    name: "production-fallback",
    models: ["openai/gpt-4o", "anthropic/claude-sonnet-4.5", "google/gemini-2.5-pro"],
    capabilities: null,
    allowedConnectionIds: [],
  },
  {
    id: "combo-prod-2",
    name: "round-robin-pool",
    models: ["openai/gpt-4.1", "openai/gpt-4o-mini"],
    capabilities: null,
    allowedConnectionIds: [],
  },
  {
    id: "combo-prod-3",
    name: "fusion-panel",
    models: ["anthropic/claude-sonnet-4.5", "google/gemini-2.5-pro", "openai/o3-mini"],
    capabilities: null,
    allowedConnectionIds: [],
  },
];
const fixtureCombosError = new Error("boom");
let loggedCombosErrorCount = 0;

const fixtureRoutes = (scenario) => {
  if (scenario === "empty") {
    return {
      "GET /api/usage/combos": { body: { rows: [], boundary: "Last seven days" } },
      "GET /api/combos": { body: { combos: [] } },
      "GET /api/providers": { body: { connections: [] } },
      "GET /api/settings": { body: {} },
      "GET /api/connection-groups": { body: { groups: [] } },
    };
  }
  return {
    "GET /api/usage/combos": { body: { rows: [], boundary: "Last seven days" } },
    "GET /api/combos": { body: { combos: baseCombos } },
    "GET /api/providers": {
      body: {
        connections: [
          { id: "conn-openai-1", name: "OpenAI prod", provider: "openai", status: "active" },
          { id: "conn-anthropic-1", name: "Anthropic team", provider: "anthropic", status: "active" },
        ],
      },
    },
    "GET /api/settings": { body: {} },
    "GET /api/connection-groups": {
      body: {
        groups: [
          { id: "grp-prod", name: "Production", connectionIds: ["conn-openai-1", "conn-anthropic-1"] },
        ],
      },
    },
  };
};

function CombosErrorResetHarness() {
  const [failed, setFailed] = React.useState(true);
  return failed
    ? <CombosError error={fixtureCombosError} reset={() => setFailed(false)} />
    : <main aria-label="Combos restored"><p>Combos restored</p></main>;
}

export const Default = {
  parameters: {
    storyFixture: {
      scenario: "default",
      pathname: "/dashboard/combos",
      routes: fixtureRoutes("default"),
    },
  },
  play: async () => {
    const canvas = within(document.body);
    const card = (await canvas.findByText("production-fallback")).closest(".group");
    await expect(card).toBeInTheDocument();
    await expect(within(card).getByText("openai/gpt-4o")).toBeVisible();
    await expect(within(card).getByLabelText("Strategy for production-fallback")).toBeVisible();
  },
};

export const Empty = {
  parameters: {
    storyFixture: {
      scenario: "default",
      pathname: "/dashboard/combos",
      routes: fixtureRoutes("empty"),
    },
  },
};

export const LoadFailure = {
  render: () => <CombosErrorResetHarness />,
  parameters: { layout: "fullscreen" },
  beforeEach: () => {
    const originalError = console.error;
    loggedCombosErrorCount = 0;
    console.error = (...args) => {
      if (args.length === 2 && args[0] === "Combos page error:" && args[1] === fixtureCombosError) {
        loggedCombosErrorCount += 1;
        return;
      }
      originalError(...args);
    };
    return () => {
      console.error = originalError;
    };
  },
  play: async () => {
    const canvas = within(document.body);
    await expect(canvas.getByText("Something went wrong")).toBeInTheDocument();
    await expect(canvas.getByRole("link", { name: "Back to Dashboard" })).toHaveAttribute(
      "href",
      "/dashboard"
    );
    await waitFor(() => expect(loggedCombosErrorCount).toBe(1));
    await userEvent.click(canvas.getByRole("button", { name: "Try again" }));
    await expect(canvas.getByRole("main", { name: "Combos restored" })).toHaveTextContent("Combos restored");
    await expect(canvas.queryByText("Something went wrong")).not.toBeInTheDocument();
    await expect(canvas.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
    await expect(canvas.queryByRole("link", { name: "Back to Dashboard" })).not.toBeInTheDocument();
  },
};

let deleteFlowCombos = structuredClone(baseCombos);
let deleteFlowSettings = { comboStrategies: { "round-robin-pool": { fallbackStrategy: "round-robin" } } };
export const DeleteFlow = {
  beforeEach: () => {
    deleteFlowCombos = structuredClone(baseCombos);
    deleteFlowSettings = { comboStrategies: { "round-robin-pool": { fallbackStrategy: "round-robin" } } };
  },
  parameters: {
    storyFixture: {
      scenario: "default",
      pathname: "/dashboard/combos",
      routes: {
        ...fixtureRoutes("default"),
        "GET /api/combos": () => ({ body: { combos: structuredClone(deleteFlowCombos) } }),
        "GET /api/settings": () => ({ body: structuredClone(deleteFlowSettings) }),
        "PATCH /api/settings": async (request) => {
          deleteFlowSettings = { ...deleteFlowSettings, ...await request.json() };
          return { body: structuredClone(deleteFlowSettings) };
        },
        "DELETE /api/combos/combo-prod-2": () => {
          deleteFlowCombos = deleteFlowCombos.filter((combo) => combo.id !== "combo-prod-2");
          return { body: { ok: true } };
        },
      },
    },
  },
  play: async () => {
    const canvas = within(document.body);
    const deleteButtons = await canvas.findAllByRole("button", { name: "Delete" });
    await userEvent.click(deleteButtons[1]);
    const dialog = await canvas.findByRole("dialog");
    await expect(within(dialog).getByText("Delete Combo")).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(canvas.queryByText("round-robin-pool")).not.toBeInTheDocument());
    expect(deleteFlowCombos.map((combo) => combo.id)).toEqual(["combo-prod-1", "combo-prod-3"]);
    expect(deleteFlowSettings.comboStrategies).not.toHaveProperty("round-robin-pool");
    expect(await canvas.findByText("production-fallback")).toBeVisible();
    expect(canvas.getByText("fusion-panel")).toBeVisible();
  },
};

export const CreateFlow = {
  parameters: {
    storyFixture: {
      scenario: "default",
      pathname: "/dashboard/combos",
      routes: {
        ...fixtureRoutes("default"),
        "GET /api/models/alias": { body: { aliases: {} } },
      },
    },
  },
  play: async () => {
    const canvas = within(document.body);
    await userEvent.click(await canvas.findByRole("button", { name: "Create Combo" }));
    const dialog = await canvas.findByRole("dialog");
    const nameInput = within(dialog).getByLabelText("Combo Name");
    await userEvent.type(nameInput, "demo-combo");
    await expect(nameInput).toHaveValue("demo-combo");
    await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(canvas.queryByRole("dialog")).not.toBeInTheDocument());
  },
};

export const EditFlow = {
  parameters: {
    storyFixture: {
      scenario: "default",
      pathname: "/dashboard/combos",
      routes: {
        ...fixtureRoutes("default"),
        "GET /api/models/alias": { body: { aliases: {} } },
        "PUT /api/combos/combo-prod-1": { body: { ok: true } },
      },
    },
  },
  play: async () => {
    const canvas = within(document.body);
    const comboCard = (await canvas.findByText("production-fallback")).closest(".group");
    await userEvent.click(within(comboCard).getByRole("button", { name: "Edit" }));
    const dialog = await canvas.findByRole("dialog");
    await Promise.all(dialog.getAnimations({ subtree: true }).filter((animation) => Number.isFinite(animation.effect?.getTiming?.().iterations)).map(({ finished }) => finished.catch(() => {})));
    await expect(within(dialog).getByText("Edit Combo")).toBeInTheDocument();
    await expect(within(dialog).getByDisplayValue("production-fallback")).toBeInTheDocument();
    const firstModel = within(dialog).getByText("openai/gpt-4o").closest(".group");
    await expect(within(firstModel).getByRole("button", { name: "Move up" })).toBeDisabled();
    await expect(within(dialog).getByText("anthropic/claude-sonnet-4.5")).toBeVisible();
    await expect(within(dialog).getByText("google/gemini-2.5-pro")).toBeVisible();
    const lastModel = within(dialog).getByText("google/gemini-2.5-pro").closest(".group");
    await expect(within(lastModel).getByRole("button", { name: "Move down" })).toBeDisabled();
  },
};

export const SaveFailure = {
  parameters: {
    storyFixture: {
      scenario: "default",
      pathname: "/dashboard/combos",
      routes: {
        ...fixtureRoutes("default"),
        "GET /api/models/alias": { body: { aliases: {} } },
        "POST /api/combos": { status: 400, body: { error: "Failed to save combo" } },
      },
    },
  },
  play: async () => {
    const canvas = within(document.body);
    await userEvent.click(await canvas.findByRole("button", { name: "Create Combo" }));
    const dialogElement = await canvas.findByRole("dialog");
    const dialog = within(dialogElement);
    await userEvent.type(dialog.getByLabelText("Combo Name"), "demo");
    await userEvent.click(dialog.getByRole("button", { name: "Create" }));
    const alert = await dialog.findByRole("alert");
    await expect(alert).toHaveTextContent("Failed to save combo");
    await expect(dialogElement).toBeInTheDocument();
  },
};

export const LoadFailureError = {
  parameters: {
    storyFixture: {
      scenario: "default",
      pathname: "/dashboard/combos",
      routes: {
        "GET /api/usage/combos": { body: { rows: [], boundary: "Last seven days" } },
        "GET /api/combos": { status: 500, body: { error: "Upstream broken" } },
        "GET /api/providers": { body: { connections: [] } },
        "GET /api/settings": { body: {} },
        "GET /api/connection-groups": { body: { groups: [] } },
        "GET /api/models/alias": { body: { aliases: {} } },
      },
    },
  },
  play: async () => {
    const canvas = within(document.body);
    const alert = await canvas.findByRole("alert");
    await expect(alert).toHaveTextContent("Upstream broken");
    await expect(canvas.getByRole("button", { name: "Retry" })).toBeInTheDocument();
    await userEvent.click(canvas.getByRole("button", { name: "Create Combo" }));
    const dialog = await canvas.findByRole("dialog");
    await Promise.all(dialog.getAnimations({ subtree: true }).filter((animation) => Number.isFinite(animation.effect?.getTiming?.().iterations)).map(({ finished }) => finished.catch(() => {})));
    await expect(within(dialog).getByRole("heading", { name: "Create Combo" })).toBeVisible();
    await expect(within(dialog).getByLabelText("Combo Name")).toBeVisible();
    await expect(within(dialog).getByText("No models added yet")).toBeVisible();
  },
};

const spacingParameters = {
  storyFixture: {
    scenario: "default",
    pathname: "/dashboard/combos",
    routes: {
      ...fixtureRoutes("default"),
      "GET /api/models/custom": { body: { models: [] } },
      "GET /api/models/disabled": { body: { disabled: {} } },
      "GET /api/models/alias": { body: { aliases: {} } },
    },
  },
};

const mobile390 = { name: "Mobile 390", styles: { width: "390px", height: "844px" } };
const desktop1280 = { name: "Desktop 1280", styles: { width: "1280px", height: "900px" } };

const assertSpacingModal = async () => {
  const canvas = within(document.body);
  await userEvent.click(await canvas.findByRole("button", { name: "Create Combo" }));
  const dialog = await canvas.findByRole("dialog", { name: "Create Combo" });
  const footer = dialog.querySelector("footer");
  await expect(footer).toBeInTheDocument();
  await waitFor(() => expect(within(footer).getByRole("button", { name: "Cancel" })).toBeVisible());
  await waitFor(() => expect(within(footer).getByRole("button", { name: "Create" })).toBeVisible());

  // Select an existing combo through the real picker: nested combos are valid members.
  await userEvent.click(within(dialog).getByRole("button", { name: "Add Model" }));
  const picker = await canvas.findByRole("dialog", { name: "Add Model to Combo" });
  const model = await within(picker).findByRole("button", { name: /^production-fallback(?:\s|$)/ });
  await userEvent.click(model);
  await expect(model).toHaveAttribute("aria-pressed", "true");
  // Closing the picker removes its provider logos; Firefox fails any still loading.
  await expect(await settleImages(picker)).toBeGreaterThan(0);
  await userEvent.click(within(picker).getByRole("button", { name: "Close", exact: true }));
  await waitFor(() => expect(picker).not.toBeInTheDocument());
  const drag = within(dialog).getByRole("button", { name: "Drag to reorder production-fallback" });
  const row = drag.parentElement;
  const nameInput = within(dialog).getByLabelText("Combo Name");
  const weight = within(row).getByRole("spinbutton", { name: "Weight" });
  await expect(drag).toBeVisible();
  await expect(weight).toBeVisible();

  // Pixel geometry catches the extra row inset without pinning Tailwind implementation.
  await waitFor(() => {
    const inputBox = nameInput.getBoundingClientRect();
    const rowBox = row.getBoundingClientRect();
    const dragBox = drag.getBoundingClientRect();
    const weightBox = weight.getBoundingClientRect();
    expect(rowBox.width).toBeGreaterThan(0);
    expect(Math.abs(rowBox.left - inputBox.left)).toBeLessThanOrEqual(1);
    expect(Math.abs(rowBox.right - inputBox.right)).toBeLessThanOrEqual(1);
    expect(Math.abs(dragBox.left - inputBox.left)).toBeLessThanOrEqual(1);
    expect(Math.abs(weightBox.width - 64)).toBeLessThanOrEqual(1);
    expect(rowBox.right).toBeLessThanOrEqual(window.innerWidth);
  });
};

export const CreateComboSpacing = {
  parameters: {
    ...spacingParameters,
    viewport: {
      defaultViewport: "desktop1280",
      viewports: { desktop1280 },
      options: { desktop1280 },
    },
  },
  globals: { viewport: { value: "desktop1280", isRotated: false } },
  play: assertSpacingModal,
};

export const CreateComboSpacingMobile = {
  parameters: {
    ...spacingParameters,
    viewport: {
      defaultViewport: "mobile390",
      viewports: { mobile390 },
      options: { mobile390 },
    },
  },
  globals: { viewport: { value: "mobile390", isRotated: false } },
  play: assertSpacingModal,
};

export const ConnectionUsage = {
  parameters: {
    storyFixture: {
      scenario: "default", pathname: "/dashboard/combos",
      routes: { ...fixtureRoutes("default"), "GET /api/usage/combos": { body: {
        boundary: "Last seven days",
        rows: [{ comboId: "combo-prod-1", comboName: "production-fallback", connectionId: "conn-openai-1", requests: 12, promptTokens: 1400, completionTokens: 2200, cost: 0.84 }],
      } } },
    },
  },
  play: async ({ canvasElement }) => {
    const connectionName = "OpenAI prod";
    const usageSection = () => canvasElement.querySelector('section[aria-labelledby="connection-usage-heading"]');
    const hasConnectionCell = () =>
      Array.from(usageSection()?.querySelectorAll("td") ?? []).some(
        (cell) => cell.textContent.trim() === connectionName,
      );

    // Usage rows and connection names load independently. Observe the canvas
    // so the wait also works if the usage section has yet to mount.
    if (!hasConnectionCell()) {
      const timeoutMs = 10_000;
      await new Promise((resolve, reject) => {
        const observer = new MutationObserver(() => {
          if (hasConnectionCell()) {
            observer.disconnect();
            clearTimeout(timer);
            resolve();
          }
        });
        const timer = setTimeout(() => {
          observer.disconnect();
          clearTimeout(timer);
          reject(new Error(`Connection usage did not show the "${connectionName}" cell within ${timeoutMs} ms`));
        }, timeoutMs);
        observer.observe(canvasElement, { childList: true, subtree: true, characterData: true });
      });
    }

    const usage = within(usageSection());
    await expect(usage.getByRole("heading", { name: "Connection usage" })).toBeVisible();
    await expect(usage.getByRole("cell", { name: connectionName, exact: true })).toBeVisible();
  },
};

const restrictedCombo = { ...baseCombos[0], allowedConnectionIds: ["conn-openai-1"] };
const allowListRoutes = {
  ...fixtureRoutes("default"),
  "GET /api/combos": { body: { combos: [restrictedCombo] } },
  "PUT /api/combos/combo-prod-1": { status: 503, body: { error: "Restriction rejected" } },
};
export const RetainedError = {
  parameters: { storyFixture: { pathname: "/dashboard/combos", routes: allowListRoutes } },
  play: async () => {
    const canvas = within(document.body);
    await userEvent.click(await canvas.findByRole("button", { name: "Details for production-fallback" }));
    await userEvent.click(await canvas.findByRole("button", { name: "Clear (unrestrict)" }));
    await expect(await canvas.findByRole("alert")).toHaveTextContent("Restriction rejected");
    await expect(canvas.getByText(/Your change is retained/)).toBeVisible();
  },
};
export const RejectedClearAndRetry = {
  ...RetainedError,
  play: async () => {
    await RetainedError.play();
    await userEvent.click(within(document.body).getByRole("button", { name: "Retry" }));
    await expect(await within(document.body).findByRole("alert")).toHaveTextContent("Restriction rejected");
  },
};
export const Retry = LoadFailureError;
