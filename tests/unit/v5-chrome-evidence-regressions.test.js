// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { fireEvent, within } from "@testing-library/dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const statusMocks = vi.hoisted(() => ({ settings: {}, json: (body) => ({ body }) }));

vi.mock("storybook/test", () => ({
  expect: () => {},
  userEvent: {},
  within: () => ({}),
}));
vi.mock("@/store/settingsStore", () => {
  const store = (selector) => selector({ settings: { requireApiKey: true } });
  store.getState = () => ({ fetchSettings: async () => ({ requireApiKey: true }) });
  return { default: store };
});
vi.mock("next/server", () => ({ NextResponse: { json: statusMocks.json } }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => null }) }));
vi.mock("@/lib/localDb", () => ({ getSettings: async () => statusMocks.settings }));
vi.mock("@/lib/auth/dashboardSession", () => ({
  getDashboardAuthSession: async () => null,
  isUsingDefaultPassword: async () => false,
}));
vi.mock("@/lib/auth/mfa", () => ({ isMfaEnabled: () => false }));
vi.mock("@/shared/ui/login/durinDoorBackdrop.js", () => ({
  startDurinDoorBackdrop: () => ({ destroy() {} }),
}));

import ApiKeyModelAccessModal from "../../src/app/(dashboard)/dashboard/endpoint/ApiKeyModelAccessModal.js";
import PassthroughModelsSection from "../../src/app/(dashboard)/dashboard/providers/[id]/PassthroughModelsSection.js";
import CompatibleModelsSection from "../../src/app/(dashboard)/dashboard/providers/[id]/CompatibleModelsSection.js";
import LoginPage from "../../src/app/login/page.js";
import * as loginStories from "../../src/app/login/page.stories.jsx";
import { GET as getAuthStatus } from "../../src/app/api/auth/status/route.js";

let host;
let root;

async function mount(element) {
  await act(async () => {
    root.render(element);
  });
}

async function flush() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 25));
  });
}

async function setInputValue(input, value) {
  await act(async () => {
    fireEvent.change(input, { target: { value } });
  });
}

async function clickElement(element) {
  await act(async () => {
    fireEvent.click(element);
  });
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  document.documentElement.dataset.ui = "v5";
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});

afterEach(async () => {
  if (root) {
    await act(async () => {
      root.unmount();
    });
  }
  host?.remove();
  host = null;
  root = null;
  delete document.documentElement.dataset.ui;
  document.body.querySelectorAll("dialog").forEach((node) => node.remove());
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("ApiKeyModelAccessModal alert separation", () => {
  const renderModal = async (apiKey) => {
    const onSave = vi.fn();
    const onClose = vi.fn();
    await mount(React.createElement(ApiKeyModelAccessModal, { apiKey, catalog: [], onSave, onClose }));
    const dialogElement = within(document.body).getByRole("dialog", {
      name: `Model access for ${apiKey.name}`,
    });
    return { dialogElement, dialog: within(dialogElement), onSave, onClose };
  };

  it("renders duplicate and max-rule errors once on the rule input without a bottom alert", async () => {
    vi.stubGlobal("fetch", vi.fn());
    const { dialog } = await renderModal({
      id: "key-dup",
      name: "Duplicate check",
      policy: { modelAccess: { mode: "allow", patterns: ["openai/*"] } },
    });

    const ruleInput = dialog.getByRole("combobox", { name: "Add a rule" });
    await setInputValue(ruleInput, "OPENAI/*");
    await clickElement(dialog.getByRole("button", { name: "Add" }));

    const dupAlerts = dialog.queryAllByRole("alert");
    expect(dupAlerts.map((node) => node.textContent)).toEqual(["That rule is already in the list."]);
    expect(ruleInput.getAttribute("aria-invalid")).toBe("true");
    expect(ruleInput.getAttribute("aria-describedby")).toBe(dupAlerts[0].id);

    await act(async () => {
      root.unmount();
    });
    root = createRoot(host);

    const maxPatterns = Array.from({ length: 200 }, (_, index) => `openai/model-${index}`);
    const { dialog: maxDialog } = await renderModal({
      id: "key-max",
      name: "Max check",
      policy: { modelAccess: { mode: "allow", patterns: maxPatterns } },
    });

    const maxRuleInput = maxDialog.getByRole("combobox", { name: "Add a rule" });
    await setInputValue(maxRuleInput, "openai/model-201");
    await clickElement(maxDialog.getByRole("button", { name: "Add" }));

    const maxAlerts = maxDialog.queryAllByRole("alert");
    expect(maxAlerts.map((node) => node.textContent)).toEqual(["You can add up to 200 rules."]);
    expect(maxRuleInput.getAttribute("aria-invalid")).toBe("true");
    expect(maxRuleInput.getAttribute("aria-describedby")).toBe(maxAlerts[0].id);
  });

  it("clears ruleError when switching mode to all", async () => {
    vi.stubGlobal("fetch", vi.fn());
    const { dialog } = await renderModal({
      id: "key-mode",
      name: "Mode switch",
      policy: { modelAccess: { mode: "allow", patterns: ["openai/*"] } },
    });

    await setInputValue(dialog.getByRole("combobox", { name: "Add a rule" }), "openai/*");
    await clickElement(dialog.getByRole("button", { name: "Add" }));
    expect(dialog.queryAllByRole("alert")).toHaveLength(1);

    await clickElement(dialog.getByRole("radio", { name: "All models" }));
    expect(dialog.queryAllByRole("alert")).toEqual([]);

    await clickElement(dialog.getByRole("radio", { name: "Allow only" }));
    expect(dialog.queryAllByRole("alert")).toEqual([]);
    expect(dialog.getByRole("combobox", { name: "Add a rule" }).getAttribute("aria-invalid")).toBeNull();
  });

  it("renders save failures once at the bottom while keeping the rule input valid", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ error: "Save rejected" }), { status: 503 })),
    );
    const { dialog } = await renderModal({
      id: "key-save",
      name: "Save check",
      policy: { modelAccess: { mode: "deny", patterns: ["openai/*"] } },
    });

    await clickElement(dialog.getByRole("button", { name: "Save" }));

    const alerts = dialog.queryAllByRole("alert");
    expect(alerts.map((node) => node.textContent)).toEqual(["Save rejected"]);
    expect(alerts[0].id).toBe("");

    const ruleInput = dialog.getByRole("combobox", { name: "Add a rule" });
    expect(ruleInput.getAttribute("aria-invalid")).toBeNull();
    const describedBy = ruleInput.getAttribute("aria-describedby");
    expect(describedBy).toBeTruthy();
    expect(document.getElementById(describedBy)?.textContent).toContain("Use ids as shown in /v1/models");
  });
});

describe("LoginPage stories auth status fixtures", () => {
  it("provide explicit booleans matching GET /api/auth/status and render expected login UI", async () => {
    const defaultStatus = loginStories.default.parameters.storyFixture.routes["GET /api/auth/status"].body;
    const unconfiguredStatus =
      loginStories.UnconfiguredPassword.parameters.storyFixture.routes["GET /api/auth/status"].body;
    const oidcStatus =
      loginStories.ConfiguredOidc.parameters.storyFixture.routes["GET /api/auth/status"].body;
    const rejectedStatus =
      loginStories.RejectedPassword.parameters.storyFixture.routes["GET /api/auth/status"].body;

    for (const fixture of [defaultStatus, rejectedStatus, unconfiguredStatus, oidcStatus]) {
      expect(typeof fixture.passwordAvailable).toBe("boolean");
      expect(typeof fixture.passwordLoginAllowed).toBe("boolean");
      expect(typeof fixture.oidcAvailable).toBe("boolean");
    }

    statusMocks.settings = { requireLogin: true, authMode: "password", password: "configured-hash" };
    const { body: defaultRouteBody } = await getAuthStatus();
    expect(defaultStatus).toMatchObject({
      requireLogin: defaultRouteBody.requireLogin,
      hasPassword: defaultRouteBody.hasPassword,
      authMode: defaultRouteBody.authMode,
      passwordAvailable: defaultRouteBody.passwordAvailable,
      passwordLoginAllowed: defaultRouteBody.passwordLoginAllowed,
      oidcAvailable: defaultRouteBody.oidcAvailable,
      oidcConfigured: defaultRouteBody.oidcConfigured,
    });
    expect(rejectedStatus).toMatchObject({
      requireLogin: defaultRouteBody.requireLogin,
      hasPassword: defaultRouteBody.hasPassword,
      authMode: defaultRouteBody.authMode,
      passwordAvailable: defaultRouteBody.passwordAvailable,
      passwordLoginAllowed: defaultRouteBody.passwordLoginAllowed,
      oidcAvailable: defaultRouteBody.oidcAvailable,
      oidcConfigured: defaultRouteBody.oidcConfigured,
    });

    statusMocks.settings = { requireLogin: true, authMode: "password" };
    const { body: unconfiguredRouteBody } = await getAuthStatus();
    expect(unconfiguredStatus).toMatchObject({
      requireLogin: unconfiguredRouteBody.requireLogin,
      hasPassword: unconfiguredRouteBody.hasPassword,
      authMode: unconfiguredRouteBody.authMode,
      passwordAvailable: unconfiguredRouteBody.passwordAvailable,
      passwordLoginAllowed: unconfiguredRouteBody.passwordLoginAllowed,
      oidcAvailable: unconfiguredRouteBody.oidcAvailable,
      oidcConfigured: unconfiguredRouteBody.oidcConfigured,
    });

    statusMocks.settings = {
      requireLogin: true,
      authMode: "oidc",
      password: "configured-hash",
      oidcIssuerUrl: "https://idp.example",
      oidcClientId: "client",
      oidcClientSecret: "secret",
      oidcLoginLabel: "Sign in with Example ID",
    };
    const { body: oidcRouteBody } = await getAuthStatus();
    expect(oidcStatus).toMatchObject({
      requireLogin: oidcRouteBody.requireLogin,
      hasPassword: oidcRouteBody.hasPassword,
      authMode: oidcRouteBody.authMode,
      passwordAvailable: oidcRouteBody.passwordAvailable,
      passwordLoginAllowed: oidcRouteBody.passwordLoginAllowed,
      oidcAvailable: oidcRouteBody.oidcAvailable,
      oidcConfigured: oidcRouteBody.oidcConfigured,
      oidcLoginLabel: oidcRouteBody.oidcLoginLabel,
    });

    let currentFixture = defaultStatus;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url) => {
        if (String(url).endsWith("/api/auth/status")) {
          return new Response(JSON.stringify(currentFixture), { status: 200 });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      }),
    );

    await mount(React.createElement(LoginPage));
    await flush();
    expect(host.querySelector("#dashboard-password")).toBeTruthy();
    expect(within(host).getByRole("button", { name: "Login" })).toBeTruthy();
    expect(within(host).queryByRole("button", { name: /Sign in with/ })).toBeNull();

    await act(async () => {
      root.unmount();
    });
    root = createRoot(host);
    currentFixture = unconfiguredStatus;
    await mount(React.createElement(LoginPage));
    await flush();
    expect(host.querySelector("#dashboard-password")).toBeTruthy();
    expect(host.textContent).toContain(
      "Security risk: no password set. You will be asked to set one when logging in remotely.",
    );

    await act(async () => {
      root.unmount();
    });
    root = createRoot(host);
    currentFixture = oidcStatus;
    await mount(React.createElement(LoginPage));
    await flush();
    expect(host.querySelector("#dashboard-password")).toBeNull();
    expect(within(host).getByRole("button", { name: "Sign in with Example ID" })).toBeTruthy();
  });
});

describe("PassthroughModelsSection and CompatibleModelsSection row truncation", () => {
  const noop = () => {};

  it("applies min-w-0, truncate, title, and shrink-0 controls on PassthroughModelsSection rows", async () => {
    await mount(
      React.createElement(PassthroughModelsSection, {
        providerAlias: "openrouter",
        modelAliases: {},
        customModels: [{ id: "openai/gpt-4o", providerAlias: "openrouter", type: "llm" }],
        copied: "",
        onCopy: noop,
        onDeleteAlias: noop,
        onAddCustomModel: noop,
        onDeleteCustomModel: noop,
        onRefresh: noop,
        connections: [],
      }),
    );

    const code = within(host).getByText("openrouter/openai/gpt-4o", { selector: "code" });
    expect(code.getAttribute("title")).toBe("openrouter/openai/gpt-4o");
    expect(code.classList.contains("min-w-0")).toBe(true);
    expect(code.classList.contains("truncate")).toBe(true);

    const chipRow = code.parentElement;
    expect(chipRow.classList.contains("flex")).toBe(true);
    expect(chipRow.classList.contains("min-w-0")).toBe(true);

    const copyButton = within(host).getByRole("button", { name: "Copy openai/gpt-4o" });
    const testButton = within(host).getByRole("button", { name: "Test openai/gpt-4o" });
    const removeButton = within(host).getByRole("button", { name: "Remove openai/gpt-4o" });
    expect(copyButton.parentElement.classList.contains("shrink-0")).toBe(true);
    expect(testButton.parentElement.classList.contains("shrink-0")).toBe(true);
    expect(removeButton.classList.contains("shrink-0")).toBe(true);

    const actions = removeButton.parentElement;
    expect(copyButton.parentElement).toBe(actions);
    expect(testButton.parentElement).toBe(actions);
    expect(actions.classList.contains("flex")).toBe(true);
    for (const button of [copyButton, testButton, removeButton]) {
      expect(button.classList.contains("size-dd-control-sm")).toBe(true);
      expect(button.className).not.toMatch(/(?:^|\s)-m\w*-/);
    }

    const row = actions.parentElement;
    expect(row.classList.contains("flex-wrap")).toBe(true);
    expect(chipRow.parentElement.parentElement).toBe(row);
    expect(chipRow.parentElement.classList.contains("basis-36")).toBe(true);
    const checkboxLabel = within(host).getByLabelText("Select openai/gpt-4o").closest("label");
    expect(checkboxLabel.classList.contains("shrink-0")).toBe(true);
    const leadingIcon = [...row.children].find((child) => child.tagName === "SPAN");
    expect(leadingIcon.classList.contains("shrink-0")).toBe(true);
  });

  it("applies min-w-0, truncate, title, and shrink-0 controls on CompatibleModelsSection rows", async () => {
    const onCopy = vi.fn();
    await mount(
      React.createElement(CompatibleModelsSection, {
        providerStorageAlias: "openrouter",
        providerDisplayAlias: "openrouter",
        modelAliases: {},
        customModels: [{ id: "openai/gpt-4o", providerAlias: "openrouter", type: "llm" }],
        copied: "",
        onCopy,
        onDeleteAlias: noop,
        onAddCustomModel: noop,
        onDeleteCustomModel: noop,
        onEditCustomModel: noop,
        onRefresh: noop,
        connections: [{ id: "conn-1", isActive: true }],
        isAnthropic: false,
      }),
    );

    const code = within(host).getByText("openrouter/openai/gpt-4o", { selector: "code" });
    expect(code.getAttribute("title")).toBe("openrouter/openai/gpt-4o");
    expect(code.classList.contains("min-w-0")).toBe(true);
    expect(code.classList.contains("truncate")).toBe(true);

    const chipRow = code.parentElement;
    expect(chipRow.classList.contains("flex")).toBe(true);
    expect(chipRow.classList.contains("min-w-0")).toBe(true);

    const copyButton = within(host).getByRole("button", { name: "Copy openai/gpt-4o" });
    const testButton = within(host).getByRole("button", { name: "Test openai/gpt-4o" });
    const editButton = within(host).getByRole("button", { name: "Edit openai/gpt-4o capabilities" });
    const removeButton = within(host).getByRole("button", { name: "Remove openai/gpt-4o" });
    expect(copyButton.parentElement.classList.contains("shrink-0")).toBe(true);
    expect(testButton.parentElement.classList.contains("shrink-0")).toBe(true);
    expect(editButton.classList.contains("shrink-0")).toBe(true);
    expect(removeButton.classList.contains("shrink-0")).toBe(true);

    fireEvent.click(copyButton);
    expect(onCopy).toHaveBeenCalledWith("openrouter/openai/gpt-4o", "model-openai/gpt-4o");

    const row = removeButton.parentElement.parentElement;
    const checkboxLabel = within(host).getByLabelText("Select openai/gpt-4o").closest("label");
    expect(checkboxLabel.classList.contains("shrink-0")).toBe(true);
    const leadingIcon = [...row.children].find((child) => child.tagName === "SPAN");
    expect(leadingIcon.classList.contains("shrink-0")).toBe(true);
  });
});
