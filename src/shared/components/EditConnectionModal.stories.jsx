import React, { useRef, useState } from "react";
import { expect, userEvent, waitFor, within } from "storybook/test";

import EditConnectionModal from "./EditConnectionModal.js";

export default {
  title: "Production/shared-config/EditConnectionModal",
  component: EditConnectionModal,
  parameters: {
    layout: "fullscreen",
    storyFixture: {
      scenario: "default",
      pathname: "/dashboard/providers",
      routes: {
        "POST /api/providers/validate": async (request) => {
          const body = await request.json().catch(() => ({}));
          const valid = Boolean(body && body.apiKey && body.apiKey.length > 3);
          return { body: { valid, error: valid ? null : "Key rejected" }, status: 200 };
        },
        "POST /api/providers/provider-1/test": async () => ({ body: { valid: true }, status: 200 }),
        "POST /api/providers/provider-2/test": async () => ({ body: { valid: false, error: "Auth failed" }, status: 200 }),
      },
    },
  },
  argTypes: {
    isOpen: { control: "boolean" },
    connection: { control: "object" },
  },
};

const baseConnection = {
  id: "provider-1",
  name: "Production Key",
  email: null,
  priority: 1,
  authType: "apikey",
  provider: "openai",
  providerSpecificData: {},
};

// Azure deployment-pool fixture (#2744). Every value is synthetic: the stored
// key never reaches the browser, so the edit form only ever sees this metadata.
const azureEndpoint = "https://example.openai.azure.com";
const azureApiVersion = "2024-10-01-preview";
const azureOrganization = "11111111-1111-1111-1111-111111111111";
const azurePoolConnection = {
  ...baseConnection,
  name: "Azure Pool",
  provider: "azure",
  providerSpecificData: {
    azureEndpoint,
    apiVersion: azureApiVersion,
    organization: azureOrganization,
    deploymentMode: "pool",
    deployment: "Pool-A",
    enabledModels: ["Pool-A", "Pool-B"],
    proxyUrl: "http://proxy.invalid",
    unrelated: { keep: true },
  },
};

/**
 * Azure edit harness.
 *
 * The captured onSave payload is the only persistence: the harness writes it
 * back into the connection row the way the provider API merges it, so the
 * modal reopens from saved metadata instead of an invented fixture.
 *
 * `outcome` plays back the server answer:
 * - "accept" persists the payload (the normal path),
 * - "pending" never settles, so the save stays in flight,
 * - "fail-first" rejects the first attempt and accepts the retry.
 */
function AzureEditHarness({ connection: initialConnection, outcome = "accept" }) {
  const [connection, setConnection] = useState(initialConnection);
  const [saved, setSaved] = useState(null);
  const [attempts, setAttempts] = useState(0);
  const attemptCount = useRef(0);
  const handleSave = async (updates) => {
    attemptCount.current += 1;
    setAttempts(attemptCount.current);
    if (outcome === "pending") return new Promise(() => {});
    if (outcome === "fail-first" && attemptCount.current === 1) throw new Error("Save failed");
    setSaved(updates);
    setConnection((current) => ({
      ...current,
      ...updates,
      providerSpecificData: { ...current.providerSpecificData, ...updates.providerSpecificData },
    }));
  };
  return (
    <>
      <EditConnectionModal isOpen connection={connection} onClose={() => {}} onSave={handleSave} />
      <output data-testid="azure-edit-result" className="sr-only">{JSON.stringify({ attempts, payload: saved })}</output>
    </>
  );
}

/** Read the harness state: the save attempts and the captured payload. */
const readResult = (scope) => JSON.parse(scope.getByTestId("azure-edit-result").textContent);

/** Wait for a save to land and return the payload the real form submitted. */
async function savedPayload(scope) {
  await waitFor(() => expect(readResult(scope).payload).not.toBeNull());
  return readResult(scope).payload;
}

/**
 * The deployment mode control is a native select in the default shell and the
 * V5 native-select adapter's listbox in the V5 review shell. Both are the
 * production control, so the play drives whichever one is rendered.
 */
async function setDeploymentMode(scope, mode) {
  const control = scope.getByRole("combobox", { name: "Deployment mode" });
  if (control.tagName === "SELECT") {
    await userEvent.selectOptions(control, mode);
    return;
  }
  await userEvent.click(control);
  const label = mode === "pool" ? "Deployment pool" : "Fixed deployment";
  await userEvent.click(await within(document.body).findByRole("option", { name: label }));
}

export const ApiKeyOpenAI = {
  args: {
    isOpen: true,
    connection: { ...baseConnection, provider: "openai", name: "OpenAI Production" },
    onClose: () => {},
    onSave: (updates) => { /* eslint-disable-next-line no-console */ console.log("save", updates); },
  },
  render: (args) => <EditConnectionModal {...args} />,
  play: async () => {
    const dialog = await within(document.body).findByRole("dialog", { name: "Edit Connection" });
    await expect(dialog).toBeInTheDocument();
    const apiKeyField = within(dialog).getByLabelText("API Key");
    await userEvent.type(apiKeyField, "sk-validkey");
    const check = within(dialog).getByRole("button", { name: "Check" });
    await userEvent.click(check);
  },
};

export const OAuthAccount = {
  args: {
    isOpen: true,
    connection: { ...baseConnection, authType: "oauth", email: "[email protected]", name: "Claude Max" },
    onClose: () => {},
    onSave: (updates) => { /* eslint-disable-next-line no-console */ console.log("save", updates); },
  },
  render: (args) => <EditConnectionModal {...args} />,
  play: async () => {
    const dialog = await within(document.body).findByRole("dialog", { name: "Edit Connection" });
    await expect(within(dialog).getByText("[email protected]")).toBeInTheDocument();
    await expect(within(dialog).queryByLabelText("API Key")).toBeNull();
  },
};

export const AzurePanel = {
  args: {
    isOpen: true,
    connection: {
      ...baseConnection,
      provider: "azure",
      name: "Azure OpenAI",
      providerSpecificData: {
        azureEndpoint: "https://example.openai.azure.com",
        apiVersion: "2024-10-01-preview",
        deployment: "gpt-4",
        organization: "11111111-1111-1111-1111-111111111111",
      },
    },
    onClose: () => {},
    onSave: (updates) => { /* eslint-disable-next-line no-console */ console.log("save", updates); },
  },
  render: (args) => <EditConnectionModal {...args} />,
  play: async () => {
    const dialog = await within(document.body).findByRole("dialog", { name: "Edit Connection" });
    await expect(within(dialog).getByText("Azure OpenAI Configuration")).toBeInTheDocument();
    await userEvent.clear(within(dialog).getByLabelText("Deployment Name"));
  },
};

export const GooglePsePanel = {
  args: {
    isOpen: true,
    connection: { ...baseConnection, provider: "google-pse", name: "Google PSE" },
    onClose: () => {},
    onSave: (updates) => { /* eslint-disable-next-line no-console */ console.log("save", updates); },
  },
  render: (args) => <EditConnectionModal {...args} />,
  play: async () => {
    const dialog = await within(document.body).findByRole("dialog", { name: "Edit Connection" });
    await expect(within(dialog).getByText("Google Programmable Search")).toBeInTheDocument();
    const cx = within(dialog).getByLabelText("Search Engine ID (cx)");
    await userEvent.type(cx, "0123456789:abcdef");
  },
};

export const CodexFingerprintPanel = {
  args: {
    isOpen: true,
    connection: { ...baseConnection, authType: "oauth", provider: "codex", name: "Codex OAuth", providerSpecificData: { codexFingerprintMode: "device" } },
    onClose: () => {},
    onSave: (updates) => { /* eslint-disable-next-line no-console */ console.log("save", updates); },
  },
  render: (args) => <EditConnectionModal {...args} />,
  play: async () => {
    const dialog = await within(document.body).findByRole("dialog", { name: "Edit Connection" });
    const trigger = within(dialog).getByRole("combobox", { name: "OAuth fingerprint mode" });
    await userEvent.click(trigger);
    await userEvent.keyboard("{Escape}");
  },
};

export const CloudflareAccountIdPanel = {
  args: {
    isOpen: true,
    connection: { ...baseConnection, provider: "cloudflare-ai", name: "Cloudflare Workers AI" },
    onClose: () => {},
    onSave: (updates) => { /* eslint-disable-next-line no-console */ console.log("save", updates); },
  },
  render: (args) => <EditConnectionModal {...args} />,
  play: async () => {
    const dialog = await within(document.body).findByRole("dialog", { name: "Edit Connection" });
    await expect(within(dialog).getByText("Cloudflare Workers AI")).toBeInTheDocument();
  },
};

export const SnowflakeAccountIdPanel = {
  args: {
    isOpen: true,
    connection: { ...baseConnection, provider: "snowflake", name: "Snowflake" },
    onClose: () => {},
    onSave: (updates) => { /* eslint-disable-next-line no-console */ console.log("save", updates); },
  },
  render: (args) => <EditConnectionModal {...args} />,
  play: async () => {
    const dialog = await within(document.body).findByRole("dialog", { name: "Edit Connection" });
    await expect(within(dialog).getByText("Snowflake Cortex")).toBeInTheDocument();
  },
};

export const OpenAIResponsesStore = {
  args: {
    isOpen: true,
    connection: { ...baseConnection, provider: "openai-compatible-responses-chat-1", name: "Compatible Responses" },
    onClose: () => {},
    onSave: (updates) => { /* eslint-disable-next-line no-console */ console.log("save", updates); },
  },
  render: (args) => <EditConnectionModal {...args} />,
  play: async () => {
    const dialog = await within(document.body).findByRole("dialog", { name: "Edit Connection" });
    const toggle = within(dialog).getByRole("switch", { name: "OpenAI Responses store" });
    await userEvent.click(toggle);
    await expect(toggle).toHaveAttribute("aria-checked", "true");
  },
};

export const RegionPickerXiaomi = {
  args: {
    isOpen: true,
    connection: { ...baseConnection, provider: "xiaomi-tokenplan", name: "Xiaomi", providerSpecificData: { region: "cn" } },
    onClose: () => {},
    onSave: (updates) => { /* eslint-disable-next-line no-console */ console.log("save", updates); },
  },
  render: (args) => <EditConnectionModal {...args} />,
  play: async () => {
    const dialog = await within(document.body).findByRole("dialog", { name: "Edit Connection" });
    await expect(within(dialog).getByRole("combobox", { name: "Region" })).toBeInTheDocument();
  },
};

export const TestFailureBadge = {
  args: {
    isOpen: true,
    connection: { ...baseConnection, id: "provider-2", provider: "anthropic", name: "Anthropic" },
    onClose: () => {},
    onSave: (updates) => { /* eslint-disable-next-line no-console */ console.log("save", updates); },
  },
  render: (args) => <EditConnectionModal {...args} />,
  parameters: {
    storyFixture: {
      scenario: "default",
      pathname: "/dashboard/providers",
      routes: {
        "POST /api/providers/provider-2/test": async () => ({ body: { valid: false, error: "Auth failed" }, status: 200 }),
      },
    },
  },
  play: async () => {
    const dialog = await within(document.body).findByRole("dialog", { name: "Edit Connection" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Test Connection" }));
    await waitFor(() => expect(within(dialog).getByText("Failed")).toBeVisible());
  },
};

export const Closed = {
  args: {
    isOpen: false,
    connection: { ...baseConnection },
    onClose: () => {},
    onSave: () => {},
  },
  render: (args) => <EditConnectionModal {...args} />,
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement.ownerDocument.body).queryByRole("dialog", { name: "Edit Connection" })).not.toBeInTheDocument();
  },
};

export const SavePending = {
  args: { isOpen: true, connection: baseConnection, onClose: () => {}, onSave: () => new Promise(() => {}) },
  play: async () => {
    const dialog = within(await within(document.body).findByRole("dialog", { name: "Edit Connection" }));
    await userEvent.click(dialog.getByRole("button", { name: "Save" }));
    await expect(dialog.getByRole("button", { name: /save/i })).toBeDisabled();
  },
};
export const SaveError = {
  args: { isOpen: true, connection: baseConnection, onClose: () => {}, onSave: async () => { throw new Error("Save failed"); } },
  play: async () => {
    const dialog = within(await within(document.body).findByRole("dialog", { name: "Edit Connection" }));
    await userEvent.click(dialog.getByRole("button", { name: "Save" }));
    await expect(await dialog.findByRole("alert")).toHaveTextContent("Could not save connection");
  },
};

// #2744: the accepted Azure deployment-pool edit workflow, driven through the
// real edit form. Every play drives the production component and asserts the
// payload it actually submits.
export const AzureSavedPoolReopen = {
  render: () => <AzureEditHarness connection={azurePoolConnection} />,
  play: async () => {
    const body = within(document.body);
    const dialog = await body.findByRole("dialog", { name: "Edit Connection" });
    // The saved pool reopens in pool mode with its saved names.
    await expect(within(dialog).getByLabelText("Deployment names")).toHaveValue("Pool-A, Pool-B");
    expect(within(dialog).queryByLabelText("Deployment Name")).toBeNull();
    // Editing the pool normalizes whitespace and duplicates on save.
    const names = within(dialog).getByLabelText("Deployment names");
    await userEvent.clear(names);
    await userEvent.type(names, "  Pool-B, Pool-C, Pool-B  ");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    const payload = await savedPayload(body);
    expect(payload.providerSpecificData).toMatchObject({
      deploymentMode: "pool",
      deployment: "Pool-B",
      enabledModels: ["Pool-B", "Pool-C"],
      azureEndpoint,
      apiVersion: azureApiVersion,
      organization: azureOrganization,
      proxyUrl: "http://proxy.invalid",
      unrelated: { keep: true },
    });
    // A blank replacement key never resubmits the stored secret.
    expect(payload.apiKey).toBeUndefined();
    // The saved payload reopens the modal with the normalized names.
    await waitFor(() => expect(within(dialog).getByLabelText("Deployment names")).toHaveValue("Pool-B, Pool-C"));
  },
};

export const AzureFixedSaveClearsStalePool = {
  render: () => <AzureEditHarness connection={azurePoolConnection} />,
  play: async () => {
    const body = within(document.body);
    const dialog = await body.findByRole("dialog", { name: "Edit Connection" });
    // The saved pool opens in pool mode.
    await expect(within(dialog).getByLabelText("Deployment names")).toHaveValue("Pool-A, Pool-B");
    // Switching to the fixed mode replaces the pool editor with the single field.
    await setDeploymentMode(within(dialog), "fixed");
    await waitFor(() => expect(within(dialog).getByLabelText("Deployment Name")).toBeInTheDocument());
    expect(within(dialog).queryByLabelText("Deployment names")).toBeNull();
    const deployment = within(dialog).getByLabelText("Deployment Name");
    await userEvent.clear(deployment);
    await userEvent.type(deployment, "  Fixed-Only  ");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    const payload = await savedPayload(body);
    // A fixed save clears the stale pool, so merge-on-update cannot restore it.
    expect(payload.providerSpecificData).toMatchObject({
      deploymentMode: "fixed",
      deployment: "Fixed-Only",
      enabledModels: [],
      azureEndpoint,
      apiVersion: azureApiVersion,
      organization: azureOrganization,
      proxyUrl: "http://proxy.invalid",
      unrelated: { keep: true },
    });
    expect(payload.apiKey).toBeUndefined();
    // The reopened form shows the fixed deployment it just saved.
    await waitFor(() => expect(within(dialog).getByLabelText("Deployment Name")).toHaveValue("Fixed-Only"));
  },
};

export const AzureEmptyDraftBlocksSave = {
  render: () => <AzureEditHarness connection={azurePoolConnection} />,
  play: async () => {
    const body = within(document.body);
    const dialog = await body.findByRole("dialog", { name: "Edit Connection" });
    // An empty pool draft cannot be saved.
    await userEvent.clear(within(dialog).getByLabelText("Deployment names"));
    await waitFor(() => expect(within(dialog).getByText("Enter at least one deployment name.")).toBeVisible());
    await expect(within(dialog).getByRole("button", { name: "Save" })).toBeDisabled();
    // The fixed mode gates its own empty draft.
    await setDeploymentMode(within(dialog), "fixed");
    await waitFor(() => expect(within(dialog).getByLabelText("Deployment Name")).toBeInTheDocument());
    await userEvent.clear(within(dialog).getByLabelText("Deployment Name"));
    await waitFor(() => expect(within(dialog).getByText("Enter a deployment name.")).toBeVisible());
    await expect(within(dialog).getByRole("button", { name: "Save" })).toBeDisabled();
    // Neither empty draft was submitted.
    expect(readResult(body).payload).toBeNull();
  },
};

export const AzureSavePending = {
  render: () => <AzureEditHarness connection={azurePoolConnection} outcome="pending" />,
  play: async () => {
    const body = within(document.body);
    const dialog = await body.findByRole("dialog", { name: "Edit Connection" });
    const names = within(dialog).getByLabelText("Deployment names");
    await userEvent.clear(names);
    await userEvent.type(names, "Pending-A");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    // The save is in flight: the dialog stops being dismissible and the form locks.
    await waitFor(() => expect(within(dialog).getByRole("button", { name: "Close" })).toBeDisabled());
    await expect(within(dialog).getByLabelText("Deployment names")).toBeDisabled();
    // The pending save keeps the draft it was submitted with.
    await expect(within(dialog).getByLabelText("Deployment names")).toHaveValue("Pending-A");
    // Nothing was persisted while the request is in flight.
    expect(readResult(body).payload).toBeNull();
  },
};

export const AzureSaveFailureRetries = {
  render: () => <AzureEditHarness connection={azurePoolConnection} outcome="fail-first" />,
  play: async () => {
    const body = within(document.body);
    const dialog = await body.findByRole("dialog", { name: "Edit Connection" });
    const names = within(dialog).getByLabelText("Deployment names");
    await userEvent.clear(names);
    await userEvent.type(names, " Retry-A, Retry-B ");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    // The failed save keeps the draft and asks for a retry.
    const alert = await within(dialog).findByRole("alert");
    await expect(alert).toHaveTextContent("Could not save connection. Your changes are still here. Try again.");
    await expect(within(dialog).getByLabelText("Deployment names")).toHaveValue(" Retry-A, Retry-B ");
    // The failed attempt persisted nothing.
    expect(readResult(body).payload).toBeNull();
    // The retry submits the retained draft.
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    const payload = await savedPayload(body);
    expect(payload.providerSpecificData).toMatchObject({
      deploymentMode: "pool",
      deployment: "Retry-A",
      enabledModels: ["Retry-A", "Retry-B"],
    });
    expect(readResult(body).attempts).toBe(2);
  },
};

export const AzureKeyboardEdit = {
  render: () => <AzureEditHarness connection={azurePoolConnection} />,
  play: async () => {
    const body = within(document.body);
    const dialog = await body.findByRole("dialog", { name: "Edit Connection" });
    // The dialog takes focus when it opens.
    await waitFor(() => expect(within(dialog).getByRole("button", { name: "Close" })).toHaveFocus());
    // One Tab moves into the form.
    await userEvent.tab();
    await waitFor(() => expect(within(dialog).getByLabelText("Name")).toHaveFocus());
    // The pool names are replaced with the keyboard. The field still holds the
    // saved "Pool-A, Pool-B" draft, so the draft is selected with Ctrl+A and
    // deleted with Backspace before typing; otherwise the typed names would be
    // appended to the saved ones. user-event keeps this a genuine keyboard edit:
    // Ctrl+A selects the field text and Control suppresses the keypress, so no
    // stray "a" is inserted.
    const names = within(dialog).getByLabelText("Deployment names");
    names.focus();
    await userEvent.keyboard("{Control>}a{/Control}{Backspace}");
    await waitFor(() => expect(names).toHaveValue(""));
    await userEvent.keyboard("Keyboard-A, Keyboard-B");
    await waitFor(() => expect(names).toHaveValue("Keyboard-A, Keyboard-B"));
    // Enter submits the focused save button.
    const save = within(dialog).getByRole("button", { name: "Save" });
    save.focus();
    await userEvent.keyboard("{Enter}");
    const payload = await savedPayload(body);
    expect(payload.providerSpecificData).toMatchObject({
      deploymentMode: "pool",
      deployment: "Keyboard-A",
      enabledModels: ["Keyboard-A", "Keyboard-B"],
    });
  },
};

export const AzureFieldsAbsentForOtherProvider = {
  render: () => <AzureEditHarness connection={{ ...baseConnection, name: "OpenAI Production" }} />,
  play: async () => {
    const body = within(document.body);
    const dialog = await body.findByRole("dialog", { name: "Edit Connection" });
    // Another provider keeps its own control and never shows the Azure fields.
    await waitFor(() => expect(within(dialog).getByRole("switch", { name: "OpenAI Responses store" })).toBeVisible());
    expect(within(dialog).queryByLabelText("Deployment mode")).toBeNull();
    expect(within(dialog).queryByLabelText("Deployment names")).toBeNull();
    expect(within(dialog).queryByLabelText("Deployment Name")).toBeNull();
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    const payload = await savedPayload(body);
    // The saved row carries no Azure metadata.
    expect(payload.providerSpecificData).not.toHaveProperty("deploymentMode");
    expect(payload.providerSpecificData).not.toHaveProperty("enabledModels");
    // A blank replacement key never resubmits the stored secret.
    expect(payload.apiKey).toBeUndefined();
  },
};
