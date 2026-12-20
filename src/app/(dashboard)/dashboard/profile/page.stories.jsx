import React from "react";
import { expect, userEvent, waitFor, within } from "storybook/test";
import useSettingsStore from "@/store/settingsStore";

import ProfilePage from "./page";

const settings = {
  fallbackStrategy: "fill-first",
  comboStrategy: "fallback",
  requireLogin: true,
  hasPassword: true,
  authMode: "password",
  exposeComboOnly: false,
  hidePaidModels: false,
  enableObservability: true,
  logToolSources: false,
  enableProxyTimeline: true,
  proxyTimelineRetentionDays: 7,
  visionBridgeModel: "openai/gpt-4o",
  visionBridgeEnabled: true,
  outboundProxyEnabled: false,
};

const selectiveCatalog = {
  providers: [{ id: "prov-1", name: "OpenAI" }],
  combos: [{ id: "combo-1", name: "Fast + Cheap" }],
};

const selectiveRoutes = {
  "POST /api/settings/database/selective": async (request) => {
    const payload = await request.json();
    if (payload.action === "catalog") return { body: selectiveCatalog };
    if (payload.action === "preview") {
      return {
        body: {
          providerConnections: (payload.selection?.providers ?? []).map((id) => ({ id, currentName: "OpenAI", action: "update" })),
          combos: (payload.selection?.combos ?? []).map((id) => ({ id, finalName: "Fast + Cheap", action: "update" })),
        },
      };
    }
    return { body: { ok: true } };
  },
};

const baseRoutes = {
  "GET /api/auth/status": { body: { passwordAvailable: true, oidcAvailable: false } },
  "GET /api/data-retention": { body: { lastRun: null } },
  "GET /api/settings": { body: settings },
  "PATCH /api/settings": async (request) => ({ body: { ...settings, ...(await request.json()) } }),
  "GET /api/settings/database": { body: { exportDate: "2026-09-05T00:00:00Z", tables: [] } },
  "POST /api/auth/logout": { body: {} },
  "POST /api/version/shutdown": { body: {} },
  ...selectiveRoutes,
};

function makeProfileRoutes(initialSettings, extraRoutes = {}) {
  let current = structuredClone(initialSettings);
  return {
    routes: {
      ...baseRoutes,
      "GET /api/settings": () => ({ body: structuredClone(current) }),
      "PATCH /api/settings": async (request) => {
        current = { ...current, ...(await request.json()) };
        return { body: structuredClone(current) };
      },
      ...extraRoutes,
    },
    reset: () => {
      current = structuredClone(initialSettings);
      useSettingsStore.getState().invalidate();
    },
  };
}

const generalFixture = makeProfileRoutes(settings);
const networkFixture = makeProfileRoutes(
  {
    ...settings,
    outboundProxyEnabled: true,
    outboundProxyUrl: "http://127.0.0.1:7897",
    outboundNoProxy: "localhost,127.0.0.1",
    proxyTestUrl: "https://example.test/health",
  },
  {
    "POST /api/settings/proxy-test": { body: { ok: true, status: 204, elapsedMs: 12 } },
  },
);

const meta = {
  title: "Production/profile/ProfilePage",
  component: ProfilePage,
  beforeEach: () => {
    generalFixture.reset();
    networkFixture.reset();
  },
  parameters: {
    layout: "fullscreen",
    storyFixture: { scenario: "default", pathname: "/dashboard/profile", routes: baseRoutes },
  },
};

export default meta;

async function chooseCategory(canvas, name) {
  await canvas.findByRole("navigation", { name: "Additional settings" });
  const picker = canvas.queryByRole("combobox", { name: "Settings category" });
  if (picker) {
    await userEvent.click(picker);
    await userEvent.click(await within(document.body).findByRole("option", { name }));
    return;
  }
  await userEvent.click(canvas.getByRole("tab", { name }));
}

async function expectCategory(canvas, name) {
  const picker = canvas.queryByRole("combobox", { name: "Settings category" });
  if (picker) await expect(picker).toHaveTextContent(name);
  else await expect(canvas.getByRole("tab", { name })).toHaveAttribute("aria-selected", "true");
}

export const Default = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await chooseCategory(canvas, /Routing/);
    const toggle = canvas.getByRole("radio", { name: "Round Robin" });
    await waitFor(() => expect(toggle).toBeEnabled());
    await userEvent.click(toggle);
    await expect(await canvas.findByRole("spinbutton", { name: "Sticky Limit" })).toBeVisible();
    await userEvent.click(canvas.getByRole("radio", { name: "Fill First" }));
    await waitFor(() => expect(canvas.queryByRole("spinbutton", { name: "Sticky Limit" })).not.toBeInTheDocument());
  },
};

export const OidcAndProxy = {
  parameters: {
    storyFixture: {
      scenario: "default",
      pathname: "/dashboard/profile",
      routes: {
        ...baseRoutes,
        "GET /api/settings": { body: { ...settings, authMode: "both", outboundProxyEnabled: true } },
        "POST /api/auth/oidc/test": { body: { ok: true, issuerUrl: "https://issuer.example.test" } },
        "POST /api/settings/proxy-test": { body: { ok: true, status: 204, elapsedMs: 8 } },
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await chooseCategory(canvas, /Security/);
    // OIDC-enabled configurations expand this section after settings load.
    const clientId = await canvas.findByLabelText("Client ID");
    await waitFor(() => expect(clientId).toBeEnabled());
    await userEvent.clear(clientId);
    await userEvent.type(clientId, "unsaved-client");
    await chooseCategory(canvas, /Network/);
    await expect(canvas.getByLabelText("Proxy URL")).toBeVisible();
    await chooseCategory(canvas, /Security/);
    await expect(canvas.getByLabelText("Client ID")).toHaveValue("unsaved-client");
  },
};

export const ShutdownConfirm = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = within(document.body);
    await chooseCategory(canvas, /System & Data/);
    await userEvent.click(canvas.getByRole("button", { name: "Shutdown" }));
    const dialog = await body.findByRole("dialog", { name: "Close Proxy" });
    await Promise.all(dialog.getAnimations({ subtree: true }).filter((animation) => Number.isFinite(animation.effect.getTiming().iterations)).map((animation) => animation.finished));
    await waitFor(() => expect(dialog).toBeVisible());
    await userEvent.click(within(dialog).getByRole("button", { name: "Cancel", exact: true }));
  },
};

export const DatabaseExportPrompt = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = within(document.body);
    await chooseCategory(canvas, /System & Data/);
    await userEvent.click(canvas.getByRole("button", { name: "Download Backup" }));
    const dialog = await body.findByRole("dialog", { name: "Confirm Password" });
    await Promise.all(dialog.getAnimations({ subtree: true }).filter((animation) => Number.isFinite(animation.effect.getTiming().iterations)).map((animation) => animation.finished));
    const passwordInput = within(dialog).getByPlaceholderText("Current password");
    await expect(passwordInput).toBeVisible();
    await userEvent.type(passwordInput, "password123");
  },
};
export const SelectiveTransferPreview = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await chooseCategory(canvas, /System & Data/);
    const body = within(document.body);
    await userEvent.click(canvas.getByRole("button", { name: "Load transfer catalog" }));
    await userEvent.type(await body.findByLabelText("Current password"), "password123");
    await userEvent.click(await body.findByRole("button", { name: "Continue" }));
    await userEvent.click(await canvas.findByLabelText("OpenAI"));
    await userEvent.click(canvas.getByRole("button", { name: "Preview" }));
    await userEvent.type(await body.findByLabelText("Current password"), "password123");
    await userEvent.click(await body.findByRole("button", { name: "Continue" }));
    await expect(await canvas.findByText("Export preview")).toBeVisible();
  },
};

export const SettingsUnavailable = {
  parameters: { storyFixture: { routes: { ...baseRoutes, "GET /api/settings": { status: 503, body: { error: "Settings temporarily unavailable" } } } } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole("alert")).toHaveTextContent("Settings temporarily unavailable");
    await expect(canvas.getByRole("button", { name: "Retry settings" })).toBeVisible();
    await expect(canvas.queryByRole("switch", { name: /Require login/i })).not.toBeInTheDocument();
  },
};
export const SettingsLoading = {
  parameters: { storyFixture: { routes: { ...baseRoutes, "GET /api/settings": () => new Promise(() => {}) } } },
  play: async ({ canvasElement }) => {
    await expect(await within(canvasElement).findByRole("status")).toHaveTextContent("Loading settings");
  },
};

export const ToolSourceDiagnostics = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await chooseCategory(canvas, /System/);
    const toggle = await canvas.findByRole("switch", { name: "Log tool sources" });
    await waitFor(() => expect(toggle).toBeEnabled());
    await expect(toggle).toHaveAttribute("aria-checked", "false");
    await userEvent.click(toggle);
    await waitFor(() => expect(toggle).toHaveAttribute("aria-checked", "true"));
  },
};

export const GeneralTab = {
  parameters: {
    storyFixture: { scenario: "default", pathname: "/dashboard/profile", routes: generalFixture.routes },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByRole("tabpanel", { name: "General settings" });
    await expectCategory(canvas, /General/);
    const panel = canvas.getByRole("tabpanel", { name: "General settings" });
    await expect(panel).toBeVisible();
    const notifications = within(panel).getByRole("switch", { name: "Show update notifications" });
    await expect(notifications).toBeEnabled();
    const hidePaid = within(panel).getByRole("switch", { name: "Hide paid models" });
    await waitFor(() => expect(hidePaid).toBeEnabled());
    await userEvent.click(hidePaid);
    await waitFor(() => expect(hidePaid).toHaveAttribute("aria-checked", "true"));
    await userEvent.click(within(panel).getByText("Model exposure list"));
    const allowlist = within(panel).getByLabelText("Allowlist");
    await userEvent.type(allowlist, "openai/*");
    await userEvent.click(within(panel).getByRole("button", { name: "Save exposure list" }));
    await waitFor(() => expect(within(panel).getByRole("button", { name: "Save exposure list" })).toBeEnabled());
    await expectCategory(canvas, /General/);
    await expect(panel).toBeVisible();
  },
};

export const NetworkTab = {
  parameters: {
    storyFixture: { scenario: "default", pathname: "/dashboard/profile", routes: networkFixture.routes },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await chooseCategory(canvas, /Network/);
    await expectCategory(canvas, /Network/);
    const panel = canvas.getByRole("tabpanel", { name: "Network settings" });
    await expect(panel).toBeVisible();
    const proxyUrl = await within(panel).findByLabelText("Proxy URL");
    await waitFor(() => expect(proxyUrl).toBeEnabled());
    await expect(proxyUrl).toHaveValue("http://127.0.0.1:7897");
    await userEvent.click(within(panel).getByRole("button", { name: "Test proxy URL" }));
    await expect(await within(panel).findByText("Proxy test OK (204) in 12ms")).toBeVisible();
    await expectCategory(canvas, /Network/);
  },
};
