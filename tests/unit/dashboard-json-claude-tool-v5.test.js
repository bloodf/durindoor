// @vitest-environment happy-dom
/**
 * The mounted Claude Code card over a stubbed transport: the status read and the
 * settings writes keep their request shapes, status branches and error text.
 */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import useSettingsStore from "@/store/settingsStore";
import ClaudeToolCard from "@/app/(dashboard)/dashboard/cli-tools/components/ClaudeToolCard.js";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const URL_ = "/api/cli-tools/claude-settings";
const SAVED_URL = "http://saved.example/v1";
const installed = { installed: true, has9Router: true, settings: { env: { ANTHROPIC_BASE_URL: SAVED_URL } } };
const tool = { name: "Claude", description: "", defaultModels: [{ alias: "opus", name: "Opus", envKey: "ANTHROPIC_DEFAULT_OPUS_MODEL", defaultValue: "cc/default" }] };

const reply = (body, status = 200) => () => new Response(JSON.stringify(body), { status });
const raw = (text, status = 200) => () => new Response(text, { status });
const rejects = (error) => () => Promise.reject(error);
/** The engine's own message for reading an unparseable body, as the card shows it. */
const parseMessage = (make) => make().json().then(() => { throw new Error("body parsed"); }, (error) => error.message);

let host;
let root;
let fetchMock;
let respond;
let onModelMappingChange;

beforeEach(() => {
  respond = {};
  fetchMock = vi.fn(async (url, options) => {
    if (url === URL_) return respond[options?.method || "GET"]();
    if (url === "/api/settings") return reply({})();
    return reply({ aliases: {} })();
  });
  vi.stubGlobal("fetch", fetchMock);
  onModelMappingChange = vi.fn();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  useSettingsStore.setState({ settings: null, lastFetched: 0, error: null, loading: false });
});

const render = (props = {}) => act(async () => root.render(React.createElement(ClaudeToolCard, {
  tool, baseUrl: "http://127.0.0.1:20128", isExpanded: true, onToggle: () => {}, onModelMappingChange,
  modelMappings: { opus: "cc/chosen" }, apiKeys: [], activeProviders: [], hasActiveProviders: true, ...props,
})));
const text = () => host.textContent;
const button = (label) => [...host.querySelectorAll("button")].find((node) => node.textContent.trim().endsWith(label));
const click = (label) => act(async () => { button(label).click(); });
const statusCalls = (method) => fetchMock.mock.calls.filter(([url, options]) => url === URL_ && (options?.method || "GET") === method);
const mountInstalled = async () => {
  await render({ initialStatus: installed });
  onModelMappingChange.mockClear();
};

describe("Claude status read", () => {
  it("sends a bare read, shows progress, and renders the installed status", async () => {
    let release;
    respond.GET = () => new Promise((resolve) => { release = resolve; });
    await render();
    expect(text()).toContain("Checking Claude CLI...");
    await act(async () => release(reply(installed)()));
    expect(text()).not.toContain("Checking Claude CLI...");
    expect(text()).toContain(SAVED_URL);
    expect(statusCalls("GET")).toEqual([[URL_]]);
  });

  it("renders the parsed payload of a non-OK response", async () => {
    respond.GET = reply(installed, 500);
    await render();
    expect(text()).toContain(SAVED_URL);
    expect(text()).not.toContain("not detected");
  });

  it.each([
    ["malformed 200", raw("{oops")],
    ["malformed 500", raw("<html>", 500)],
    ["empty 200", raw("")],
    ["204", raw(null, 204)],
    ["205", raw(null, 205)],
    ["network failure", rejects(new TypeError("offline"))],
    ["abort", rejects(new DOMException("stopped", "AbortError"))],
  ])("treats a %s as not installed and stops loading", async (_name, response) => {
    respond.GET = response;
    await render();
    expect(text()).toContain("Claude CLI not detected locally");
    expect(text()).not.toContain("Checking Claude CLI...");
  });

  it.each([200, 500])("keeps a JSON null %i as unknown status and reads again on re-expand", async (status) => {
    respond.GET = reply(null, status);
    await render();
    expect(text()).not.toContain("not detected");
    expect(text()).not.toContain("Select Endpoint");
    expect(text()).not.toContain("Checking Claude CLI...");
    respond.GET = reply(installed);
    await render({ isExpanded: false });
    await render();
    expect(text()).toContain(SAVED_URL);
    expect(statusCalls("GET")).toHaveLength(2);
  });
});

describe("Claude settings apply", () => {
  it("posts the same JSON request and reflects the saved env", async () => {
    let release;
    respond.POST = () => new Promise((resolve) => { release = resolve; });
    await mountInstalled();
    await click("Apply");
    expect(button("Apply").disabled).toBe(true);
    await act(async () => release(reply({ success: true })()));
    expect(button("Apply").disabled).toBe(false);
    expect(text()).toContain("Settings applied successfully!");
    expect(text()).toContain("http://127.0.0.1:20128/v1");
    expect(text()).not.toContain(SAVED_URL);
    const [[, options]] = statusCalls("POST");
    expect(options).toEqual({
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        env: { ANTHROPIC_BASE_URL: "http://127.0.0.1:20128/v1", ANTHROPIC_AUTH_TOKEN: "sk_durindoor", ANTHROPIC_DEFAULT_OPUS_MODEL: "cc/chosen" },
        maxContextTokens: "",
      }),
    });
  });

  it("treats a JSON null success body as saved", async () => {
    respond.POST = reply(null);
    await mountInstalled();
    await click("Apply");
    expect(text()).toContain("Settings applied successfully!");
  });

  it.each([
    ["server error", reply({ error: "Not allowed" }, 403), "Not allowed"],
    ["error without a message", reply({}, 500), "Failed to apply settings"],
    ["network failure", rejects(new TypeError("offline")), "offline"],
    ["abort", rejects(new DOMException("stopped", "AbortError")), "stopped"],
    ["JSON null rejection", reply(null, 400), "Cannot read properties of null"],
  ])("shows a %s and keeps the saved status", async (_name, response, shown) => {
    respond.POST = response;
    await mountInstalled();
    await click("Apply");
    expect(text()).toContain(shown);
    expect(text()).toContain(SAVED_URL);
    expect(text()).not.toContain("successfully");
    expect(button("Apply").disabled).toBe(false);
  });

  it.each([
    ["malformed 200", raw("{oops")],
    ["malformed 500", raw("<html>", 500)],
    ["empty 200", raw("")],
    ["204", raw(null, 204)],
  ])("reports the parse failure of a %s instead of success", async (_name, response) => {
    respond.POST = response;
    const expected = await parseMessage(response);
    await mountInstalled();
    await click("Apply");
    expect(text()).toContain(expected);
    expect(text()).toContain(SAVED_URL);
    expect(text()).not.toContain("successfully");
    expect(text()).not.toContain("Failed to apply settings");
  });

  it("clears the previous error when a retry succeeds", async () => {
    respond.POST = reply({ error: "Busy" }, 503);
    await mountInstalled();
    await click("Apply");
    expect(text()).toContain("Busy");
    respond.POST = reply({ success: true });
    await click("Apply");
    expect(text()).not.toContain("Busy");
    expect(text()).toContain("Settings applied successfully!");
  });
});

describe("Claude settings reset", () => {
  it("sends a bare DELETE and restores default mappings", async () => {
    respond.DELETE = reply({ success: true });
    await mountInstalled();
    await click("Reset");
    expect(statusCalls("DELETE")).toEqual([[URL_, { method: "DELETE" }]]);
    expect(onModelMappingChange.mock.calls).toEqual([["opus", "cc/default"]]);
    expect(text()).toContain("Settings reset successfully!");
    expect(button("Reset").disabled).toBe(false);
  });

  it.each([
    ["server error", reply({ error: "Locked" }, 409), "Locked"],
    ["error without a message", reply({}, 500), "Failed to reset settings"],
    ["network failure", rejects(new TypeError("offline")), "offline"],
    ["JSON null rejection", reply(null, 500), "Cannot read properties of null"],
  ])("shows a %s and leaves mappings alone", async (_name, response, shown) => {
    respond.DELETE = response;
    await mountInstalled();
    await click("Reset");
    expect(text()).toContain(shown);
    expect(text()).not.toContain("successfully");
    expect(onModelMappingChange).not.toHaveBeenCalled();
    expect(button("Reset").disabled).toBe(false);
  });

  it.each([
    ["malformed 200", raw("{oops")],
    ["204", raw(null, 204)],
  ])("does not reset mappings after a %s", async (_name, response) => {
    respond.DELETE = response;
    const expected = await parseMessage(response);
    await mountInstalled();
    await click("Reset");
    expect(text()).toContain(expected);
    expect(text()).not.toContain("successfully");
    expect(onModelMappingChange).not.toHaveBeenCalled();
  });
});
