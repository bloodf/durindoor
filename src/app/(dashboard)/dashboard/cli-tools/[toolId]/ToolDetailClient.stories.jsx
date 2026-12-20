import React from "react";
import { within, userEvent, expect, waitFor } from "storybook/test";
import ToolDetailClient from "./ToolDetailClient";

const routes = {
  "GET /api/providers": { body: { connections: [{ id: "openai-main", provider: "openai", authType: "apikey", name: "OpenAI", isActive: true, testStatus: "active", priority: 1, defaultModel: "gpt-4.1", providerSpecificData: {} }] } },
  "GET /api/settings": { body: { cloudEnabled: false, ccFilterNaming: false } },
  "GET /api/tunnel/status": { body: { tunnel: { enabled: false, publicUrl: "" }, tailscale: { enabled: false, tunnelUrl: "" } } },
  "GET /api/keys": { body: { keys: [{ name: "Primary", maskedKey: "sk_••••" }] } },
  "GET /api/cli-tools/claude-settings": { body: { installed: true, has9Router: true, hasBackup: true, settings: { env: { ANTHROPIC_BASE_URL: "http://127.0.0.1:20128/v1", CLAUDE_CODE_MAX_CONTEXT_TOKENS: "198000" } } } },
  "GET /api/cli-tools/cowork-settings": {
    body: {
      installed: true,
      has9Router: true,
      cowork: {
        baseUrl: "http://127.0.0.1:20128/v1",
        models: ["openai/gpt-5-mini", "openai/gpt-5"],
        plugins: [{ name: "docs", title: "Documentation", toolNames: ["search", "read"] }],
        localPlugins: ["files"],
        customPlugins: [],
      },
      defaultPlugins: [{ name: "exa", title: "Search" }],
      localStdioPlugins: [{ name: "files", title: "Local files" }],
    },
  },
  "GET /api/cli-tools/codex-settings": {
    body: { installed: true, has9Router: true, config: 'model = "openai/gpt-5"\n[agents.subagent]\nmodel = "openai/gpt-5-mini"\n' },
  },
  "GET /api/cli-tools/codex-profiles": {
    body: { profiles: [{ name: "work", model: "openai/gpt-5", contextWindow: 200000, command: "codex -p work" }] },
  },
  "GET /api/cli-tools/cline-settings": {
    body: { installed: true, has9Router: true, settings: { openAiBaseUrl: "http://127.0.0.1:20128/v1", openAiModelId: "openai/gpt-5" } },
  },
  "GET /api/models/alias": { body: { aliases: {} } },
  "GET /api/cli-tools/antigravity-mitm/alias": { body: { aliases: {} } },
};

const pendingRoutes = {
  "GET /api/providers": () => new Promise(() => {}),
  "GET /api/settings": () => new Promise(() => {}),
  "GET /api/tunnel/status": () => new Promise(() => {}),
  "GET /api/keys": () => new Promise(() => {}),
};

const meta = {
  title: "Durin DS/Production Pages/cli-tools/ToolDetailClient",
  component: ToolDetailClient,
  parameters: { storyFixture: { scenario: "default", pathname: "/dashboard/cli-tools/claude", params: { toolId: "claude" }, routes } },
};

export default meta;

const scenario = (toolId) => ({
  args: { toolId, machineId: "story-machine" },
  parameters: { storyFixture: { scenario: "default", pathname: `/dashboard/cli-tools/${toolId}`, params: { toolId }, routes } },
});

// 13 explicit dispatched private configuration widgets + 1 default-card branch (Cursor).
// Each scenario drives live production ToolDetailClient dispatch with real fixture contracts.
export const Claude = scenario("claude");
export const Codex = scenario("codex");
export const OpenCode = scenario("opencode");
export const Cowork = scenario("cowork");
export const Droid = scenario("droid");
export const OpenClaw = scenario("openclaw");
export const Hermes = scenario("hermes");
// Copilot moved from MITM tool to VS Code extension guide (upstream port): it
// now renders through the default guide card like any other guide tool.
export const Copilot = scenario("copilot");
export const Cline = scenario("cline");
export const Kilo = scenario("kilo");
export const DeepSeekTui = scenario("deepseek-tui");
export const Jcode = scenario("jcode");
export const GrokBuild = scenario("grok-build");
export const Cursor = scenario("cursor");
export const Roo = scenario("roo");
export const Continue = scenario("continue");
export const Amp = scenario("amp");
export const Qwen = scenario("qwen");
export const Omp = scenario("omp");
export const Pi = scenario("pi");
export const Crush = scenario("crush");
export const Forge = scenario("forge");
export const Smelt = scenario("smelt");
export const Codewhale = scenario("codewhale");

export const ClaudeLoaded = {
  ...scenario("claude"),
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    expect(await body.findByRole("heading", { name: /claude/i })).toBeInTheDocument();
    const endpoint = await body.findByRole("combobox", { name: "Endpoint" });
    await waitFor(() => expect(endpoint).toHaveTextContent("Local (127.0.0.1)"));
    expect(body.getByText("Context window")).toBeInTheDocument();
    await waitFor(() => expect(body.getAllByRole("combobox").at(-1)).toHaveTextContent("200K"));
  },
};

export const ClaudeEndpointMenu = {
  ...scenario("claude"),
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const endpoint = await body.findByRole("combobox", { name: "Endpoint" });
    await userEvent.click(endpoint);
    const endpointMenu = body.getByRole("listbox", { name: "Endpoint" });
    expect(within(endpointMenu).getByRole("option", { name: "Local (127.0.0.1)" })).toHaveAttribute("aria-selected", "true");
  },
};

export const UnknownTool = {
  args: { toolId: "not-a-tool", machineId: "story-machine" },
  parameters: { storyFixture: { scenario: "default", pathname: "/dashboard/cli-tools/not-a-tool", params: { toolId: "not-a-tool" }, routes } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(await canvas.findByText("Tool not found")).toBeInTheDocument();
    expect(canvas.getByRole("link", { name: /back to cli tools/i })).toBeInTheDocument();
  },
};

export const Loading = {
  args: { toolId: "claude", machineId: "story-machine" },
  parameters: { storyFixture: { scenario: "default", pathname: "/dashboard/cli-tools/claude", params: { toolId: "claude" }, routes: pendingRoutes } },
  play: async ({ canvasElement }) => {
    await expect(await within(canvasElement).findByRole("status", { name: "Loading card" })).toBeVisible();
  },
};

export const DiscoveryUnavailable = {
  ...scenario("claude"),
  parameters: { storyFixture: { pathname: "/dashboard/cli-tools/claude", params: { toolId: "claude" }, routes: { ...routes, "GET /api/providers": { status: 503, body: { error: "Providers unavailable" } } } } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole("alert")).toHaveTextContent("Tool configuration could not be loaded");
    await expect(canvas.getByRole("button", { name: "Retry configuration" })).toBeVisible();
  },
};

export const IncompleteDiscovery = {
  ...DiscoveryUnavailable,
  parameters: { storyFixture: { pathname: "/dashboard/cli-tools/claude", params: { toolId: "claude" }, routes: { ...routes, "GET /api/tunnel/status": () => ({ body: {} }) } } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole("alert")).toHaveTextContent("Tool configuration response is incomplete");
    await expect(canvas.getByRole("button", { name: "Retry configuration" })).toBeVisible();
  },
};
