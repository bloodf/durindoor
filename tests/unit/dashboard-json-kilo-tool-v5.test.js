// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { fireEvent, getByLabelText, getByRole } from "@testing-library/dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UPDATER_CONFIG } from "../../src/shared/constants/config.js";
import KiloToolCard from "../../src/app/(dashboard)/dashboard/cli-tools/components/KiloToolCard.js";

// Keep the real card, selectors and shared API client. The modal barrel and image loader are unrelated.
vi.mock("@/shared/components", () => ({ ModelSelectModal: () => null, ManualConfigModal: () => null }));
vi.mock("next/image", () => ({ default: () => null }));

const URL_SETTINGS = "/api/cli-tools/kilo-settings";
const URL_ALIASES = "/api/models/alias";
const installed = { installed: true, has9Router: false };
const configured = { installed: true, has9Router: true };

const reply = (body, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  statusText: "",
  json: () => (body instanceof Error ? Promise.reject(body) : Promise.resolve(body)),
});
const badJson = () => new SyntaxError("bad JSON");
const deferred = () => {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
};

let root, host, fetchMock, queue;
const settingsCalls = () => fetchMock.mock.calls.filter(([url]) => url === URL_SETTINGS);
const text = () => host.textContent;
const button = (name) => getByRole(host, "button", { name: new RegExp(`${name}$`) });
const modelInput = () => getByLabelText(host, "Model ID");

async function render(props = {}) {
  await act(async () => root.render(React.createElement(KiloToolCard, {
    tool: { name: "Kilo Code", description: "Kilo" },
    isExpanded: true,
    onToggle: () => {},
    baseUrl: "http://gate.test",
    apiKeys: [],
    activeProviders: [],
    cloudEnabled: false,
    ...props,
  })));
}
async function click(name) { await act(async () => { fireEvent.click(button(name)); }); }
async function typeModel(value) { await act(async () => { fireEvent.change(modelInput(), { target: { value } }); }); }
async function renderReady() {
  await render({ initialStatus: installed });
  await typeModel("provider/model");
}
/** Queue settings responses in call order; an Error entry is a transport rejection. */
function answer(...responses) { queue.push(...responses); }

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  queue = [];
  fetchMock = vi.fn((url) => {
    if (url === URL_ALIASES) return Promise.resolve(reply({ aliases: {} }));
    if (url !== URL_SETTINGS || !queue.length) return Promise.reject(new Error(`unexpected request: ${url}`));
    const next = queue.shift();
    return next instanceof Error ? Promise.reject(next) : Promise.resolve(next);
  });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe("Kilo status read", () => {
  it("sends a bare read and clears the checking state once the status arrives", async () => {
    const pending = deferred();
    answer(pending.promise);
    await render();
    expect(text()).toContain("Checking Kilo Code...");
    await act(async () => pending.resolve(reply(configured)));
    expect(text()).not.toContain("Checking Kilo Code...");
    expect(text()).toContain("Connected");
    expect(settingsCalls()).toEqual([[URL_SETTINGS]]);
  });

  it("loads aliases once per expansion and retires a read superseded by parent status", async () => {
    const pending = deferred();
    answer(pending.promise);
    await render();
    await render({ initialStatus: installed });
    await typeModel("draft/model");
    await render({ initialStatus: configured });
    await act(async () => pending.resolve(reply({ installed: false })));
    expect(text()).toContain("Connected");
    expect(modelInput().value).toBe("draft/model");
    const aliases = () => fetchMock.mock.calls.filter(([url]) => url === URL_ALIASES);
    expect(aliases()).toHaveLength(1);
    await render({ initialStatus: configured, isExpanded: false });
    await render({ initialStatus: configured });
    expect(aliases()).toHaveLength(2);
    expect(settingsCalls()).toEqual([[URL_SETTINGS]]);
  });

  it.each([409, 500])("renders the parsed body of a %s response", async (status) => {
    answer(reply(configured, status));
    await render();
    expect(text()).toContain("Connected");
    expect(text()).not.toContain("Kilo Code not detected locally");
  });

  it.each([
    ["malformed success", reply(badJson())],
    ["malformed failure", reply(badJson(), 500)],
    ["empty 204", reply(badJson(), 204)],
    ["empty 205", reply(badJson(), 205)],
    ["network rejection", new TypeError("offline")],
    ["abort", new DOMException("aborted", "AbortError")],
  ])("reports %s as not detected", async (_name, response) => {
    answer(response);
    await render();
    expect(text()).toContain("Kilo Code not detected locally");
    expect(text()).not.toContain("Checking Kilo Code...");
  });

  it.each([200, 500])("keeps a JSON null body from a %s response as no status and reads again on reopen", async (status) => {
    answer(reply(null, status), reply(configured));
    await render();
    expect(text()).not.toContain("Kilo Code not detected locally");
    expect(text()).not.toContain("Checking Kilo Code...");
    await render({ isExpanded: false });
    await render();
    expect(settingsCalls()).toHaveLength(2);
    expect(text()).toContain("Connected");
  });
});

describe("Kilo apply and reset", () => {
  const applyInit = {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ baseUrl: `http://127.0.0.1:${UPDATER_CONFIG.appPort}/v1`, apiKey: "sk_durindoor", model: "provider/model" }),
  };

  it("posts the unchanged request, holds loading, then refreshes the status", async () => {
    await renderReady();
    const pending = deferred();
    answer(pending.promise, reply(configured));
    await click("Apply");
    expect(button("Apply").disabled).toBe(true);
    expect(settingsCalls()).toEqual([[URL_SETTINGS, applyInit]]);
    await act(async () => pending.resolve(reply({ success: true })));
    expect(text()).toContain("Settings applied successfully!");
    expect(text()).toContain("Connected");
    expect(button("Apply").disabled).toBe(false);
    expect(settingsCalls()[1]).toEqual([URL_SETTINGS]);
  });

  it("deletes without headers or body, clears the model and refreshes the status", async () => {
    await renderReady();
    const pending = deferred();
    answer(pending.promise, reply(installed));
    await click("Reset");
    expect(button("Reset").disabled).toBe(true);
    await act(async () => pending.resolve(reply({ success: true })));
    expect(text()).toContain("Settings reset successfully!");
    expect(modelInput().value).toBe("");
    expect(button("Reset").disabled).toBe(false);
    expect(settingsCalls()).toEqual([[URL_SETTINGS, { method: "DELETE" }], [URL_SETTINGS]]);
  });

  describe.each([
    ["Apply", "Failed to apply settings", "Settings applied successfully!"],
    ["Reset", "Failed to reset settings", "Settings reset successfully!"],
  ])("%s", (action, fallback, success) => {
    it.each([
      ["server error text", reply({ error: "foreign owner" }, 409), "foreign owner"],
      ["fixed label", reply({}, 500), fallback],
      ["JSON null failure", reply(null, 500), "Cannot read properties of null (reading 'error')"],
      ["malformed success", reply(badJson()), "bad JSON"],
      ["malformed failure", reply(badJson(), 500), "bad JSON"],
      ["empty 204", reply(new SyntaxError("empty body"), 204), "empty body"],
      ["empty 205", reply(new SyntaxError("empty body"), 205), "empty body"],
      ["network rejection", new TypeError("offline"), "offline"],
      ["abort", new DOMException("aborted", "AbortError"), "aborted"],
    ])("reports %s, keeps the model, skips the refresh and allows a retry", async (_name, response, message) => {
      await renderReady();
      answer(response);
      await click(action);
      expect(text()).toContain(message);
      expect(text()).not.toContain(success);
      expect(modelInput().value).toBe("provider/model");
      expect(button(action).disabled).toBe(false);
      expect(settingsCalls()).toHaveLength(1);
      answer(reply({ success: true }), reply(installed));
      await click(action);
      expect(text()).toContain(success);
      expect(text()).not.toContain(message);
    });

    it("treats a JSON null success body as success", async () => {
      await renderReady();
      answer(reply(null), reply(installed));
      await click(action);
      expect(text()).toContain(success);
      expect(settingsCalls()).toHaveLength(2);
    });
  });
});
