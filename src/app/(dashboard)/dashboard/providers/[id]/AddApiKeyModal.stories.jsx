import React from "react";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import Component from "./AddApiKeyModal";
export default { title: "Production/providers/AddApiKeyModal", component: Component, args: { isOpen: true, provider: "openai", providerName: "OpenAI", onSave: async () => {}, onClose: () => {} }, parameters: { storyFixture: { scenario: "default", pathname: "/dashboard/providers/openai", routes: {} } } };
export const Open = { play: async () => { await expect(await within(document.body).findByRole("dialog", { name: "Add OpenAI API Key" })).toBeVisible(); } };
export const Pending = {
  args: { onSave: () => new Promise(() => {}) },
  parameters: { storyFixture: { scenario: "default", pathname: "/dashboard/providers/openai", routes: { "POST /api/providers/validate": { body: { valid: true } } } } },
  play: async () => { const dialog = within(await within(document.body).findByRole("dialog")); await userEvent.type(dialog.getByLabelText("API Key"), "sk-example"); await userEvent.click(dialog.getByRole("button", { name: "Save" })); await expect(await dialog.findByRole("button", { name: "Saving..." })).toBeDisabled(); },
};
export const SaveError = { args: { error: "Could not save key" }, play: async () => { const dialog = within(await within(document.body).findByRole("dialog")); await waitFor(() => expect(dialog.getByText("Could not save key")).toBeVisible()); } };

// Azure deployment pool stories (#2744, upstream decolua/9router#5901) drive
// the real add form: the shared Azure fields, the shared save gate and the
// payload onSave really receives. Synthetic endpoint, organization and
// credential only — the story fixture answers the single validation route the
// modal posts to, so no provider is contacted.
const AZURE_ENDPOINT = "https://durindoor-story.openai.azure.com";
const AZURE_ORGANIZATION = "11111111-2222-3333-4444-555555555555";
const AZURE_KEY = "azure-story-key-0123456789";

const azureArgs = () => ({ provider: "azure", providerName: "Azure OpenAI", onSave: fn() });

const azureFixture = () => ({
  scenario: "default",
  pathname: "/dashboard/providers/azure",
  routes: { "POST /api/providers/validate": { body: { valid: true } } },
});

// The credential and organization every Azure draft has to carry.
async function fillAzureCredential(dialog) {
  await userEvent.type(dialog.getByLabelText("API Key"), AZURE_KEY);
  await userEvent.type(dialog.getByLabelText("Organization"), AZURE_ORGANIZATION);
}

/**
 * Fixed → pool switching on the real form. The fixed save trims the deployment
 * and sends an empty pool; the pool save normalizes the comma list (trimmed,
 * order preserved, duplicates dropped) while endpoint, API version,
 * organization, proxy selection and credential travel unchanged.
 */
export const AzureFixedToPoolSave = {
  args: azureArgs(),
  parameters: { storyFixture: azureFixture() },
  play: async ({ args }) => {
    const dialog = within(await within(document.body).findByRole("dialog", { name: "Add Azure OpenAI API Key" }));
    await expect(dialog.getByText("Azure OpenAI Configuration")).toBeVisible();
    await expect(dialog.getByLabelText("Deployment mode")).toHaveValue("fixed");
    await expect(dialog.getByLabelText("API Version")).toHaveValue("2024-10-01-preview");

    const name = dialog.getByLabelText("Name");
    await userEvent.clear(name);
    await userEvent.type(name, "Azure Pool Story");
    await fillAzureCredential(dialog);

    // Keyboard-only entry: focus the endpoint, then type without a pointer.
    const endpoint = dialog.getByLabelText("Azure Endpoint");
    endpoint.focus();
    await expect(endpoint).toHaveFocus();
    await userEvent.keyboard(AZURE_ENDPOINT);
    await expect(endpoint).toHaveValue(AZURE_ENDPOINT);

    await userEvent.type(dialog.getByLabelText("Deployment Name"), "  Fixed-Deployment  ");
    await userEvent.click(dialog.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(args.onSave).toHaveBeenCalledTimes(1));
    await expect(args.onSave).toHaveBeenNthCalledWith(1, expect.objectContaining({
      name: "Azure Pool Story",
      apiKey: AZURE_KEY,
      proxyPoolId: null,
      testStatus: "active",
      providerSpecificData: {
        azureEndpoint: AZURE_ENDPOINT,
        apiVersion: "2024-10-01-preview",
        organization: AZURE_ORGANIZATION,
        deploymentMode: "fixed",
        deployment: "Fixed-Deployment",
        enabledModels: [],
      },
    }));

    // Switching the mode swaps the deployment input for the pool list.
    await userEvent.selectOptions(dialog.getByLabelText("Deployment mode"), "pool");
    await expect(dialog.queryByLabelText("Deployment Name")).toBeNull();
    const pool = dialog.getByLabelText("Deployment names");
    await userEvent.type(pool, " Alpha, Beta, alpha , , Beta ");
    await expect(pool).toHaveValue(" Alpha, Beta, alpha , , Beta ");
    await waitFor(() => expect(dialog.getByRole("button", { name: "Save" })).toBeEnabled());
    await userEvent.click(dialog.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(args.onSave).toHaveBeenCalledTimes(2));
    await expect(args.onSave).toHaveBeenNthCalledWith(2, expect.objectContaining({
      name: "Azure Pool Story",
      apiKey: AZURE_KEY,
      proxyPoolId: null,
      providerSpecificData: {
        azureEndpoint: AZURE_ENDPOINT,
        apiVersion: "2024-10-01-preview",
        organization: AZURE_ORGANIZATION,
        deploymentMode: "pool",
        deployment: "Alpha",
        enabledModels: ["Alpha", "Beta", "alpha"],
      },
    }));
  },
};

/**
 * A draft that names no deployment cannot save: the fixed field and the pool
 * list both report the invalid state and keep the shared Save gate closed.
 */
export const AzureInvalidEmptyPoolDraft = {
  args: azureArgs(),
  parameters: { storyFixture: azureFixture() },
  play: async ({ args }) => {
    const dialog = within(await within(document.body).findByRole("dialog", { name: "Add Azure OpenAI API Key" }));
    await fillAzureCredential(dialog);
    await userEvent.type(dialog.getByLabelText("Azure Endpoint"), AZURE_ENDPOINT);

    // Whitespace is not a deployment name.
    const deployment = dialog.getByLabelText("Deployment Name");
    await userEvent.type(deployment, "   ");
    await expect(deployment).toHaveAttribute("aria-invalid", "true");
    await expect(dialog.getByText("Enter a deployment name.")).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Save" })).toBeDisabled();
    await expect(args.onSave).not.toHaveBeenCalled();

    // Nor is it a deployment pool.
    await userEvent.selectOptions(dialog.getByLabelText("Deployment mode"), "pool");
    const pool = dialog.getByLabelText("Deployment names");
    await userEvent.type(pool, " , , ");
    await expect(pool).toHaveAttribute("aria-invalid", "true");
    await expect(dialog.getByText("Enter at least one deployment name.")).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Save" })).toBeDisabled();
    await expect(args.onSave).not.toHaveBeenCalled();
  },
};

/**
 * A pending pool save blocks a second submit and disables the Azure fields.
 * The rejected save keeps the draft and announces the retry, and the retry
 * sends the same normalized pool.
 */
export const AzurePendingSaveRejectedRetry = {
  args: azureArgs(),
  parameters: { storyFixture: azureFixture() },
  play: async ({ args }) => {
    const dialog = within(await within(document.body).findByRole("dialog", { name: "Add Azure OpenAI API Key" }));
    await fillAzureCredential(dialog);
    await userEvent.type(dialog.getByLabelText("Azure Endpoint"), AZURE_ENDPOINT);
    await userEvent.selectOptions(dialog.getByLabelText("Deployment mode"), "pool");
    const pool = dialog.getByLabelText("Deployment names");
    await userEvent.type(pool, " Gamma, Delta, Gamma ");
    await expect(dialog.getByRole("button", { name: "Save" })).toBeEnabled();

    let rejectSave;
    args.onSave.mockImplementationOnce(() => new Promise((_resolve, reject) => { rejectSave = reject; }));
    await userEvent.click(dialog.getByRole("button", { name: "Save" }));
    await expect(await dialog.findByRole("button", { name: "Saving..." })).toBeDisabled();
    await expect(pool).toBeDisabled();
    await waitFor(() => expect(args.onSave).toHaveBeenCalledTimes(1));
    await expect(args.onSave).toHaveBeenCalledWith(expect.objectContaining({
      providerSpecificData: expect.objectContaining({
        deploymentMode: "pool",
        deployment: "Gamma",
        enabledModels: ["Gamma", "Delta"],
      }),
    }));

    // The rejected save keeps the draft and offers a retry.
    rejectSave(new Error("fixture save rejected"));
    await expect(await dialog.findByText("Could not save connection. Your changes are still here. Try again.")).toBeVisible();
    await expect(dialog.getByLabelText("Deployment names")).toHaveValue(" Gamma, Delta, Gamma ");
    await expect(dialog.getByLabelText("Azure Endpoint")).toHaveValue(AZURE_ENDPOINT);
    await expect(dialog.getByLabelText("Deployment mode")).toHaveValue("pool");
    await waitFor(() => expect(dialog.getByRole("button", { name: "Save" })).toBeEnabled());

    // The retry sends the same normalized pool.
    args.onSave.mockImplementationOnce(async () => {});
    await userEvent.click(dialog.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(args.onSave).toHaveBeenCalledTimes(2));
    await expect(args.onSave).toHaveBeenNthCalledWith(2, expect.objectContaining({
      providerSpecificData: expect.objectContaining({
        deploymentMode: "pool",
        deployment: "Gamma",
        enabledModels: ["Gamma", "Delta"],
      }),
    }));
    await expect(dialog.queryByText("Could not save connection. Your changes are still here. Try again.")).toBeNull();
  },
};
