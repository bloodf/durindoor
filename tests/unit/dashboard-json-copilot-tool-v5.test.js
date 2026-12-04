// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import CopilotToolCard from "../../src/app/(dashboard)/dashboard/cli-tools/components/CopilotToolCard.js";

// Only the card's neighbours are stubbed; the card, shared client and alias loader are real.
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("../../src/app/(dashboard)/dashboard/cli-tools/components/BaseUrlSelect", () => ({ default: () => null }));
vi.mock("../../src/app/(dashboard)/dashboard/cli-tools/components/ApiKeySelect", () => ({ default: () => null }));
vi.mock("@/shared/components", async () => {
  const { createElement } = await import("react");
  const button = (label, onClick) => createElement("button", { type: "button", onClick }, label);
  return {
    ManualConfigModal: () => null,
    ModelSelectModal: ({ onSelect, onClose }) => createElement("div", null,
      button("stub pick", () => onSelect({ value: "cc/model-a" })),
      button("stub close", () => onClose())),
  };
});
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const URL_SETTINGS = "/api/cli-tools/copilot-settings";
const JSON_HEADERS = { "Content-Type": "application/json" };
const SAVE_BODY = JSON.stringify({ baseUrl: "http://gate.test/v1", apiKey: "sk_durindoor", models: ["cc/model-a"] });
const CONFIGURED = { has9Router: true, currentUrl: "https://elsewhere.test/v1" };

const reply = (body, status = 200) => () => Promise.resolve(new Response(JSON.stringify(body), { status }));
const raw = (text, status = 200) => () => Promise.resolve(new Response(text, { status }));
const empty = (status) => () => Promise.resolve(new Response(null, { status }));
const offline = () => Promise.reject(new TypeError("network down"));
const parseMessage = (text) => { try { JSON.parse(text); } catch (error) { return error.message; } return null; };
const deferred = () => { let resolve; const promise = new Promise((res) => { resolve = res; }); return { promise, resolve }; };

let root, container, fetchMock, queues, log;

beforeEach(() => {
  container = document.createElement("div"); document.body.append(container);
  root = createRoot(container);
  queues = { GET: [], POST: [], DELETE: [] };
  fetchMock = vi.fn((url, init) => {
    if (url !== URL_SETTINGS) return reply({ aliases: {} })();
    const method = init?.method ?? "GET";
    const next = queues[method].shift();
    if (!next) throw new Error(`unexpected ${method} ${url}`);
    return next();
  });
  vi.stubGlobal("fetch", fetchMock);
  log = vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(async () => { await act(() => root.unmount()); container.remove(); log.mockRestore(); vi.unstubAllGlobals(); });

const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
const settingsCalls = () => fetchMock.mock.calls.filter(([url]) => url === URL_SETTINGS);
const button = (label) => [...container.querySelectorAll("button")].find((node) => node.textContent.endsWith(label));
const click = async (label) => { await act(async () => { button(label).click(); }); await settle(); };
const text = () => container.textContent;
const badges = () => ["Connected", "Not configured", "Other"].filter((label) => text().includes(label));

async function mount(props = {}) {
  await act(async () => {
    root.render(React.createElement(CopilotToolCard, {
      tool: { name: "GitHub Copilot", description: "VS Code" }, isExpanded: true, onToggle: () => {},
      baseUrl: "http://gate.test", apiKeys: [], activeProviders: [{ provider: "claude" }], cloudEnabled: false, ...props,
    }));
  });
  await settle();
}
/** Mounted with a known status and one picked model, so Apply and Reset are enabled. */
async function mountReady() {
  await mount({ initialStatus: CONFIGURED });
  await click("stub pick");
}

describe("copilot card status read", () => {
  it("sends a bare GET, shows loading until the body arrives, then renders it", async () => {
    const pending = deferred();
    queues.GET.push(() => pending.promise);
    await mount();
    expect(text()).toContain("Checking Copilot config...");
    expect(settingsCalls()).toEqual([[URL_SETTINGS]]);
    await act(async () => { pending.resolve(new Response(JSON.stringify(CONFIGURED))); });
    await settle();
    expect(text()).not.toContain("Checking Copilot config...");
    expect(badges()).toEqual(["Other"]);
    expect(button("Reset").disabled).toBe(false);
  });

  it("renders a parsed non-OK body as the status instead of replacing it with an error", async () => {
    queues.GET.push(reply(CONFIGURED, 500));
    await mount();
    expect(badges()).toEqual(["Other"]);
    expect(button("Reset").disabled).toBe(false);
  });

  it.each([200, 500])("keeps a JSON null body (%i) as no status", async (status) => {
    queues.GET.push(reply(null, status));
    await mount();
    expect(text()).not.toContain("Checking Copilot config...");
    expect(badges()).toEqual([]);
    expect(button("Reset").disabled).toBe(true);
  });

  it.each([
    ["malformed 200", raw("<html>")], ["malformed 502", raw("<html>", 502)],
    ["204", empty(204)], ["205", empty(205)], ["network", offline],
  ])("turns a %s read into an error status and stops loading", async (_name, outcome) => {
    queues.GET.push(outcome);
    await mount();
    expect(text()).not.toContain("Checking Copilot config...");
    expect(badges()).toEqual(["Not configured"]);
    expect(button("Reset").disabled).toBe(true);
  });
});

const failures = (fallback) => [
  ["HTTP error body", reply({ error: "refused to overwrite" }, 500), "refused to overwrite"],
  ["HTTP error without a message", reply({}, 400), fallback],
  ["malformed 200", raw("<html>"), parseMessage("<html>")],
  ["malformed 502", raw("<html>", 502), parseMessage("<html>")],
  ["204", empty(204), parseMessage("")],
  ["network", offline, "network down"],
  ["null 500", reply(null, 500), "Cannot read properties of null (reading 'error')"],
];

describe("copilot card apply", () => {
  const init = { method: "POST", headers: JSON_HEADERS, body: SAVE_BODY };

  it("posts the selection, stays busy, shows the server message and re-reads status", async () => {
    await mountReady();
    const pending = deferred();
    queues.POST.push(() => pending.promise);
    queues.GET.push(reply({ has9Router: false }));
    await click("Apply");
    expect(button("Apply").disabled).toBe(true);
    expect(settingsCalls()).toEqual([[URL_SETTINGS, init]]);
    await act(async () => { pending.resolve(new Response(JSON.stringify({ message: "written" }))); });
    await settle();
    expect(text()).toContain("written");
    expect(button("Apply").disabled).toBe(false);
    expect(settingsCalls()).toEqual([[URL_SETTINGS, init], [URL_SETTINGS]]);
    expect(badges()).toEqual(["Not configured"]);
  });

  it("falls back to the fixed success label", async () => {
    await mountReady();
    queues.POST.push(reply({})); queues.GET.push(reply(CONFIGURED));
    await click("Apply");
    expect(text()).toContain("Settings applied! Reload VS Code.");
  });

  it.each([
    ...failures("Failed to apply settings"),
    ["null 200", reply(null), "Cannot read properties of null (reading 'message')"],
  ])("reports a %s, skips the re-read and allows a retry", async (_name, outcome, expected) => {
    await mountReady();
    queues.POST.push(outcome);
    await click("Apply");
    expect(text()).toContain(expected);
    expect(button("Apply").disabled).toBe(false);
    expect(settingsCalls()).toHaveLength(1);
    queues.POST.push(reply({ message: "second try" })); queues.GET.push(reply(CONFIGURED));
    await click("Apply");
    expect(text()).toContain("second try");
    expect(text()).not.toContain(expected);
  });
});

describe("copilot card reset", () => {
  const init = { method: "DELETE" };

  it("sends a bare DELETE, clears the selection and re-reads status", async () => {
    await mountReady();
    queues.DELETE.push(reply({ success: true })); queues.GET.push(reply({ has9Router: false }));
    await click("Reset");
    expect(settingsCalls()).toEqual([[URL_SETTINGS, init], [URL_SETTINGS]]);
    expect(text()).toContain("Settings reset successfully!");
    expect(text()).toContain("No models selected");
  });

  it.each([
    ...failures("Failed to reset settings"),
    ["null 200 is still success", reply(null), "Settings reset successfully!"],
  ])("handles a %s", async (name, outcome, expected) => {
    const succeeded = name === "null 200 is still success";
    await mountReady();
    queues.DELETE.push(outcome);
    if (succeeded) queues.GET.push(reply(CONFIGURED));
    await click("Reset");
    expect(text()).toContain(expected);
    expect(text().includes("No models selected")).toBe(succeeded);
    expect(button("Reset").disabled).toBe(false);
    expect(settingsCalls()).toHaveLength(succeeded ? 2 : 1);
  });
});

describe("copilot card best-effort model save", () => {
  it.each([
    ["success", reply({ success: true })], ["HTTP error", reply({ error: "no" }, 500)],
    ["unreadable HTTP error", raw("<html>", 502)], ["unreadable success", raw("<html>")], ["empty success", empty(204)],
  ])("stays silent on %s", async (_name, outcome) => {
    await mountReady();
    queues.POST.push(outcome);
    await click("stub close");
    expect(settingsCalls()).toEqual([[URL_SETTINGS, { method: "POST", headers: JSON_HEADERS, body: SAVE_BODY }]]);
    expect(log).not.toHaveBeenCalled();
    expect(text()).not.toContain("no");
    expect(button("Apply").disabled).toBe(false);
  });

  // The save is fire-and-forget (onClose discards its promise), so the original contract is the
  // header boundary: once fetch resolves the save is done and the reply body is never consumed.
  // A body read here would park the save forever on a slow or endless reply stream.
  it.each([200, 500])("finishes at the headers (%i) without ever reading the reply body", async (status) => {
    const reads = { count: 0 };
    const never = () => { reads.count += 1; return new Promise(() => {}); };
    const headersOnly = {
      ok: status < 400, status, headers: new Headers(JSON_HEADERS),
      json: never, text: never, arrayBuffer: never, blob: never, formData: never,
      clone: () => { reads.count += 1; return headersOnly; },
      get body() { reads.count += 1; return new ReadableStream(); },
      get bodyUsed() { return false; },
    };
    await mountReady();
    queues.POST.push(() => Promise.resolve(headersOnly));
    await click("stub close");
    expect(settingsCalls()).toEqual([[URL_SETTINGS, { method: "POST", headers: JSON_HEADERS, body: SAVE_BODY }]]);
    expect(reads.count).toBe(0);
    expect(log).not.toHaveBeenCalled();
    expect(button("Apply").disabled).toBe(false);
    queues.POST.push(reply({ message: "applied after save" })); queues.GET.push(reply(CONFIGURED));
    await click("Apply");
    expect(text()).toContain("applied after save");
  });

  it("logs only a transport failure", async () => {
    await mountReady();
    queues.POST.push(offline);
    await click("stub close");
    expect(log).toHaveBeenCalledWith("Error saving models:", expect.objectContaining({ message: "network down" }));
  });
});
