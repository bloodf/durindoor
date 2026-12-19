// @vitest-environment happy-dom
/** Mounted production OpenCode card with the real shared JSON client; fetch is an inert mock. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import OpenCodeToolCard from "@/app/(dashboard)/dashboard/cli-tools/components/OpenCodeToolCard.js";

// The barrel pulls the whole dashboard; only the picker's callbacks matter to this card.
vi.mock("@/shared/components", async () => {
  const { createElement } = await import("react");
  return {
    ModelSelectModal: ({ isOpen, onClose, title }) =>
      isOpen ? createElement("button", { type: "button", onClick: onClose }, `Close ${title}`) : null,
    ManualConfigModal: () => null,
  };
});
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("@/app/(dashboard)/dashboard/cli-tools/components/BaseUrlSelect", () => ({ default: () => null }));
vi.mock("@/app/(dashboard)/dashboard/cli-tools/components/ApiKeySelect", () => ({ default: () => null }));

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const URL_SETTINGS = "/api/cli-tools/opencode-settings";
const NOT_DETECTED = "OpenCode CLI not detected locally";
const installed = { installed: true, has9Router: true, opencode: { models: ["a/one", "b/two words"], activeModel: "a/one" } };

// Real Response objects, so empty and malformed bodies fail exactly as they do in the browser.
const reply = (body, status = 200) => () => new Response(JSON.stringify(body), { status });
const html = (status = 200) => () => new Response("<html>", { status });
const empty = (status) => () => new Response(null, { status });
const offline = () => { throw new TypeError("offline"); };
const parseMessage = (make) => make().json().then(() => { throw new Error("parsed"); }, (error) => error.message);
const nullRead = (key) => { try { return null[key]; } catch (error) { return error.message; } };
// Headers arrive but the body never completes; every body accessor counts into bodyReads.
const never = () => new Promise(() => {});
const stalled = (status) => () => {
  const read = () => { bodyReads += 1; return never(); };
  return {
    ok: status >= 200 && status < 300, status, statusText: "", headers: new Headers(),
    get body() { bodyReads += 1; return new ReadableStream({ pull: never }); },
    json: read, text: read, blob: read, arrayBuffer: read, formData: read,
  };
};
const json = (method, body) => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

let root, container, fetchMock, logged, handlers, bodyReads;

const settingsCalls = () => fetchMock.mock.calls.filter(([url]) => url.startsWith(URL_SETTINGS));
const writes = () => settingsCalls().filter((call) => call.length > 1);
const reads = () => settingsCalls().filter((call) => call.length === 1);
const text = () => container.textContent;
const button = (match) => [...container.querySelectorAll("button")]
  .find((node) => node.getAttribute("aria-label") === match || node.title === match || node.textContent.endsWith(match));
const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
const click = async (match) => {
  await act(async () => { button(match).click(); });
  await settle();
};
const chips = () => ["a/one", "b/two words"].filter((model) => button(`Remove model ${model}`));
const activeLine = () => text().includes("Active: a/one");

async function mount(read = reply(installed), initialStatus, keyRequired = false) {
  handlers.GET = read;
  await act(async () => root.render(React.createElement(OpenCodeToolCard, {
    tool: { name: "OpenCode", description: "cli" },
    isExpanded: true,
    onToggle: () => {},
    baseUrl: "http://gateway.test",
    apiKeys: [],
    activeProviders: [{ provider: "a" }],
    cloudEnabled: false,
    keyRequired,
    initialStatus,
  })));
  await settle();
}

beforeEach(() => {
  handlers = {};
  bodyReads = 0;
  fetchMock = vi.fn(async (url, init) => {
    if (url === "/api/models/alias") return reply({ aliases: {} })();
    return handlers[init?.method ?? "GET"]();
  });
  vi.stubGlobal("fetch", fetchMock);
  logged = vi.spyOn(console, "log").mockImplementation(() => {});
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("status read", () => {
  it("sends a bare GET, shows progress while pending and then the installed controls", async () => {
    let release;
    await mount(() => new Promise((resolve) => { release = resolve; }));
    expect(text()).toContain("Checking OpenCode CLI...");
    await act(async () => release(reply(installed)()));
    await settle();
    expect(reads()).toEqual([[URL_SETTINGS]]);
    expect(text()).not.toContain("Checking OpenCode CLI...");
    expect(chips()).toEqual(["a/one", "b/two words"]);
    expect(activeLine()).toBe(true);
  });

  it("keeps the chosen active model and cleared subagent across status updates", async () => {
    const snapshot = { ...installed, config: { agent: { explorer: { model: "9router/provider/fast" } } } };
    await mount(reply(snapshot));
    const subagent = () => container.querySelector('[aria-label="Subagent model"]');
    expect(subagent().value).toBe("provider/fast");
    await click("Clear subagent model");
    await click("Click to set as active");
    await mount(undefined, { ...snapshot, opencode: { models: ["a/one"], activeModel: "a/one" } });
    expect(chips()).toEqual(["a/one", "b/two words"]);
    expect(text()).toContain("Active: b/two words");
    expect(subagent().value).toBe("");
    expect(reads()).toEqual([[URL_SETTINGS]]);
    expect(fetchMock.mock.calls.filter(([url]) => url === "/api/models/alias")).toHaveLength(1);
  });

  it("keeps the picker selection local when a required key is missing", async () => {
    await mount(reply(installed), undefined, true);
    expect(button("Apply").disabled).toBe(true);
    await click("Add Model");
    await click("Close Add Model for OpenCode");
    expect(chips()).toEqual(installed.opencode.models);
    expect(writes()).toEqual([]);
  });

  it("renders the parsed payload of a rejected read", async () => {
    await mount(reply(installed, 500));
    expect(chips()).toEqual(["a/one", "b/two words"]);
    expect(text()).not.toContain(NOT_DETECTED);
  });

  it.each([
    ["error payload", reply({ error: "Failed to check opencode settings" }, 500)],
    ["malformed success", html()],
    ["malformed rejection", html(502)],
    ["empty 204", empty(204)],
    ["empty 205", empty(205)],
    ["network failure", offline],
  ])("falls back to not detected and clears loading: %s", async (_name, read) => {
    await mount(read);
    expect(text()).toContain(NOT_DETECTED);
    expect(text()).not.toContain("Checking OpenCode CLI...");
  });

  it.each([200, 500])("keeps a JSON null %s reply distinct from a failed read", async (status) => {
    await mount(reply(null, status));
    expect(reads()).toEqual([[URL_SETTINGS]]);
    expect(text()).not.toContain(NOT_DETECTED);
    expect(text()).not.toContain("Checking OpenCode CLI...");
    expect(button("Apply")).toBeUndefined();
  });
});

const applyBody = {
  baseUrl: "http://gateway.test/v1",
  apiKey: "sk_durindoor",
  models: ["a/one", "b/two words"],
  activeModel: "a/one",
  subagentModel: "",
};

describe.each([
  ["Apply", "POST", json("POST", applyBody), "Settings applied successfully!", "Failed to apply settings"],
  ["Reset", "DELETE", { method: "DELETE" }, "Settings reset successfully!", "Failed to reset settings"],
])("%s", (label, method, init, success, fallback) => {
  it.each([reply({ success: true }), reply(null)])("sends the original request, reports success and re-reads status (%#)", async (response) => {
    await mount();
    handlers.GET = reply({ ...installed, opencode: undefined });
    handlers[method] = response;
    await click(label);
    expect(writes()).toEqual([[URL_SETTINGS, init]]);
    expect(text()).toContain(success);
    expect(reads()).toHaveLength(2);
    expect(chips()).toEqual(label === "Reset" ? [] : ["a/one", "b/two words"]);
  });

  it.each([
    ["server error text", reply({ error: "boom" }, 400), () => "boom"],
    ["no error field", reply({}, 500), () => fallback],
    ["JSON null rejection", reply(null, 500), () => nullRead("error")],
    ["malformed success", html(), () => parseMessage(html())],
    ["malformed rejection", html(502), () => parseMessage(html(502))],
    ["empty 204", empty(204), () => parseMessage(empty(204))],
    ["empty 205", empty(205), () => parseMessage(empty(205))],
    ["network failure", offline, () => "offline"],
  ])("keeps the selection and allows a retry after %s", async (_name, response, expected) => {
    await mount();
    handlers[method] = response;
    await click(label);
    expect(text()).toContain(await expected());
    expect(text()).not.toContain(success);
    expect(chips()).toEqual(["a/one", "b/two words"]);
    expect(reads()).toHaveLength(1);
    expect(button(label).disabled).toBe(false);
    handlers[method] = reply({ success: true });
    await click(label);
    expect(text()).toContain(success);
    expect(writes()).toHaveLength(2);
  });

  it("disables the button until the reply settles", async () => {
    await mount();
    let release;
    handlers[method] = () => new Promise((resolve) => { release = resolve; });
    await click(label);
    expect(button(label).disabled).toBe(true);
    await act(async () => release(reply({ error: "late" }, 409)()));
    await settle();
    expect(button(label).disabled).toBe(false);
    expect(text()).toContain("late");
  });
});

describe.each([
  ["clear active model", "Click to clear active model", "PATCH", [URL_SETTINGS, json("PATCH", { clearActiveModel: true })], "Error clearing active model:", ["a/one", "b/two words"]],
  ["remove model", "Remove model a/one", "DELETE", [`${URL_SETTINGS}?model=a%2Fone`, { method: "DELETE" }], "Error removing model:", ["b/two words"]],
])("%s", (_name, control, method, call, logLabel, remaining) => {
  it.each([reply({ success: true }), reply(null), html(), empty(204)])("acts on an OK status whatever the body holds (%#)", async (response) => {
    await mount();
    handlers.GET = reply({ installed: true, has9Router: true });
    handlers[method] = response;
    await click(control);
    expect(writes()).toEqual([call]);
    expect(activeLine()).toBe(false);
    expect(chips()).toEqual(remaining);
    expect(reads()).toHaveLength(2);
    expect(logged).not.toHaveBeenCalled();
  });

  it.each([reply({ error: "no" }, 500), reply(null, 400), html(502)])("silently keeps the selection on a rejection (%#)", async (response) => {
    await mount();
    handlers[method] = response;
    await click(control);
    expect(activeLine()).toBe(true);
    expect(chips()).toEqual(["a/one", "b/two words"]);
    expect(reads()).toHaveLength(1);
    expect(logged).not.toHaveBeenCalled();
  });

  // The original card branched on res.ok alone; waiting for a reply body it never used could stall the UI forever.
  it("acts on OK headers without waiting for or reading the body", async () => {
    await mount();
    handlers.GET = reply({ installed: true, has9Router: true });
    handlers[method] = stalled(200);
    await click(control);
    expect(writes()).toEqual([call]);
    expect(activeLine()).toBe(false);
    expect(chips()).toEqual(remaining);
    expect(reads()).toHaveLength(2);
    expect(bodyReads).toBe(0);
    expect(logged).not.toHaveBeenCalled();
  });

  it("settles a rejection on its headers without reading the body", async () => {
    await mount();
    handlers[method] = stalled(500);
    await click(control);
    expect(activeLine()).toBe(true);
    expect(chips()).toEqual(["a/one", "b/two words"]);
    expect(reads()).toHaveLength(1);
    expect(bodyReads).toBe(0);
    expect(logged).not.toHaveBeenCalled();
  });

  it("logs a network failure and keeps the selection", async () => {
    await mount();
    handlers[method] = offline;
    await click(control);
    expect(activeLine()).toBe(true);
    expect(chips()).toEqual(["a/one", "b/two words"]);
    expect(logged).toHaveBeenCalledExactlyOnceWith(logLabel, expect.objectContaining({ message: "offline" }));
  });
});

describe("save on closing the model picker", () => {
  const save = async (response) => {
    await mount();
    handlers.POST = response;
    await click("Add Model");
    await click("Close Add Model for OpenCode");
  };

  it.each([reply({ success: true }), html(), empty(204), reply({ error: "no" }, 500), reply(null, 400), html(502)])("posts the selection and ignores the reply (%#)", async (response) => {
    await save(response);
    expect(writes()).toEqual([[URL_SETTINGS, json("POST", applyBody)]]);
    expect(logged).not.toHaveBeenCalled();
    expect(chips()).toEqual(["a/one", "b/two words"]);
    expect(reads()).toHaveLength(1);
  });

  // The original save awaited only fetch; the reply body is never consumed.
  it.each([200, 500])("never reads the body of a %s reply", async (status) => {
    await save(stalled(status));
    expect(writes()).toEqual([[URL_SETTINGS, json("POST", applyBody)]]);
    expect(bodyReads).toBe(0);
    expect(logged).not.toHaveBeenCalled();
  });

  it("logs only a network failure", async () => {
    await save(offline);
    expect(logged).toHaveBeenCalledExactlyOnceWith("Error saving models:", expect.objectContaining({ message: "offline" }));
  });
});
