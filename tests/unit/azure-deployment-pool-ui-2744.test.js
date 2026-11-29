// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { fireEvent, getByLabelText, getByRole, queryByLabelText } from "@testing-library/dom";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import AddApiKeyModal from "../../src/app/(dashboard)/dashboard/providers/[id]/AddApiKeyModal.js";
import EditConnectionModal from "../../src/shared/components/EditConnectionModal.js";
import { normalizeProviderSpecificData, missingAzureEndpointError } from "../../src/lib/providerNormalization.js";
import { getAzureDeploymentPool } from "../../open-sse/providers/azureDeployment.js";

// Keep the real modals, fields and shared API client. Only unrelated login UI is removed.
vi.mock("@/shared/components/WebLoginModal", () => ({ default: () => null }));
vi.mock("@/shared/ui/v5/motion/MotionIcon.jsx", () => ({ default: () => null }));
let root, host, requests, writes, fail, finish, validationFailure;
const metadata = { azureEndpoint: "https://example.openai.azure.com", apiVersion: "2024-10-01-preview", organization: "org", deployment: "legacy", proxyUrl: "http://proxy.invalid", unrelated: { keep: true } };
const row = (data = metadata, provider = "azure") => ({ id: "azure-test", provider, name: "Production", authType: "apikey", apiKey: "stored-secret-must-not-be-sent", providerSpecificData: data });
const label = (name) => getByLabelText(document.body, name, { exact: true });
const save = () => getByRole(document.body, "button", { name: "Save", exact: true });
async function change(name, value) { await act(async () => { fireEvent.change(label(name), { target: { value } }); }); }
async function click(node) { await act(async () => { fireEvent.click(node); }); }
async function render(edit, connection = row(), extra = {}) {
  await act(async () => root.render(React.createElement(edit ? EditConnectionModal : AddApiKeyModal, {
    isOpen: true, connection, provider: connection.provider, providerName: "Azure", proxyPools: [], onClose: vi.fn(),
    onSave: async (payload) => {
      const response = await fetch("/test-save", { method: "POST", body: JSON.stringify(payload) });
      if (!response.ok) throw new Error("save failed");
    }, ...extra
  })));
}
beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  document.documentElement.dataset.ui = "legacy";
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  requests = []; writes = []; fail = false; finish = null; validationFailure = false;
  vi.stubGlobal("fetch", vi.fn(async (url, options) => {
    const body = JSON.parse(options?.body || "{}"); requests.push({ url, body });
    if (url === "/test-save") {
      writes.push(body);
      if (finish === "pending") return new Promise((resolve) => { finish = resolve; });
      return { ok: !fail, json: async () => ({}) };
    }
    expect(url).toBe("/api/providers/validate");
    if (validationFailure) throw new Error("Mock validation network failure");
    const normalized = normalizeProviderSpecificData(body.provider, body, body.providerSpecificData);
    expect(missingAzureEndpointError(body.provider, normalized, {})).toBeNull();
    return { ok: true, json: async () => ({ valid: true }) };
  }));
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); delete document.documentElement.dataset.ui; vi.unstubAllGlobals(); });
async function fillAdd() {
  await change("API Key", "new-test-key");
  await change("Azure Endpoint", metadata.azureEndpoint);
  await change("Organization", "org");
}

it.each([false, true])("saves fixed and pool names through real add/edit forms and reopens normalized saved data, edit=%s", async (edit) => {
  await render(edit);
  if (!edit) await fillAdd();
  else {
    expect(label("Deployment mode").value).toBe("fixed");
    expect(label("Deployment Name").value).toBe("legacy");
  }
  await change("Deployment Name", "  Fixed-A  ");
  await click(save());
  expect(writes[0].providerSpecificData).toMatchObject({ deploymentMode: "fixed", deployment: "Fixed-A", enabledModels: [] });
  await change("Deployment mode", "pool");
  await change("Deployment names", " A, B, A, a, , B ");
  await click(save());
  const payload = writes[1];
  expect(payload.providerSpecificData).toMatchObject({ deploymentMode: "pool", deployment: "A", enabledModels: ["A", "B", "a"], azureEndpoint: metadata.azureEndpoint, organization: "org", apiVersion: metadata.apiVersion });
  if (edit) {
    expect(payload).not.toHaveProperty("apiKey");
    expect(payload.providerSpecificData).toMatchObject({ proxyUrl: metadata.proxyUrl, unrelated: { keep: true } });
  } else {
    expect(payload.apiKey).toBe("new-test-key");
    expect(payload.proxyPoolId).toBeNull();
    expect(requests.find((r) => r.url === "/api/providers/validate").body.providerSpecificData.deployment).toBe("Fixed-A");
  }
  const normalized = normalizeProviderSpecificData("azure", payload, payload.providerSpecificData);
  expect(getAzureDeploymentPool(normalized)).toEqual(["A", "B", "a"]);
  await render(true, row(normalized));
  expect(label("Deployment mode").value).toBe("pool");
  expect(label("Deployment names").value).toBe("A, B, a");
  await change("Deployment mode", "fixed");
  await change("Deployment Name", " Final ");
  await click(save());
  expect(writes[2].providerSpecificData).toMatchObject({ deploymentMode: "fixed", deployment: "Final", enabledModels: [] });
  expect(getAzureDeploymentPool(writes[2].providerSpecificData)).toEqual([]);
  expect(writes[2]).not.toHaveProperty("apiKey");
});

it.each([false, true])("rejects empty drafts, retains pending/error drafts and permits retry, edit=%s", async (edit) => {
  await render(edit);
  if (!edit) await fillAdd();
  await change("Deployment Name", "   ");
  expect(save().disabled).toBe(true);
  await click(save()); expect(writes).toEqual([]);
  await change("Deployment mode", "pool");
  await change("Deployment names", " , , ");
  expect(save().disabled).toBe(true);
  await change("Deployment names", " Draft, Draft, Second ");
  finish = "pending";
  const submit = save();
  await click(submit);
  expect(submit.disabled).toBe(true);
  expect(submit.textContent).toContain(edit ? "Save" : "Saving");
  await click(submit); expect(writes).toHaveLength(1);
  await act(async () => finish({ ok: false }));
  expect(getByRole(document.body, "alert").textContent).toContain("Try again");
  expect(label("Deployment names").value).toBe(" Draft, Draft, Second ");
  finish = null;
  await click(save());
  expect(writes).toHaveLength(2);
  expect(writes[1].providerSpecificData.enabledModels).toEqual(["Draft", "Second"]);
  expect(save().disabled).toBe(false);
});

it.each([false, true])("does not add Azure metadata to other providers, edit=%s", async (edit) => {
  await render(edit, row({}, "openai"));
  expect(queryByLabelText(document.body, "Deployment mode")).toBeNull();
  if (!edit) await change("API Key", "other-key");
  await click(save());
  expect(writes).toHaveLength(1);
  expect(writes[0].providerSpecificData || {}).not.toHaveProperty("deploymentMode");
  if (edit) expect(writes[0]).not.toHaveProperty("apiKey");
});

it.each([false, true])("retains the draft after a validation network failure and retries Check, edit=%s", async (edit) => {
  await render(edit);
  if (!edit) await fillAdd(); else await change("API Key", "replacement-test-key");
  await change("Deployment mode", "pool");
  await change("Deployment names", " Check-A, Check-B, Check-A ");
  validationFailure = true;
  await click(getByRole(document.body, "button", { name: "Check", exact: true }));
  expect(document.body.textContent).toContain("Invalid");
  expect(label("Deployment names").value).toBe(" Check-A, Check-B, Check-A ");
  expect(writes).toHaveLength(0);
  validationFailure = false;
  await click(getByRole(document.body, "button", { name: "Check", exact: true }));
  expect(document.body.textContent).toContain("Valid");
  const request = requests.at(-1).body;
  expect(request.providerSpecificData).toMatchObject({ deployment: "Check-A", deploymentMode: "pool", enabledModels: ["Check-A", "Check-B"] });
});

it("resets Azure fields when switching to a legacy connection with null metadata", async () => {
  await render(true, row({ ...metadata, deploymentMode: "pool", enabledModels: ["Saved-A", "Saved-B"] }));
  expect(label("Deployment names").value).toBe("Saved-A, Saved-B");
  await render(true, { ...row(null), id: "empty-legacy" });
  expect(label("Deployment mode").value).toBe("fixed");
  expect(label("Deployment Name").value).toBe("");
  expect(label("Azure Endpoint").value).toBe("");
  expect(save().disabled).toBe(true);
  expect(writes).toHaveLength(0);
});
