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

  it("reports a 503 safely and retries only the read on Check again", async () => {
    respond.GET = reply({ error: "fixture-only" }, 503);
    await render();
    expect(text()).not.toContain("not detected locally");
    expect(text()).not.toContain("How to install");
    expect(text()).not.toContain("fixture-only");
    expect(host.querySelector('[role="alert"]')?.textContent).toBe("Installation status unavailable.");
    expect(button("Manual Config")).toBeTruthy();
    expect(button("Apply")).toBeUndefined();
    respond.GET = reply(installed);
    await click("Check again");
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(text()).toContain(SAVED_URL);
    expect(fetchMock.mock.calls.filter(([url]) => url === URL_)).toEqual([[URL_], [URL_]]);
  });

  it("offers installation help for confirmed absence", async () => {
    respond.GET = reply({ installed: false });
    await render();
    expect(text()).toContain("Claude CLI not detected locally");
    expect(text()).toContain("How to install");
    expect(host.querySelector('[role="alert"]')).toBeNull();
  });

  it.each([
    ["missing installation flag", reply({})],
    ["non-boolean installation flag", reply({ installed: "false" })],
    ["failed absence check", reply({ installed: false }, 503)],
    ["malformed 200", raw("{oops")],
    ["malformed 500", raw("<html>", 500)],
    ["empty 200", raw("")],
    ["204", raw(null, 204)],
    ["205", raw(null, 205)],
    ["network failure", rejects(new TypeError("offline"))],
    ["abort", rejects(new DOMException("stopped", "AbortError"))],
  ])("treats a %s as unknown and stops loading", async (_name, response) => {
    respond.GET = response;
    await render();
    expect(text()).not.toContain("Claude CLI not detected locally");
    expect(host.querySelector('[role="alert"]')?.textContent).toBe("Installation status unavailable.");
    expect(text()).not.toContain("How to install");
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
    ["JSON null rejection", reply(null, 400), "Failed to apply settings"],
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
    expect(text()).not.toContain(SAVED_URL);
    expect(text()).toContain("Not configured");
    expect(button("Reset").disabled).toBe(true);
  });

  it.each([
    ["server error", reply({ error: "Locked" }, 409), "Locked"],
    ["error without a message", reply({}, 500), "Failed to reset settings"],
    ["network failure", rejects(new TypeError("offline")), "offline"],
    ["JSON null rejection", reply(null, 500), "Failed to reset settings"],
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

it("blocks overlapping apply and reset, then allows resetting a fresh configuration", async () => {
  let finish;
  respond.POST = () => new Promise((resolve) => { finish = resolve; });
  await render({ initialStatus: { installed: true, has9Router: false, settings: { env: {} } } });
  expect(button("Reset").disabled).toBe(true);
  await act(async () => { button("Apply").click(); button("Apply").click(); });
  expect(statusCalls("POST")).toHaveLength(1);
  expect(button("Reset").disabled).toBe(true);
  await act(async () => finish(reply({ success: true })()));
  expect(button("Reset").disabled).toBe(false);
  expect(text()).toContain("Connected");
});

it("shows the full model ID without changing the draft and keeps editing, clearing and selection available", async () => {
  const id = "cc/claude-haiku-4-5-20251001";
  const props = { initialStatus: installed, modelMappings: { opus: id } };
  await render(props);
  onModelMappingChange.mockClear();
  const field = host.querySelector('input[aria-label="Opus model"]');
  expect(field.value).toBe(id);
  expect(field.title).toBe(id);
  expect(host.querySelector('input[type="password"]').hasAttribute("title")).toBe(false);
  expect(onModelMappingChange).not.toHaveBeenCalled();

  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(field, "cc/custom");
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(onModelMappingChange).toHaveBeenCalledWith("opus", "cc/custom");
  await act(async () => host.querySelector('button[aria-label="Clear Opus model"]').click());
  expect(onModelMappingChange).toHaveBeenLastCalledWith("opus", "");
  await render({ ...props, modelMappings: { opus: "" } });
  expect(field.hasAttribute("title")).toBe(false);
  expect(host.querySelector('button[aria-label="Clear Opus model"]')).toBeNull();
  expect(host.querySelector('button[aria-label="Select model for Opus"]').disabled).toBe(false);
});

/**
 * Layout gap between measured widths, checked on the real mounted field.
 *
 * Measured (Chrome, evidence/review21-L.json, cli-320-before.json): the 28-char Haiku ID needs 177px of
 * input content; both 44px buttons sit 4px apart; at 320px the model row is 258px wide (stacked, 236px
 * input) and at 375px it is 313px (input 213px, 191px content, buttons at +8px gap).
 * Deduced from the compiled CSS (review21 assets/iframe-*.css): `@[Nrem]` is a container query on the
 * row's own inline size, rem = 16px, and `@max-[Nrem]` is its exact complement (`not (width>=Nrem)`).
 * Between the first breakpoint and 30rem the row is two columns, so the ID gets
 * width - 2*44 - 4 - 8 - 22. At the old 18rem (288px) that was 166px < 177px: an ID cut off in a
 * 288..298px panel (a 360px viewport leaves 298px, 176px). The first breakpoint must start where that
 * space is enough; below it the ID keeps its own full line.
 */
it("keeps the whole default model ID readable at every width of the model row", async () => {
  const id = "cc/claude-haiku-4-5-20251001";
  await render({ initialStatus: installed, modelMappings: { opus: id } });
  const input = host.querySelector('input[aria-label="Opus model"]');
  const grid = input.closest(".grid");
  const [label, arrow, cell, actions] = grid.children;
  expect(cell.contains(input)).toBe(true);
  expect(actions.querySelector('button[aria-label="Clear Opus model"]')).toBeTruthy();
  expect(id).toHaveLength(28);

  const REM = 16;
  const NEEDED = 177;
  const BUTTON = 44;
  const SELECT_MODEL_BUTTON = 121;
  const ROW_320 = 258;
  const ROW_375 = 313;
  const classes = (node) => [...node.classList];
  const spacing = (node, name) => Number(classes(node).find((token) => token.startsWith(`${name}-`)).split("-").pop()) * 4;
  const rem = (node, variant, utility, prefix = "") => {
    const match = classes(node).map((token) => token.match(new RegExp(`^@${prefix}\\[([\\d.]+)rem\\]/cli-model:${utility}$`))).find(Boolean);
    expect(match, `${variant} ${utility}`).toBeTruthy();
    return Number(match[1]);
  };

  // The stacked arrangement is one switch: all four moves must pivot on the same width.
  const first = rem(label, "label", "col-span-full");
  expect([rem(cell, "input", "col-span-1"), rem(actions, "actions", "col-start-2", "max-"), rem(actions, "actions", "row-start-1", "max-")])
    .toEqual([first, first, first]);
  const wide = rem(grid, "grid", "grid-cols-\\[7rem_auto_minmax\\(0,1fr\\)_auto\\]");
  const named = rem(host.querySelector("button[aria-label='Select model for Opus'] span.hidden"), "name", "inline");

  const gapX = spacing(grid, "gap-x");
  const gapButtons = spacing(actions, "gap");
  const chrome = 2 * spacing(input, "px") + 2;
  const labelColumn = 7 * REM;
  const arrowColumn = Number(arrow.className.match(/text-\[(\d+)px\]/)[1]);
  const buttons = (select) => BUTTON + gapButtons + select;
  /** Input content width the compiled CSS leaves at a given row width. */
  const content = (row) => {
    if (row < first * REM) return row - chrome;
    if (row < wide * REM) return row - buttons(BUTTON) - gapX - chrome;
    const select = row < named * REM ? BUTTON : SELECT_MODEL_BUTTON;
    return row - labelColumn - arrowColumn - buttons(select) - 3 * gapX - chrome;
  };

  // The model reproduces the screenshots before it is trusted for the gap.
  expect(chrome).toBe(22);
  expect(content(ROW_320)).toBe(236);
  expect(content(ROW_375)).toBe(191);
  expect(wide).toBeGreaterThan(first);
  expect(named).toBeGreaterThan(wide);

  const clipped = [];
  for (let row = ROW_320; row <= 1000; row++) {
    if (content(row) >= NEEDED) continue;
    const last = clipped.at(-1);
    if (last && last[1] === row - 1) last[1] = row;
    else clipped.push([row, row]);
  }
  expect(clipped).toEqual([]);
});

it("requires an explicitly supplied key when the local gateway enforces authentication", async () => {
  await render({ initialStatus: installed, keyRequired: true });
  expect(button("Apply").disabled).toBe(true);
  expect(host.querySelector('a[href="/dashboard/keys"]')).toBeTruthy();
  expect(statusCalls("POST")).toHaveLength(0);
  const field = host.querySelector('input[type="password"]');
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(field, "sk-explicit");
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(button("Apply").disabled).toBe(false);
  respond.POST = reply({ success: true });
  await click("Apply");
  expect(JSON.parse(statusCalls("POST")[0][1].body).env.ANTHROPIC_AUTH_TOKEN).toBe("sk-explicit");
});

it("keeps the context draft when a newer snapshot replaces a pending read", async () => {
  let release;
  respond.GET = () => new Promise((resolve) => { release = resolve; });
  await render();
  await render({ initialStatus: installed });
  const context = () => host.querySelector('[role="combobox"][aria-label="Context window"]');
  for (const key of ["Home", "ArrowDown", "ArrowDown", "Enter"]) {
    await act(async () => { context().dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })); });
  }
  await render({ initialStatus: { ...installed } });
  await act(async () => release(reply({ installed: false })()));
  expect(context().textContent).toContain("300K");
  expect(statusCalls("POST")).toHaveLength(0);
});
