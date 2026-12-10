/**
 * Storybook CSF stories for EntraSettingsPage covering loading, disabled/unconfigured,
 * enabled save interaction, principal re-provision success/failure, load error, and
 * damaged configuration states.
 */
import React from "react";
import { expect, userEvent, waitFor, within } from "storybook/test";
import EntraSettingsPage from "./page";

const VALID_TID = "11111111-2222-4333-8444-555555555555";
const VALID_OID = "44444444-5555-4666-8777-888888888888";
const VALID_CLIENT = "22222222-3333-4444-8555-666666666666";
const VALID_GROUP = "33333333-4444-4555-8666-777777777777";

function makeEnabledConfig() {
  return {
    enabled: true,
    tenantId: VALID_TID,
    audience: "api://durindoor-gateway",
    requiredScope: "access_as_user",
    allowedClientIds: [VALID_CLIENT],
    groupMappings: [{ groupId: VALID_GROUP, apiKeyId: "key-template-eng" }],
    configurationInvalid: false,
  };
}

function makeUnconfiguredConfig() {
  return {
    enabled: false,
    tenantId: null,
    audience: null,
    requiredScope: null,
    allowedClientIds: [],
    groupMappings: [],
    configurationInvalid: false,
  };
}

function makeStatefulSettingsRoutes(initialConfig) {
  let current = structuredClone(initialConfig);
  return {
    routes: {
      "GET /api/auth/entra-settings": () => ({ body: structuredClone(current) }),
      "PUT /api/auth/entra-settings": async (request) => {
        const payload = await request.json();
        current = {
          enabled: payload.enabled === true,
          tenantId: payload.tenantId ?? null,
          audience: payload.audience ?? null,
          requiredScope: payload.requiredScope ?? null,
          allowedClientIds: payload.allowedClientIds ?? [],
          groupMappings: payload.groupMappings ?? [],
          configurationInvalid: false,
        };
        return { body: structuredClone(current) };
      },
    },
    reset: () => {
      current = structuredClone(initialConfig);
    },
  };
}

const configuredSaveFixture = makeStatefulSettingsRoutes(makeEnabledConfig());
const reprovisionSuccessFixture = makeStatefulSettingsRoutes(makeEnabledConfig());
const reprovisionErrorFixture = makeStatefulSettingsRoutes(makeEnabledConfig());

const meta = {
  title: "Production/settings/EntraSettingsPage",
  component: EntraSettingsPage,
  parameters: {
    layout: "fullscreen",
    storyFixture: {
      scenario: "default",
      pathname: "/dashboard/settings/entra",
      routes: {
        "GET /api/auth/entra-settings": { body: makeUnconfiguredConfig() },
      },
    },
  },
};

export default meta;

export const Loading = {
  parameters: {
    storyFixture: {
      scenario: "default",
      pathname: "/dashboard/settings/entra",
      routes: {
        "GET /api/auth/entra-settings": () => new Promise(() => {}),
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole("heading", { name: "Entra ID inference" })).toBeVisible();
    await expect(canvas.getByText(/Loading/)).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Save settings" })).toBeDisabled();
  },
};

export const UnconfiguredDisabled = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole("heading", { name: "Entra ID inference" })).toBeVisible();
    const toggle = await canvas.findByRole("switch", { name: "Enable Entra ID authentication" });
    await waitFor(() => expect(toggle).toBeEnabled());
    await expect(toggle).not.toBeChecked();
    await expect(canvas.getByText("Save valid settings with Entra ID authentication enabled first.")).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Re-provision" })).toBeDisabled();
  },
};

export const ConfiguredAndSave = {
  beforeEach: () => {
    configuredSaveFixture.reset();
  },
  parameters: {
    storyFixture: {
      scenario: "default",
      pathname: "/dashboard/settings/entra",
      routes: configuredSaveFixture.routes,
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const toggle = await canvas.findByRole("switch", { name: "Enable Entra ID authentication" });
    await waitFor(() => expect(toggle).toBeChecked());
    const scopeInput = canvas.getByLabelText(/^Required scope\s*\*?$/);
    await userEvent.clear(scopeInput);
    await userEvent.type(scopeInput, "inference.read");
    await userEvent.click(canvas.getByRole("button", { name: "Save settings" }));
    await expect(await canvas.findByText("Entra settings saved.")).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Re-provision" })).toBeEnabled();
  },
};

export const ReprovisionSuccess = {
  beforeEach: () => {
    reprovisionSuccessFixture.reset();
  },
  parameters: {
    storyFixture: {
      scenario: "default",
      pathname: "/dashboard/settings/entra",
      routes: {
        ...reprovisionSuccessFixture.routes,
        "POST /api/auth/entra-settings/principals": {
          body: { apiKeyId: "key-person-01" },
        },
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const reprovisionBtn = await canvas.findByRole("button", { name: "Re-provision" });
    await waitFor(() => expect(reprovisionBtn).toBeEnabled());
    const tidInputs = canvas.getAllByLabelText(/^Directory \(tenant\) ID\s*\*?$/);
    await userEvent.type(tidInputs[1], VALID_TID);
    await userEvent.type(canvas.getByLabelText(/^Object ID\s*\*?$/), VALID_OID);
    await userEvent.click(reprovisionBtn);
    await expect(await canvas.findByText("Re-provisioned per-person key key-person-01.")).toBeVisible();
  },
};

export const ReprovisionError = {
  beforeEach: () => {
    reprovisionErrorFixture.reset();
  },
  parameters: {
    storyFixture: {
      scenario: "default",
      pathname: "/dashboard/settings/entra",
      routes: {
        ...reprovisionErrorFixture.routes,
        "POST /api/auth/entra-settings/principals": {
          status: 409,
          body: { error: "Re-provision refused", code: "ENTRA_BINDING_NOT_FOUND" },
        },
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const reprovisionBtn = await canvas.findByRole("button", { name: "Re-provision" });
    await waitFor(() => expect(reprovisionBtn).toBeEnabled());
    const tidInputs = canvas.getAllByLabelText(/^Directory \(tenant\) ID\s*\*?$/);
    await userEvent.type(tidInputs[1], VALID_TID);
    await userEvent.type(canvas.getByLabelText(/^Object ID\s*\*?$/), VALID_OID);
    await userEvent.click(reprovisionBtn);
    await expect(await canvas.findByText("Not re-provisioned: Re-provision refused (ENTRA_BINDING_NOT_FOUND)")).toBeVisible();
  },
};

export const LoadError = {
  parameters: {
    storyFixture: {
      scenario: "default",
      pathname: "/dashboard/settings/entra",
      routes: {
        "GET /api/auth/entra-settings": {
          status: 503,
          body: { error: "Entra settings unavailable" },
        },
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole("alert")).toHaveTextContent("Could not load Entra settings: Entra settings unavailable");
    await expect(canvas.getByRole("button", { name: "Save settings" })).toBeDisabled();
  },
};

export const DamagedConfiguration = {
  parameters: {
    storyFixture: {
      scenario: "default",
      pathname: "/dashboard/settings/entra",
      routes: {
        "GET /api/auth/entra-settings": {
          body: {
            ...makeUnconfiguredConfig(),
            configurationInvalid: true,
          },
        },
        "PUT /api/auth/entra-settings": {
          status: 400,
          body: { error: "Invalid tenant GUID", fields: ["tenantId"] },
        },
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText(/The stored configuration is invalid and is not shown/)).toBeVisible();
    const saveBtn = canvas.getByRole("button", { name: "Save settings" });
    await waitFor(() => expect(saveBtn).toBeEnabled());
    await userEvent.click(saveBtn);
    await expect(await canvas.findByText("Settings were not saved: Invalid tenant GUID")).toBeVisible();
    await expect(canvas.getByText("The server rejected this value.")).toBeVisible();
  },
};
