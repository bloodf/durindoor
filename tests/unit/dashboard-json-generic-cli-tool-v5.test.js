// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import GenericCliToolCard from "../../src/app/(dashboard)/dashboard/cli-tools/components/GenericCliToolCard.js";

vi.mock("next/image", () => ({ default: () => null }));
vi.mock("@/shared/components", () => ({ ModelSelectModal: () => null, ManualConfigModal: ({ isOpen, configs }) => isOpen ? JSON.stringify(configs) : null }));
vi.mock("@/app/(dashboard)/dashboard/cli-tools/components/BaseUrlSelect", () => ({ default: () => null }));
vi.mock("@/app/(dashboard)/dashboard/cli-tools/components/ApiKeySelect", () => ({ default: () => null }));

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const URL_ = "/api/cli-tools/codewhale-settings";
const installed = { installed: true, has9Router: true, config: { model: "oc/free", baseUrl: "http://localhost:20128/v1" } };
const postInit = {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ baseUrl: "http://localhost:20128/v1", apiKey: "sk_durindoor", model: "oc/free" }),
};

/** A fetch reply whose body is parsed from raw text, so empty and malformed bodies fail natively. */
const raw = (text, status = 200) => ({ ok: status >= 200 && status < 300, status, statusText: "", json: async () => JSON.parse(text) });
const reply = (body, status = 200) => raw(JSON.stringify(body), status);
const parseError = (text) => { try { JSON.parse(text); } catch (error) { return error.message; } throw new Error("expected invalid JSON"); };
const deferred = () => { let resolve; const promise = new Promise((res) => { resolve = res; }); return { promise, resolve }; };

let root, container, fetchMock;
beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(async () => {
  await act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

async function mount(props = {}) {
  await act(async () => {
    root.render(React.createElement(GenericCliToolCard, {
      tool: { id: "codewhale", name: "CodeWhale" },
      isExpanded: true,
      onToggle: () => {},
      baseUrl: "http://localhost:20128",
      apiKeys: [],
      cloudEnabled: false,
      ...props,
    }));
  });
}
const button = (label) => [...container.querySelectorAll("button")].find((node) => node.textContent.endsWith(label));
const click = async (label) => { await act(async () => { button(label).click(); }); };
const text = () => container.textContent;

describe("generic CLI tool card status read", () => {
  it("does not write a placeholder key when the gateway requires a key", async () => {
    await mount({ initialStatus: installed, keyRequired: true });
    expect(button("Apply").disabled).toBe(true);
    expect(button("Reset").disabled).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("requires a real model before writing the Pi model list", async () => {
    await mount({ initialStatus: installed, tool: { id: "pi", name: "Pi" } });
    expect(button("Apply").disabled).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rechecks a missing installation without closing the editor", async () => {
    fetchMock.mockResolvedValueOnce(reply(installed));
    await mount({ initialStatus: { installed: false } });
    expect(text()).toContain("CodeWhale not detected locally");
    await click("Check again");
    expect(text()).toContain("Connected");
    expect(fetchMock.mock.calls).toEqual([[URL_]]);
  });

  it("sends a bare GET and clears the loading state once the status arrives", async () => {
    const pending = deferred();
    fetchMock.mockReturnValueOnce(pending.promise);
    await mount();
    expect(text()).toContain("Checking CodeWhale...");
    expect(fetchMock.mock.calls).toEqual([[URL_]]);
    await act(async () => { pending.resolve(reply(installed)); });
    expect(text()).not.toContain("Checking CodeWhale...");
    expect(text()).toContain("Connected");
    expect(container.querySelector('input[aria-label="Model ID"]').value).toBe("oc/free");
  });

  it("renders the parsed payload of a non-OK reply as the status", async () => {
    fetchMock.mockResolvedValueOnce(reply({ installed: true, has9Router: false }, 500));
    await mount();
    expect(text()).toContain("Not configured");
    expect(text()).not.toContain("CodeWhale not detected locally");
  });

  it.each([
    ["malformed body", () => Promise.resolve(raw("<html>"))],
    ["malformed error body", () => Promise.resolve(raw("<html>", 502))],
    ["empty 204 body", () => Promise.resolve(raw("", 204))],
    ["empty 205 body", () => Promise.resolve(raw("", 205))],
    ["network failure", () => Promise.reject(new TypeError("offline"))],
    ["aborted request", () => Promise.reject(new DOMException("aborted", "AbortError"))],
  ])("offers an installation retry after a %s and stops loading", async (_name, respond) => {
    fetchMock.mockImplementationOnce(respond);
    await mount();
    expect(button("Check again")).toBeDefined();
    expect(button("Manual Config")).toBeDefined();
    expect(button("Apply")).toBeUndefined();
    expect(text()).not.toContain("Checking CodeWhale...");
  });

  it("reports a JSON null status and reads again on the next expand", async () => {
    fetchMock.mockResolvedValueOnce(reply(null)).mockResolvedValueOnce(reply(installed));
    await mount();
    expect(text()).not.toContain("not detected locally");
    expect(text()).toContain("Could not read the local configuration.");
    expect(text()).not.toContain("Checking CodeWhale...");
    expect(button("Apply")).toBeUndefined();
    await mount({ isExpanded: false });
    await mount();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(text()).toContain("Connected");
  });
});

describe.each([
  { label: "Apply", init: postInit, fallbackOk: "Settings applied successfully!", fallbackError: "Failed to apply settings" },
  { label: "Reset", init: { method: "DELETE" }, fallbackOk: "Settings reset successfully!", fallbackError: "Failed to reset settings" },
])("generic CLI tool card $label", ({ label, init, fallbackOk, fallbackError }) => {
  it("sends the same request, stays disabled while pending, then rechecks the status", async () => {
    const pending = deferred();
    fetchMock.mockReturnValueOnce(pending.promise).mockResolvedValueOnce(reply(installed));
    await mount({ initialStatus: installed });
    expect(fetchMock).not.toHaveBeenCalled();
    await click(label);
    expect(button(label).disabled).toBe(true);
    expect(button(label === "Apply" ? "Reset" : "Apply").disabled).toBe(true);
    expect(fetchMock.mock.calls).toEqual([[URL_, init]]);
    await act(async () => { pending.resolve(reply({ success: true, message: "server says done" })); });
    expect(text()).toContain("server says done");
    expect(button(label).disabled).toBe(false);
    expect(fetchMock.mock.calls[1]).toEqual([URL_]);
  });

  it("falls back to the fixed success label", async () => {
    fetchMock.mockResolvedValueOnce(reply({})).mockResolvedValueOnce(reply(installed));
    await mount({ initialStatus: installed });
    await click(label);
    expect(text()).toContain(fallbackOk);
  });

  it.each([
    ["server error text", () => Promise.resolve(reply({ error: "config is not writable" }, 500)), () => "config is not writable"],
    ["non-OK reply without an error field", () => Promise.resolve(reply({}, 400)), () => fallbackError],
    ["malformed success body", () => Promise.resolve(raw("<html>")), () => parseError("<html>")],
    ["malformed error body", () => Promise.resolve(raw("<html>", 502)), () => parseError("<html>")],
    ["empty 204 body", () => Promise.resolve(raw("", 204)), () => parseError("")],
    ["JSON null success body", () => Promise.resolve(reply(null)), () => fallbackError],
    ["JSON null error body", () => Promise.resolve(reply(null, 500)), () => fallbackError],
    ["network failure", () => Promise.reject(new TypeError("offline")), () => "offline"],
  ])("reports a %s without a recheck, and can be retried", async (_name, respond, expected) => {
    fetchMock.mockImplementationOnce(respond);
    await mount({ initialStatus: installed });
    await click(label);
    expect(text()).toContain(expected());
    expect(text()).not.toContain(fallbackOk);
    expect(button(label).disabled).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    fetchMock.mockResolvedValueOnce(reply({ message: "second try worked" })).mockResolvedValueOnce(reply(installed));
    await click(label);
    expect(text()).toContain("second try worked");
    expect(text()).not.toContain(expected());
  });
});

it("ignores stale reads and preserves an explicitly cleared Pi list across refreshed settings", async () => {
  const tool = { id: "pi", name: "Pi" };
  const pending = deferred();
  fetchMock.mockReturnValueOnce(pending.promise);
  await mount({ tool });
  const initialStatus = { installed: true, config: { providers: { durindoor: { models: ["p/main"] } } } };
  await mount({ tool, initialStatus });
  expect(text()).toContain("p/main");
  await click("Clear all");
  await mount({ tool, initialStatus: { ...initialStatus } });
  await act(async () => pending.resolve(reply({ installed: false })));
  expect(button("Apply").disabled).toBe(true);
  expect(text()).not.toContain("p/main");
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it("omits credentials and signed URLs from configured and manual previews", async () => {
  const baseUrl = "https://user:private-password@example.test/v1?token=private-token";
  await mount({ baseUrl, initialStatus: { ...installed, config: { ...installed.config, baseUrl } } });
  await click("Manual Config");
  expect(text()).toContain("<ENDPOINT_URL>");
  expect(text()).toContain("<API_KEY_FROM_DASHBOARD>");
  expect(text()).not.toContain("private-password");
  expect(text()).not.toContain("private-token");
  expect(fetchMock).not.toHaveBeenCalled();
});
