/**
 * Storybook CSF stories for TokenSaverPolicyFields covering inherited global
 * settings, custom override module toggles, and invalid saved policy alert.
 */
import React, { useState } from "react";
import { expect, userEvent, within } from "storybook/test";
import TokenSaverPolicyFields from "./TokenSaverPolicyFields";

function TokenSaverHarness({ initialValue = null, disabled = false }) {
  const [value, setValue] = useState(initialValue);
  return (
    <div className="rounded-dd border border-dd-border bg-dd-surface p-4">
      <TokenSaverPolicyFields value={value} onChange={setValue} disabled={disabled} />
    </div>
  );
}

const meta = {
  title: "Production/shared/TokenSaverPolicyFields",
  component: TokenSaverPolicyFields,
  args: {
    initialValue: null,
    disabled: false,
  },
  render: (args) => <TokenSaverHarness key={JSON.stringify(args.initialValue)} {...args} />,
  parameters: {
    layout: "padded",
    storyFixture: {
      scenario: "default",
      pathname: "/dashboard/endpoint",
      routes: {},
    },
  },
};

export default meta;

export const InheritedDefault = {
  args: { initialValue: null },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const overrideBox = canvas.getByRole("checkbox", { name: /Use custom token savers for this key/ });
    await expect(overrideBox).not.toBeChecked();
    await expect(canvas.getByRole("checkbox", { name: "Enable token savers for this key" })).toBeDisabled();
    for (const moduleName of ["RTK", "Headroom", "Caveman", "Ponytail"]) {
      await expect(canvas.getByRole("checkbox", { name: moduleName })).toBeDisabled();
    }
    await expect(canvas.getByText("This key follows global token saver settings.")).toBeVisible();
  },
};

export const OverrideModuleToggles = {
  args: { initialValue: null },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const overrideBox = canvas.getByRole("checkbox", { name: /Use custom token savers for this key/ });
    await userEvent.click(overrideBox);
    await expect(overrideBox).toBeChecked();
    const enableBox = canvas.getByRole("checkbox", { name: "Enable token savers for this key" });
    await expect(enableBox).toBeEnabled();
    await expect(enableBox).toBeChecked();
    for (const moduleName of ["RTK", "Headroom", "Caveman", "Ponytail"]) {
      const box = canvas.getByRole("checkbox", { name: moduleName });
      await expect(box).toBeEnabled();
      await expect(box).toBeChecked();
    }
    const cavemanBox = canvas.getByRole("checkbox", { name: "Caveman" });
    await userEvent.click(cavemanBox);
    await expect(cavemanBox).not.toBeChecked();
    await expect(
      canvas.getByText("These choices apply to this key even when a module is off globally."),
    ).toBeVisible();
  },
};

export const InvalidSavedPolicyAlert = {
  args: {
    initialValue: { overrideEnabled: true, enabled: "corrupt" },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("alert")).toHaveTextContent(
      "Saved token saver settings are invalid. Repair or clear them through the management API before editing.",
    );
    await expect(canvas.queryByRole("checkbox")).toBeNull();
  },
};
