// @vitest-environment happy-dom
// Mounts the real GrokBuildToolCard against a mocked same-origin transport to pin
// the api.js migration of its status read, apply POST and reset DELETE (#2305).
import React, { act } from "react";
import { loadModelAliases } from "@/shared/utils/modelAliases";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/image", () => ({ default: () => null }));
vi.mock("@/shared/components", () => ({ ModelSelectModal: () => null, ManualConfigModal: ({ isOpen, configs }) => isOpen ? configs[0].content : null }));
vi.mock("@/shared/utils/modelAliases", () => ({ loadModelAliases: vi.fn() }));
vi.mock("../../src/app/(dashboard)/dashboard/cli-tools/components/BaseUrlSelect", () => ({
  default: ({ onChange }) => React.createElement("button", { onClick: () => onChange("https://example.test/v1///?token=sample") }, "Choose URL"),
}));
vi.mock("../../src/app/(dashboard)/dashboard/cli-tools/components/ApiKeySelect", () => ({
  default: ({ onChange }) => React.createElement("button", { onClick: () => onChange("example-key") }, "Choose key"),
}));

const { default: GrokBuildToolCard } = await import(
  "../../src/app/(dashboard)/dashboard/cli-tools/components/GrokBuildToolCard.js"
);

const ENDPOINT = "/api/cli-tools/grok-build-settings";
const INSTALLED = {
  installed: true,
  has9Router: true,
  settings: { model: { base_url: "http://elsewhere.example/v1", model: "xai/grok-4" } },
};

const json = (body, { status = 200, statusText = "" } = {}) => ({
  ok: status >= 200 && status < 300,
  status,
  statusText,
  json: vi.fn(async () => body),
});
const malformed = ({ status = 200, statusText = "" } = {}) => ({
  ok: status >= 200 && status < 300,
  status,
  statusText,
  json: vi.fn(async () => { throw new SyntaxError("Unexpected token < in JSON"); }),
});

let root;
let container;
let fetchMock;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const flush = async () => {
  for (let i = 0; i < 6; i += 1) await act(async () => { await Promise.resolve(); });
};

async function mount(props = {}) {
  await act(async () => {
    root.render(React.createElement(GrokBuildToolCard, {
      tool: { name: "Grok Build", description: "xAI CLI" },
      isExpanded: true,
      onToggle: () => {},
      hasActiveProviders: true,
      apiKeys: [],
      cloudEnabled: false,
      ...props,
    }));
  });
  await flush();
}

const button = (label) => [...container.querySelectorAll("button")].find((b) => b.textContent.includes(label));
const text = () => container.textContent;
const click = async (label) => {
  await act(async () => { button(label).click(); });
  await flush();
};

describe("GrokBuildToolCard status read", () => {
  it("sends a bare one-argument GET and renders the installed status", async () => {
    fetchMock.mockResolvedValueOnce(json(INSTALLED));
    await mount();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]).toEqual([ENDPOINT]);
    expect(text()).toContain("http://elsewhere.example/v1 · xai/grok-4");
    expect(text()).not.toContain("Checking Grok Build");
  });

  it("renders a parsed non-OK payload as the status instead of a network failure", async () => {
    fetchMock.mockResolvedValueOnce(json({ installed: true, has9Router: false, settings: {} }, { status: 500 }));
    await mount();
    expect(text()).not.toContain("not detected locally");
    expect(button("Reset").disabled).toBe(true);
    expect(button("Apply")).toBeTruthy();
  });

  it.each([
    ["malformed JSON", () => malformed()],
    ["an empty 204 body", () => ({ ok: true, status: 204, statusText: "No Content", json: vi.fn(async () => { throw new SyntaxError("Unexpected end of JSON input"); }) })],
    ["a network rejection", () => Promise.reject(new TypeError("Failed to fetch"))],
  ])("treats %s as not installed and clears loading", async (_label, make) => {
    fetchMock.mockImplementationOnce(make);
    await mount();
    expect(text()).toContain("Grok Build not detected locally");
    expect(text()).not.toContain("Checking Grok Build");
  });
});

describe("GrokBuildToolCard apply", () => {
  async function mountInstalled() {
    fetchMock.mockResolvedValueOnce(json(INSTALLED));
    await mount();
    fetchMock.mockClear();
  }

  it("posts the same JSON request and refreshes status on success", async () => {
    await mountInstalled();
    fetchMock.mockResolvedValueOnce(json({ success: true })).mockResolvedValueOnce(json(INSTALLED));
    await click("Apply");
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(ENDPOINT);
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual({ "Content-Type": "application/json" });
    expect(JSON.parse(init.body)).toEqual({
      baseUrl: `${window.location.origin.replace("://localhost", "://127.0.0.1")}/v1`,
      apiKey: "sk_durindoor",
      model: "xai/grok-4",
    });
    expect(fetchMock.mock.calls[1]).toEqual([ENDPOINT]);
    expect(text()).toContain("Settings applied successfully!");
    expect(button("Apply").getAttribute("aria-busy")).toBeNull();
  });

  it.each([
    ["the server error label", json({ error: "Config file is read-only" }, { status: 409 }), "Config file is read-only"],
    ["the fixed fallback label", json({}, { status: 500, statusText: "Server Error" }), "Failed to apply settings"],
    ["the parse error", malformed({ status: 502 }), "Unexpected token < in JSON"],
  ])("shows %s for a failed apply without refreshing", async (_label, response, expected) => {
    await mountInstalled();
    fetchMock.mockResolvedValueOnce(response);
    await click("Apply");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(text()).toContain(expected);
    expect(text()).not.toContain("Settings applied successfully!");
    expect(button("Apply").getAttribute("aria-busy")).toBeNull();
  });

  it("does not mask a non-OK JSON null body with the fallback label", async () => {
    await mountInstalled();
    fetchMock.mockResolvedValueOnce(json(null, { status: 500 }));
    await click("Apply");
    expect(text()).not.toContain("Failed to apply settings");
    expect(text()).toMatch(/null/);
  });

  it("surfaces rejected AbortError and malformed success bodies instead of succeeding", async () => {
    await mountInstalled();
    fetchMock.mockRejectedValueOnce(new DOMException("The operation was aborted.", "AbortError"));
    await click("Apply");
    expect(text()).toContain("The operation was aborted.");
    fetchMock.mockResolvedValueOnce(malformed());
    await click("Apply");
    expect(text()).toContain("Unexpected token < in JSON");
    expect(text()).not.toContain("Settings applied successfully!");
  });

  it("requires a pasted key in cloud mode without any request", async () => {
    fetchMock.mockResolvedValueOnce(json(INSTALLED));
    await mount({ cloudEnabled: true });
    fetchMock.mockClear();
    await click("Apply");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(text()).toContain("Please paste your API key secret");
  });
});

describe("GrokBuildToolCard reset", () => {
  it("sends a header-less DELETE, clears the model and refreshes status", async () => {
    fetchMock.mockResolvedValueOnce(json(INSTALLED));
    await mount();
    fetchMock.mockClear();
    fetchMock.mockResolvedValueOnce(json({ success: true })).mockResolvedValueOnce(json(INSTALLED));
    await click("Reset");
    expect(fetchMock.mock.calls[0]).toEqual([ENDPOINT, { method: "DELETE" }]);
    expect(fetchMock.mock.calls[1]).toEqual([ENDPOINT]);
    expect(text()).toContain("Settings reset successfully!");
    expect(container.querySelector('input[aria-label="Model ID"]').value).toBe("");
    expect(button("Reset").getAttribute("aria-busy")).toBeNull();
  });

  it.each([
    [json({ error: "No DurinDoor block" }, { status: 404 }), "No DurinDoor block"],
    [json({}, { status: 500 }), "Failed to reset settings"],
    [{ ok: true, status: 204, statusText: "No Content", json: vi.fn(async () => { throw new SyntaxError("Unexpected end of JSON input"); }) }, "Unexpected end of JSON input"],
  ])("keeps the model and reports %#", async (response, expected) => {
    fetchMock.mockResolvedValueOnce(json(INSTALLED));
    await mount();
    fetchMock.mockClear();
    fetchMock.mockResolvedValueOnce(response);
    await click("Reset");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(text()).toContain(expected);
    expect(container.querySelector('input[aria-label="Model ID"]').value).toBe("xai/grok-4");
  });
});

it("loads aliases once and keeps the edited model through the apply refresh", async () => {
  loadModelAliases.mockClear();
  fetchMock.mockResolvedValueOnce(json(INSTALLED)).mockResolvedValueOnce(json({})).mockResolvedValueOnce(json(INSTALLED));
  await mount();
  const field = container.querySelector('input[aria-label="Model ID"]');
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(field, "xai/draft");
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await click("Apply");
  expect(container.querySelector('input[aria-label="Model ID"]').value).toBe("xai/draft");
  expect(loadModelAliases).toHaveBeenCalledTimes(1);
});

it("redacts the manual example while posting the normalized URL and selected key", async () => {
  await mount({ initialStatus: INSTALLED });
  await click("Choose URL");
  await click("Choose key");
  await click("Manual Config");
  expect(text()).toContain('<ENDPOINT_URL>');
  expect(text()).toContain('<API_KEY_FROM_DASHBOARD>');
  expect(text()).not.toContain("token=sample");
  expect(text()).not.toContain("example-key");
  fetchMock.mockResolvedValueOnce(json({})).mockResolvedValueOnce(json(INSTALLED));
  await click("Apply");
  expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
    baseUrl: "https://example.test/v1?token=sample", apiKey: "example-key", model: "xai/grok-4",
  });
});
