// @vitest-environment happy-dom
// Mounted ClineToolCard over a mocked transport; the card and the shared API client are real.
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { fireEvent, getByLabelText, getByRole } from "@testing-library/dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Keep the shared-components barrel and next/image out of the module graph. The endpoint
// picker is stubbed so the request body follows the `baseUrl` prop.
vi.mock("../../src/app/(dashboard)/dashboard/cli-tools/components/BaseUrlSelect.js", () => ({ default: () => null }));
vi.mock("@/shared/components", () => ({ ModelSelectModal: () => null, ManualConfigModal: ({ isOpen, configs }) => isOpen ? configs.map(({ content }) => content).join("\n") : null }));
vi.mock("next/image", () => ({ default: () => null }));

import ClineToolCard from "../../src/app/(dashboard)/dashboard/cli-tools/components/ClineToolCard.js";

const URL_PATH = "/api/cli-tools/cline-settings";
const INSTALLED = { installed: true, has9Router: false, settings: { openAiBaseUrl: "http://current.test", openAiModelId: "prov/model" } };
const reply = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, statusText: "", json: async () => body });
// A real Response, so an empty body fails to parse exactly as it does in a browser.
const empty = (status) => new Response(null, { status });
const malformed = (status = 200) => new Response("<html>oops", { status });
const parserMessage = async (response) => response.json().then(() => null, (error) => error.message);

let root, host, statusReplies, writeReplies, fetchMock;

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  statusReplies = [];
  writeReplies = [];
  fetchMock = vi.fn(async (url, init) => {
    if (url === "/api/models/alias") return reply({ aliases: {} });
    if (url !== URL_PATH) throw new Error(`Unexpected request: ${url}`);
    const next = init?.method ? writeReplies.shift() : statusReplies.length ? statusReplies.shift() : reply(INSTALLED);
    if (next instanceof Error) throw next;
    return next;
  });
  vi.stubGlobal("fetch", fetchMock);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
async function mount(props = {}) {
  await act(async () => root.render(React.createElement(ClineToolCard, {
    tool: { name: "Cline", description: "Cline CLI" },
    isExpanded: true,
    onToggle: () => {},
    baseUrl: "http://gateway.test",
    apiKeys: [],
    activeProviders: [],
    cloudEnabled: false,
    ...props,
  })));
  await settle();
}
const button = (name) => getByRole(host, "button", { name: new RegExp(`${name}$`) });
const click = async (name) => { await act(async () => fireEvent.click(button(name))); await settle(); };
const modelInput = () => getByLabelText(host, "Model ID");
const settingsCalls = () => fetchMock.mock.calls.filter(([url]) => url === URL_PATH);
const writes = () => settingsCalls().filter(([, init]) => init?.method);
const text = () => host.textContent;
const deferred = () => {
  let resolve;
  return { promise: new Promise((done) => { resolve = done; }), resolve };
};

describe("ClineToolCard status read", () => {
  it("sends a bare GET, shows the check in progress and renders the settings", async () => {
    const pending = deferred();
    statusReplies.push(pending.promise);
    await mount();
    expect(text()).toContain("Checking Cline...");
    expect(settingsCalls()).toEqual([[URL_PATH]]);

    await act(async () => pending.resolve(reply(INSTALLED)));
    await settle();
    expect(text()).not.toContain("Checking Cline...");
    expect(text()).toContain("http://current.test");
    expect(modelInput().value).toBe("prov/model");
  });

  it("keeps edits and explicit clears across newer snapshots and a stale GET", async () => {
    const pending = deferred();
    statusReplies.push(pending.promise);
    await mount();
    await mount({ initialStatus: INSTALLED });
    await act(async () => fireEvent.change(modelInput(), { target: { value: "draft/model" } }));
    await mount({ initialStatus: { ...INSTALLED } });
    await act(async () => pending.resolve(reply({ installed: false })));
    await settle();
    expect(modelInput().value).toBe("draft/model");
    await click("Clear model");
    await mount({ initialStatus: { ...INSTALLED } });
    expect(modelInput().value).toBe("");
    expect(settingsCalls()).toEqual([[URL_PATH]]);
    expect(fetchMock.mock.calls.filter(([url]) => url === "/api/models/alias")).toHaveLength(1);
  });

  it("redacts the manual example while preserving the submitted key and signed endpoint", async () => {
    await mount({ baseUrl: "https://gateway.test/v1///?token=example" });
    await act(async () => fireEvent.change(getByLabelText(host, "API key"), { target: { value: "test-key" } }));
    await click("Manual Config");
    expect(text()).toContain("<ENDPOINT_URL>");
    expect(text()).toContain("<API_KEY_FROM_DASHBOARD>");
    expect(text()).not.toMatch(/test-key|token=example/);
    writeReplies.push(reply({}));
    await click("Apply");
    expect(JSON.parse(writes()[0][1].body)).toEqual({
      baseUrl: "https://gateway.test/v1?token=example", apiKey: "test-key", model: "prov/model",
    });
  });

  it("applies the parsed payload of a non-OK response", async () => {
    statusReplies.push(reply(INSTALLED, 409));
    await mount();
    expect(text()).toContain("http://current.test");
    expect(text()).not.toContain("Cline not detected locally");
  });

  it.each([
    ["an HTTP error object", () => reply({ error: "Failed to check cline settings" }, 500)],
    ["malformed JSON", () => malformed()],
    ["an empty 204", () => empty(204)],
    ["an empty 205", () => empty(205)],
    ["a network failure", () => new TypeError("offline")],
  ])("reports Cline as not detected for %s", async (_label, make) => {
    statusReplies.push(make());
    await mount();
    expect(text()).toContain("Cline not detected locally");
    expect(text()).not.toContain("Checking Cline...");
  });

  it.each([200, 500])("keeps a JSON null body (%i) distinct from a failed read", async (status) => {
    statusReplies.push(reply(null, status));
    await mount();
    expect(text()).not.toContain("Cline not detected locally");
    expect(text()).not.toContain("Select Endpoint");
    expect(text()).not.toContain("Checking Cline...");
  });
});

describe.each([
  {
    action: "Apply",
    success: "Settings applied successfully!",
    fallback: "Failed to apply settings",
    init: {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ baseUrl: "http://gateway.test/v1", apiKey: "sk_durindoor", model: "prov/model" }),
    },
    modelAfterSuccess: "prov/model",
  },
  {
    action: "Reset",
    success: "Settings reset successfully!",
    fallback: "Failed to reset settings",
    init: { method: "DELETE" },
    modelAfterSuccess: "",
  },
])("ClineToolCard $action", ({ action, success, fallback, init, modelAfterSuccess }) => {
  it("preserves the request, shows progress and re-reads status on success", async () => {
    await mount();
    const pending = deferred();
    writeReplies.push(pending.promise);
    const refresh = deferred();
    statusReplies.push(refresh.promise);
    const reads = settingsCalls().length;

    await click(action);
    expect(button(action).disabled).toBe(true);
    expect(writes()).toEqual([[URL_PATH, init]]);
    expect(settingsCalls()).toHaveLength(reads + 1);

    await act(async () => pending.resolve(reply({ success: true })));
    await settle();
    expect(settingsCalls().at(-1)).toEqual([URL_PATH]);
    expect(settingsCalls()).toHaveLength(reads + 2);
    // The form, including the message, is hidden while the status is re-read.
    expect(text()).toContain("Checking Cline...");

    await act(async () => refresh.resolve(reply(INSTALLED)));
    await settle();
    expect(text()).toContain(success);
    expect(button(action).disabled).toBe(false);
  });

  it("clears or retains the model as before after success", async () => {
    await mount();
    await act(async () => fireEvent.change(modelInput(), { target: { value: "prov/model" } }));
    writeReplies.push(reply(null));
    statusReplies.push(reply({ installed: true, settings: {} }));
    await click(action);
    expect(text()).toContain(success);
    expect(modelInput().value).toBe(modelAfterSuccess);
  });

  it.each([
    ["the server's error", () => reply({ error: "Config is owned by another user" }, 409), async () => "Config is owned by another user"],
    ["the fallback label", () => reply({}, 500), async () => fallback],
    ["the parser error on a malformed success", () => malformed(), () => parserMessage(malformed())],
    ["the parser error on a malformed failure", () => malformed(502), () => parserMessage(malformed(502))],
    ["the parser error on an empty 204", () => empty(204), () => parserMessage(empty(204))],
    ["the parser error on an empty 205", () => empty(205), () => parserMessage(empty(205))],
    ["the null-body TypeError, not the fallback", () => reply(null, 500), async () => "Cannot read properties of null (reading 'error')"],
    ["the network error", () => new TypeError("offline"), async () => "offline"],
  ])("shows %s, releases the button and allows a retry", async (_label, make, expected) => {
    await mount();
    const reads = settingsCalls().length;
    writeReplies.push(make());
    await click(action);

    const message = await expected();
    expect(message).toBeTruthy();
    expect(text()).toContain(message);
    expect(text()).not.toContain(success);
    expect(button(action).disabled).toBe(false);
    expect(modelInput().value).toBe("prov/model");
    // A rejected change must not trigger a status re-read.
    expect(settingsCalls()).toHaveLength(reads + 1);

    writeReplies.push(reply({ success: true }));
    await click(action);
    expect(text()).toContain(success);
    expect(writes()).toHaveLength(2);
  });
});
