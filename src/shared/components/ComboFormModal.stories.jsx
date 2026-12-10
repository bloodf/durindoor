import React, { useState } from "react";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import ComboFormModal from "./ComboFormModal";

function ComboHarness({ combo = null, forcePrefix = "" }) {
  const [open, setOpen] = useState(true);
  const [saved, setSaved] = useState(null);
  const handleSave = fn(async (value) => setSaved(value));
  return (
    <>
      <ComboFormModal
        isOpen={open}
        combo={combo}
        forcePrefix={forcePrefix}
        activeProviders={[]}
        onClose={() => setOpen(false)}
        onSave={handleSave}
      />
      <output data-testid="result" className="sr-only">{saved ? JSON.stringify(saved) : "open"}</output>
    </>
  );
}

function makeStaleComboRoutes() {
  const initialModels = ["openai/gpt-5", "anthropic/claude-legacy"];
  const initialStale = [{ model: "anthropic/claude-legacy", step: 1 }];
  const initialPruned = [
    { model: "anthropic/claude-2", step: 2, reason: "Removed from upstream catalog", prunedAt: "2026-10-01T00:00:00Z" },
    { model: "openai/gpt-3.5-turbo", step: 3, reason: "Deprecated", prunedAt: "2026-10-02T00:00:00Z" },
  ];
  let models = [...initialModels];
  let prunedSteps = structuredClone(initialPruned);
  return {
    routes: {
      "GET /api/models/alias": { body: { aliases: { "openai/gpt-5": "GPT-5" } }, status: 200 },
      "GET /api/combos/combo-stale-1/stale-steps": () => ({
        body: { staleSteps: structuredClone(initialStale), prunedSteps: structuredClone(prunedSteps) },
        status: 200,
      }),
      "POST /api/combos/combo-stale-1/restore": async (request) => {
        const payload = await request.json();
        const toRestore = new Set(payload.models || []);
        for (const item of prunedSteps) {
          if (toRestore.has(item.model) && !models.includes(item.model)) models.push(item.model);
        }
        prunedSteps = prunedSteps.filter((item) => !toRestore.has(item.model));
        return { body: { combo: { id: "combo-stale-1", models: [...models], prunedSteps: structuredClone(prunedSteps) } }, status: 200 };
      },
    },
    reset: () => {
      models = [...initialModels];
      prunedSteps = structuredClone(initialPruned);
    },
  };
}

const staleComboFixture = makeStaleComboRoutes();

const meta = {
  title: "Production/shared-domain/ComboFormModal",
  component: ComboFormModal,
  beforeEach: () => {
    staleComboFixture.reset();
  },
  parameters: {
    layout: "centered",
    storyFixture: { scenario: "default", pathname: "/dashboard/combos", params: {}, routes: { "GET /api/models/alias": { body: { aliases: { "openai/gpt-5": "GPT-5" } }, status: 200 } } },
  },
};
export default meta;

export const Create = { render: () => <ComboHarness /> };

export const EditWithPriorityAndCapabilities = {
  render: () => (
    <ComboHarness
      forcePrefix="claude-"
      combo={{ name: "claude-reliable", models: ["openai/gpt-5", "anthropic/claude-sonnet"], capabilities: { vision: false, contextWindow: 128000 } }}
    />
  ),
  play: async ({ canvasElement }) => {
    const body = canvasElement.ownerDocument.body;
    const dialog = await within(body).findByRole("dialog", { name: "Edit Combo" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Move anthropic/claude-sonnet up" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await expect(within(body).getByTestId("result").textContent).toMatch(/"name":"claude-reliable"/);
  },
};

export const AliasFetchError = {
  render: () => <ComboHarness combo={{ name: "claude-x", models: ["anthropic/claude-sonnet"], capabilities: {} }} forcePrefix="claude-" />,
  parameters: {
    storyFixture: { scenario: "default", pathname: "/dashboard/combos", params: {}, routes: { "GET /api/models/alias": { body: { error: "registry offline" }, status: 503 } } },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement.ownerDocument.body);
    // Modal still renders fully; alias fetch is best-effort so no UI error, but a successful save still works.
    const dialog = await canvas.findByRole("dialog", { name: "Edit Combo" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await expect(canvas.getByTestId("result").textContent).toMatch(/"name":"claude-x"/);
  },
};

export const EditWithStalePrunedAndCustomPrompt = {
  render: () => (
    <ComboHarness
      forcePrefix="claude-"
      combo={{
        id: "combo-stale-1",
        name: "claude-production",
        models: ["openai/gpt-5", "anthropic/claude-legacy"],
        customPrompt: "Answer with concise verified steps only.",
        capabilities: { vision: true },
      }}
    />
  ),
  parameters: {
    storyFixture: { scenario: "default", pathname: "/dashboard/combos", params: {}, routes: staleComboFixture.routes },
  },
  play: async ({ canvasElement }) => {
    const body = canvasElement.ownerDocument.body;
    const dialog = await within(body).findByRole("dialog", { name: "Edit Combo" });
    const modal = within(dialog);
    const promptInput = modal.getByLabelText("Custom prompt");
    await expect(promptInput).toHaveValue("Answer with concise verified steps only.");
    await expect(
      modal.getByText("This combo uses its own prompt instead of the global combo prompts. Clear it to inherit the global prompts."),
    ).toBeVisible();
    await expect(await modal.findByText("Not in live catalog")).toBeVisible();
    await expect(await modal.findByRole("heading", { name: "Pruned steps" })).toBeVisible();
    await expect(modal.getByText("anthropic/claude-2")).toBeVisible();
    await userEvent.click(modal.getByRole("button", { name: "Restore anthropic/claude-2" }));
    await waitFor(() => expect(modal.queryByRole("button", { name: "Restore anthropic/claude-2" })).toBeNull());
    await expect(modal.getByText("anthropic/claude-2")).toBeVisible();
    await expect(modal.getByText("openai/gpt-3.5-turbo")).toBeVisible();
    await expect(modal.getByText("Not in live catalog")).toBeVisible();
  },
};
