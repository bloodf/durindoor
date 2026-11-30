import fs from "node:fs";
import vm from "node:vm";
import { describe, expect, it, vi } from "vitest";

const read = (file) => fs.readFileSync(new URL(`../../cli/src/cli/${file}`, import.meta.url), "utf8");
function load(file, dependencies) {
  const module = { exports: {} };
  vm.runInNewContext(read(file), { module, URL, require: (name) => dependencies[name] || {} });
  return module.exports;
}

const cases = [
  ["enabled", { success: true, data: { tunnel: { enabled: true, publicUrl: "https://public.example", shortId: "abc" } } }, true],
  ["disabled", { success: true, data: { tunnel: { enabled: false, publicUrl: "https://public.example" } } }, false],
  ["missing URL", { success: true, data: { tunnel: { enabled: true } } }, false],
  ["failed request", { success: false, data: { tunnel: { enabled: true, publicUrl: "https://public.example" } } }, false],
  ["unrelated enabled fields", { success: true, data: { enabled: true, publicUrl: "https://outer.example", tailscale: { enabled: true, publicUrl: "https://tail.example" } } }, false],
  ["fragment URL", { success: true, data: { tunnel: { enabled: true, publicUrl: "https://public.example#status" } } }, false],
  ["query URL", { success: true, data: { tunnel: { enabled: true, publicUrl: "https://public.example?status=1" } } }, false],
  ["invalid URL string", { success: true, data: { tunnel: { enabled: true, publicUrl: "https://:bad" } } }, false],
  ["malformed URL", { success: true, data: { tunnel: { enabled: true, publicUrl: { url: "https://public.example" } } } }, false],
];

describe("CLI tunnel status envelope", () => {
  it("retains the default local port when Settings is called without options", async () => {
    let header;
    const settings = load("menus/settings.js", { "../utils/menuHelper": { showMenuWithBack: async (menu) => { header = await menu.headerContent({}); } } });
    await settings.showSettingsMenu();
    expect(header).toContain("http://localhost:20128/v1");
  });
  it.each(cases)("uses a safe endpoint and renders both menus for %s", async (_name, response, enabled) => {
    const applied = vi.fn().mockResolvedValue({ success: true });
    const api = { getTunnelStatus: async () => response, getApiKeys: async () => ({ success: true, data: { keys: [{ name: "test" }] } }), getSettings: async () => ({ success: true, data: {} }), applyCliToolSettings: applied, configure: vi.fn() };
    const endpoint = load("utils/endpoint.js", { "../api/client": api });
    const expected = enabled ? "https://public.example/v1" : "http://localhost:23456/v1";
    expect(await endpoint.getEndpoint(23456)).toMatchObject({ endpoint: expected, tunnelEnabled: enabled });
    let terminalHeader;
    let terminalMenu;
    const settingsCall = vi.fn();
    const terminal = load("terminalUI.js", { "./api/client": api, "./host": { getProbeHost: (host) => host }, "./menus/settings": { showSettingsMenu: settingsCall }, "./utils/menuHelper": { showMenuWithBack: async (menu) => { terminalMenu = menu; terminalHeader = menu.headerContent(); } } });
    await terminal.startTerminalUI(23456, "127.0.0.1");
    await terminalMenu.items.find((item) => item.label === "Settings").action();
    expect(settingsCall).toHaveBeenCalledWith(["DurinDoor", "Settings"], 23456);
    expect(terminalHeader).toContain(expected);
    expect(terminalHeader).toContain(enabled ? "ON" : "OFF");
    let settingsHeader;
    const settings = load("menus/settings.js", { "../api/client": api, "../utils/menuHelper": { showMenuWithBack: async (menu) => { settingsHeader = await menu.headerContent(await menu.refresh()); } } });
    await settings.showSettingsMenu([], 23456);
    expect(settingsHeader).toContain(expected);
    expect(settingsHeader).toContain(enabled ? "ON" : "OFF");
    const menus = [];
    const cliTools = load("menus/cliTools.js", { "../api/client": api, "../utils/endpoint": endpoint, "../utils/input": { promptSecret: async () => "inert", pause: async () => {} }, "../utils/display": { showStatus: () => {} }, "../utils/menuHelper": { showMenuWithBack: async (menu) => { menus.push(menu); } } });
    await cliTools.showCliToolsMenu(23456);
    await menus[0].items[0].action();
    await menus[1].items[0].action();
    expect(applied).toHaveBeenCalledOnce();
    expect(applied.mock.calls[0][1].env.ANTHROPIC_BASE_URL).toBe(expected);
  });
});
