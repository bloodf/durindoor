/**
 * Storybook CSF stories for ReauthDialog covering open password prompt,
 * MFA-required validation, and confirmation submission.
 */
import React, { useState } from "react";
import { expect, fn, userEvent, within } from "storybook/test";
import Button from "@/shared/ui/components/Button.jsx";
import ReauthDialog from "./ReauthDialog";

function ReauthDialogHarness({ initialOpen = true, mfaRequired = false, onFinish }) {
  const [open, setOpen] = useState(initialOpen);
  const [password, setPassword] = useState("");
  const [mfaCode, setMfaCode] = useState("");
  const [status, setStatus] = useState("Prompt awaiting confirmation.");

  const prompt = {
    open,
    password,
    setPassword,
    mfaCode,
    setMfaCode,
    mfaRequired,
    finish: (submittedPassword, submittedMfa) => {
      onFinish?.(submittedPassword, submittedMfa);
      setOpen(false);
      setStatus(submittedPassword === null ? "Prompt cancelled." : "Password confirmation submitted.");
    },
  };

  return (
    <div className="flex flex-col items-start gap-3 rounded-dd border border-dd-border bg-dd-surface p-4 text-sm text-dd-text">
      <p role="status">{status}</p>
      <Button variant="secondary" onClick={() => setOpen(true)}>Reopen prompt</Button>
      <ReauthDialog prompt={prompt} />
    </div>
  );
}

const meta = {
  title: "Production/shared/ReauthDialog",
  component: ReauthDialog,
  args: {
    initialOpen: true,
    mfaRequired: false,
    onFinish: fn(),
  },
  render: (args) => <ReauthDialogHarness {...args} />,
  parameters: {
    storyFixture: {
      scenario: "default",
      pathname: "/dashboard/endpoint",
      routes: {},
    },
  },
};

export default meta;

export const OpenPasswordPrompt = {
  play: async () => {
    const dialog = within(await within(document.body).findByRole("dialog", { name: "Confirm password" }));
    const confirmButton = dialog.getByRole("button", { name: "Confirm" });
    await expect(confirmButton).toBeDisabled();
    await expect(dialog.queryByLabelText("MFA code")).not.toBeInTheDocument();
    await userEvent.type(dialog.getByLabelText("Dashboard password"), "story-pass-123");
    await expect(confirmButton).toBeEnabled();
  },
};

export const OpenWithMfaRequired = {
  args: {
    mfaRequired: true,
  },
  play: async () => {
    const dialog = within(await within(document.body).findByRole("dialog", { name: "Confirm password" }));
    const confirmButton = dialog.getByRole("button", { name: "Confirm" });
    await userEvent.type(dialog.getByLabelText("Dashboard password"), "story-pass-123");
    await expect(confirmButton).toBeDisabled();
    const mfaInput = dialog.getByLabelText("MFA code");
    await userEvent.type(mfaInput, "   ");
    await expect(confirmButton).toBeDisabled();
    await userEvent.clear(mfaInput);
    await userEvent.type(mfaInput, "123456");
    await expect(confirmButton).toBeEnabled();
  },
};

export const ConfirmSubmission = {
  args: {
    mfaRequired: false,
    onFinish: fn(),
  },
  play: async ({ args, canvasElement }) => {
    const dialog = within(await within(document.body).findByRole("dialog", { name: "Confirm password" }));
    await userEvent.type(dialog.getByLabelText("Dashboard password"), "story-pass-123");
    await userEvent.click(dialog.getByRole("button", { name: "Confirm" }));
    await expect(args.onFinish).toHaveBeenCalledWith("story-pass-123", "");
    await expect(within(canvasElement).getByRole("status")).toHaveTextContent("Password confirmation submitted.");
  },
};
