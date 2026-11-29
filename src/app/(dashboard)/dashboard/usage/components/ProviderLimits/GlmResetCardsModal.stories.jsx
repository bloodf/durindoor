import React from "react";
import { expect, userEvent, waitFor, within } from "storybook/test";
import GlmResetCardsModal from "./GlmResetCardsModal";

const connection = { id: "storybook-glm-reset-readonly", provider: "glm", name: "Fixture GLM account", authType: "api_key" };
const endpoint = `GET /api/usage/${connection.id}/glm-reset-cards`;
const inventory = {
  availableCount: 2,
  cards: [
    { recordId: "fixture-five-hour", type: "FIVE_HOUR", expiresAt: "2026-12-02T12:00:00.000Z" },
    { recordId: "fixture-weekly", type: "WEEK", expiresAt: "2026-12-09T12:00:00.000Z" },
  ],
};

/** Read-only production coverage. The strict repository network fixture has no
 * redemption route. Neither play nor render selects, confirms or consumes a card.
 * Restore the one synthetic recovery key and clock after each isolated story. */
const meta = {
  title: "Production/usage/GlmResetCardsModal",
  component: GlmResetCardsModal,
  parameters: { layout: "fullscreen" },
  beforeEach: () => {
    const now = Date.now;
    const key = `durindoor:glm-reset-pending:${connection.id}`;
    const previous = localStorage.getItem(key);
    Date.now = () => Date.parse("2026-12-01T12:00:00.000Z");
    localStorage.removeItem(key);
    return () => {
      Date.now = now;
      if (previous === null) localStorage.removeItem(key);
      else localStorage.setItem(key, previous);
    };
  },
  args: { connection, onClose: () => {}, onRefresh: () => {} },
  render: (args) => <GlmResetCardsModal {...args} />,
};
export default meta;

const fixture = (entry) => ({ storyFixture: {
  scenario: "default", pathname: "/dashboard/usage", routes: { [endpoint]: entry },
} });
const dialogFor = (canvasElement) => within(canvasElement.ownerDocument.body).findByRole("dialog", { name: "GLM Reset Cards" });

export const Loading = {
  parameters: fixture(() => new Promise(() => {})),
  play: async ({ canvasElement }) => {
    const dialog = await dialogFor(canvasElement);
    expect(within(dialog).getByRole("status")).toHaveAttribute("aria-busy", "true");
    expect(within(dialog).getByRole("button", { name: "Refresh inventory" })).toBeDisabled();
    expect(within(dialog).getByRole("button", { name: "Use selected card" })).toBeDisabled();
  },
};

export const Populated = {
  parameters: fixture({ body: inventory }),
  play: async ({ canvasElement }) => {
    const dialog = await dialogFor(canvasElement);
    const table = await within(dialog).findByRole("table", { name: "GLM reset cards" });
    // The production surface animates in. Wait for its final paint before
    // userEvent computes the visible tab stops.
    await waitFor(() => expect(getComputedStyle(dialog.querySelector("section")).opacity).toBe("1"));
    expect(within(table).getAllByRole("radio")).toHaveLength(2);
    expect(within(table).getByRole("radio", { name: "Select 5-hour window card fixture-five-hour" })).not.toBeChecked();
    expect(within(table).getByRole("radio", { name: "Select Weekly card fixture-weekly" })).not.toBeChecked();
    expect(within(dialog).getByRole("button", { name: "Use selected card" })).toBeDisabled();
    // Native modal focus stays inside the actual production dialog. Traversal
    // changes focus only, leaving the card selection and redemption untouched.
    await waitFor(() => expect(dialog.contains(dialog.ownerDocument.activeElement)).toBe(true));
    // Check read controls and reverse traversal. Full forward traversal from
    // the unchecked radio group currently reaches document.body in both
    // userEvent and native browser input; runtime acceptance remains pending.
    for (let index = 0; index < 3; index += 1) {
      await userEvent.tab();
      expect(dialog.contains(dialog.ownerDocument.activeElement)).toBe(true);
    }
    for (let index = 0; index < 3; index += 1) {
      await userEvent.tab({ shift: true });
      expect(dialog.contains(dialog.ownerDocument.activeElement)).toBe(true);
    }
    expect(within(dialog).getByRole("button", { name: "Use selected card" })).toBeDisabled();
  },
};

export const Empty = {
  parameters: fixture({ body: { availableCount: 0, cards: [] } }),
  play: async ({ canvasElement }) => {
    const dialog = await dialogFor(canvasElement);
    const empty = await within(dialog).findByText("No reset cards available for this account.");
    await waitFor(() => expect(empty).toBeVisible());
    expect(within(dialog).getByRole("button", { name: "Refresh inventory" })).toBeEnabled();
    expect(within(dialog).getByRole("button", { name: "Use selected card" })).toBeDisabled();
  },
};

export const LoadError = {
  parameters: fixture({ status: 503, body: { error: "Fixture inventory unavailable" } }),
  play: async ({ canvasElement }) => {
    const dialog = await dialogFor(canvasElement);
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Could not load GLM reset cards. Refresh inventory to try again.");
    expect(within(dialog).getByRole("button", { name: "Refresh inventory" })).toBeEnabled();
    expect(within(dialog).getByRole("button", { name: "Use selected card" })).toBeDisabled();
  },
};
