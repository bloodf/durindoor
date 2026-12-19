// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { fireEvent, within } from "@testing-library/dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({ default: ({ href, children, ...props }) => React.createElement("a", { href, ...props }, children) }));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("@/app/(dashboard)/dashboard/cli-tools/toolConfiguration.js", () => ({ loadToolConfiguration: vi.fn() }));

import ToolDetailClient from "@/app/(dashboard)/dashboard/cli-tools/[toolId]/ToolDetailClient.js";
import { loadToolConfiguration } from "@/app/(dashboard)/dashboard/cli-tools/toolConfiguration.js";
import { matchKnownEndpoint } from "@/app/(dashboard)/dashboard/cli-tools/components/cliEndpointMatch.js";

let host, root;
const render = (toolId) => act(async () => root.render(React.createElement(ToolDetailClient, { toolId, localPort: 2444 })));
function configuration(tailscale) {
  return {
    providers: { connections: [] },
    settings: { cloudEnabled: false },
    tunnel: {
      tunnel: { enabled: false, settingsEnabled: true, publicUrl: "https://stopped.example" },
      tailscale,
    },
    keys: { keys: [{ id: "k1", name: "Work", maskedKey: "***abcd", key: "never-render-this" }] },
  };
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
  loadToolConfiguration.mockReset();
});
afterEach(async () => {
  await act(async () => root.unmount());
  localStorage.removeItem("durindoor.cliToolEndpointCustom");
  host.remove();
  vi.unstubAllGlobals();
});

it("ignores disabled tunnels even if their saved intent and URL remain", async () => {
  loadToolConfiguration.mockResolvedValue(configuration({ enabled: false }));
  await render("cursor");
  expect(host.textContent).not.toContain("Open Settings");
  expect(host.querySelector('a[href="/dashboard/endpoint"]')).toBeTruthy();
  expect(host.textContent).not.toContain("stopped.example");
  expect(fetch).not.toHaveBeenCalled();
});

it("uses an active Funnel URL once and shows only masked keys", async () => {
  loadToolConfiguration.mockResolvedValue(configuration({ enabled: true, tunnelUrl: "https://live.example/v1/" }));
  await render("cursor");
  expect(host.textContent).toContain("Open Settings");
  expect(host.querySelector("code").textContent).toBe("https://live.example/v1");
  expect(host.textContent).toContain("***abcd");
  expect(host.innerHTML).not.toContain("never-render-this");
  expect(fetch).not.toHaveBeenCalled();
});

it("uses the live gateway port, and preserves the chosen endpoint while collapsing a tool", async () => {
  loadToolConfiguration.mockResolvedValue(configuration({ enabled: true, tunnelUrl: "https://live.example" }));
  fetch.mockImplementation(async (url) => Response.json(String(url).includes("claude-settings") ? { installed: true, settings: { env: {} } } : { aliases: {} }));
  await render("claude");
  expect(host.textContent).toContain("http://127.0.0.1:2444/v1");
  expect(fetch.mock.calls.filter(([url]) => url === "/api/models/alias")).toHaveLength(1);
  const endpoint = () => host.querySelector('[role="combobox"][aria-label="Endpoint"]');
  await act(async () => endpoint().click());
  const tailscale = [...document.querySelectorAll('[role="option"]')].find((item) => item.textContent.includes("Tailscale"));
  await act(async () => tailscale.click());
  const toggle = host.querySelector('button[aria-expanded="true"]');
  await act(async () => toggle.click());
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  await act(async () => toggle.click());
  expect(endpoint().textContent).toContain("Tailscale");
  expect(host.textContent).toContain("https://live.example/v1");
  expect(fetch.mock.calls.every(([, options]) => !options?.method || options.method === "GET")).toBe(true);
});

it("shows an unchanged address once and waits for a required key before applying", async () => {
  const snapshot = configuration({ enabled: false });
  snapshot.settings.requireApiKey = true;
  loadToolConfiguration.mockResolvedValue(snapshot);
  const installed = {
    installed: true, has9Router: true,
    settings: { openAiBaseUrl: "http://127.0.0.1:2444/v1", openAiModelId: "example/model" },
  };
  let finish;
  const pending = new Promise((resolve) => { finish = resolve; });
  fetch.mockImplementation(async (url, options) => options?.method === "POST"
    ? pending : Response.json(url.includes("cline-settings") ? installed : { aliases: {} }));
  await render("cline");
  const ui = within(host);
  expect(ui.getAllByText("http://127.0.0.1:2444/v1")).toHaveLength(1);
  expect(ui.getAllByText(/^API key$/i)).toHaveLength(1);
  const apply = ui.getByRole("button", { name: /Apply$/ });
  const reset = ui.getByRole("button", { name: /Reset$/ });
  const keyInput = ui.getByLabelText("API key");
  expect(apply.disabled).toBe(true);
  expect(ui.getByText(/API key required/)).toBeTruthy();
  await act(async () => fireEvent.change(keyInput, { target: { value: "   " } }));
  expect(apply.disabled).toBe(true);
  await act(async () => fireEvent.change(keyInput, { target: { value: "fixture-key" } }));
  expect(apply.disabled).toBe(false);
  await act(async () => { apply.click(); apply.click(); reset.click(); });
  expect(reset.disabled).toBe(true);
  const writes = () => fetch.mock.calls.filter(([, options]) => ["POST", "DELETE"].includes(options?.method));
  expect(writes()).toHaveLength(1);
  expect(JSON.parse(writes()[0][1].body).apiKey).toBe("fixture-key");
  await act(async () => finish(Response.json({ success: true })));
  expect(writes()).toHaveLength(1);
});

it("avoids reading configuration for a non-tool property", async () => {
  await render("constructor");
  expect(host.textContent).toContain("Tool not found");
  expect(loadToolConfiguration).not.toHaveBeenCalled();
});

it("checks CLI endpoint origins and path boundaries before showing Connected", () => {
  const options = { tunnelPublicUrl: "https://live.example/gateway/" };
  expect(matchKnownEndpoint("http://[::1]:2444/v1")).toBe(true);
  expect(matchKnownEndpoint("https://live.example/gateway/v1", options)).toBe(true);
  expect(matchKnownEndpoint("https://live.example/gateway-copy", options)).toBe(false);
  expect(matchKnownEndpoint("https://live.example.invalid/v1", { cloudUrl: "https://live.example" })).toBe(false);
  expect(matchKnownEndpoint("https://other.example/?q=localhost")).toBe(false);
});
