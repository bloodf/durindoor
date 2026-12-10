/**
 * Storybook CSF stories for PasskeysCard covering collapsed entry state,
 * loaded passkey credentials, empty list, rename modal submission, mode change
 * reauthentication modal, and load error with retry.
 */
import React from "react";
import { expect, userEvent, waitFor, within } from "storybook/test";
import PasskeysCard from "./PasskeysCard.jsx";

const SAMPLE_PASSKEYS = [
  {
    id: "pk-1",
    name: "Work YubiKey",
    rpId: "localhost",
    deviceType: "singleDevice",
    backedUp: false,
    createdAt: "2026-09-01T10:00:00.000Z",
    lastUsedAt: "2026-09-04T15:30:00.000Z",
  },
  {
    id: "pk-2",
    name: "Laptop Touch ID",
    rpId: "localhost",
    deviceType: "multiDevice",
    backedUp: true,
    createdAt: "2026-09-02T12:00:00.000Z",
    lastUsedAt: null,
  },
];

function makeCredentialsPayload(passkeys = SAMPLE_PASSKEYS) {
  return {
    passkeyMode: "on",
    effectivePasskeyMode: "on",
    passkeyModeReason: null,
    maxPasskeys: 20,
    passkeys,
  };
}

function makeStatefulPasskeyRoutes() {
  let passkeys = structuredClone(SAMPLE_PASSKEYS);
  return {
    routes: {
      "GET /api/auth/passkey/credentials": () => ({
        body: makeCredentialsPayload(structuredClone(passkeys)),
      }),
      "PATCH /api/auth/passkey/credentials/pk-1": async (request) => {
        const payload = await request.json();
        passkeys = passkeys.map((item) => (item.id === "pk-1" ? { ...item, name: payload.name } : item));
        return { body: { success: true } };
      },
    },
    reset: () => {
      passkeys = structuredClone(SAMPLE_PASSKEYS);
    },
  };
}

const meta = {
  title: "Production/profile/PasskeysCard",
  component: PasskeysCard,
  args: {
    mfaEnabled: false,
  },
  parameters: {
    storyFixture: {
      scenario: "default",
      pathname: "/dashboard/profile",
      routes: {
        "GET /api/auth/passkey/credentials": {
          body: makeCredentialsPayload(),
        },
      },
    },
  },
};

export default meta;

export const Collapsed = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole("button", { name: "Manage passkeys" })).toBeVisible();
  },
};

export const LoadedWithPasskeys = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole("button", { name: "Manage passkeys" }));
    await expect(await canvas.findByText("Work YubiKey")).toBeVisible();
    await expect(canvas.getByText("Laptop Touch ID")).toBeVisible();
    await expect(canvas.getByText("2 / 20 passkeys")).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Add passkey" })).toBeEnabled();
    await expect(canvas.getByRole("button", { name: "Set mode on" })).toBeDisabled();
    await expect(canvas.getByRole("button", { name: "Set mode off" })).toBeEnabled();
    await expect(canvas.getByRole("button", { name: "Set mode only" })).toBeEnabled();
  },
};

export const EmptyPasskeys = {
  parameters: {
    storyFixture: {
      scenario: "default",
      pathname: "/dashboard/profile",
      routes: {
        "GET /api/auth/passkey/credentials": {
          body: makeCredentialsPayload([]),
        },
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole("button", { name: "Manage passkeys" }));
    await expect(await canvas.findByText("No passkeys yet. Add a passkey to sign in with your device.")).toBeVisible();
    await expect(canvas.getByText("0 / 20 passkeys")).toBeVisible();
  },
};

const renamePasskeyFixture = makeStatefulPasskeyRoutes();

export const RenamePasskeyModal = {
  beforeEach: () => {
    renamePasskeyFixture.reset();
  },
  parameters: {
    storyFixture: {
      scenario: "default",
      pathname: "/dashboard/profile",
      routes: renamePasskeyFixture.routes,
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole("button", { name: "Manage passkeys" }));
    await userEvent.click(await canvas.findByRole("button", { name: "Rename Work YubiKey" }));
    const dialog = within(await within(document.body).findByRole("dialog", { name: "Rename passkey" }));
    const nameInput = dialog.getByLabelText(/^Passkey name\s*\*?$/);
    await userEvent.clear(nameInput);
    await userEvent.type(nameInput, "Primary Security Key");
    await userEvent.click(dialog.getByRole("button", { name: "Confirm" }));
    await expect(await canvas.findByText("Passkeys updated.")).toBeVisible();
    await expect(await canvas.findByText("Primary Security Key")).toBeVisible();
  },
};

export const ModeChangeReauthModal = {
  args: {
    mfaEnabled: true,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole("button", { name: "Manage passkeys" }));
    await userEvent.click(await canvas.findByRole("button", { name: "Set mode only" }));
    const dialog = within(await within(document.body).findByRole("dialog", { name: "Set passkey mode only" }));
    const passwordInput = dialog.getByLabelText(/^Current password\s*\*?$/);
    const codeInput = dialog.getByLabelText(/^Authentication or backup code\s*\*?$/);
    await waitFor(() => expect(passwordInput).toBeVisible());
    await expect(passwordInput).toBeRequired();
    await expect(codeInput).toBeRequired();
  },
};

export const LoadError = {
  parameters: {
    storyFixture: {
      scenario: "default",
      pathname: "/dashboard/profile",
      routes: {
        "GET /api/auth/passkey/credentials": {
          status: 503,
          body: { error: "Passkey storage unavailable" },
        },
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole("button", { name: "Manage passkeys" }));
    await expect(await canvas.findByRole("alert")).toHaveTextContent("Passkey storage unavailable");
    await expect(canvas.getByText("Passkeys could not be loaded.")).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Retry" })).toBeVisible();
  },
};
