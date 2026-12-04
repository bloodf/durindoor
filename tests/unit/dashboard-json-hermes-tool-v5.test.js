// @vitest-environment happy-dom
// Behavioral regression for the Hermes card JSON flows after the shared api client migration (#2305).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";

vi.mock("@/shared/components", () => ({ ModelSelectModal: () => null, ManualConfigModal: () => null }));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("@/shared/utils/modelAliases", () => ({ loadModelAliases: () => {} }));

const HermesToolCard = (await import("@/app/(dashboard)/dashboard/cli-tools/components/HermesToolCard.js")).default;

const ENDPOINT = "/api/cli-tools/hermes-settings";
const installed = { installed: true, has9Router: true, settings: { model: { default: "p/main", base_url: "http://127.0.0.1:20128/v1" } } };
const reply = (body, status = 200) => Response.json(body, { status });
const raw = (text, status = 200) => new Response(text, { status, headers: { "Content-Type": "application/json" } });

let root;
let host;
const text = () => host.textContent;
const button = (label) => [...host.querySelectorAll("button")].find((el) => el.textContent.trim().endsWith(label));
const click = async (el) => { expect(el).toBeTruthy(); await act(async () => { el.click(); }); };
const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
const render = async (props = {}) => {
  await act(async () => root.render(h(HermesToolCard, {
    tool: { name: "Hermes Agent", description: "CLI" }, isExpanded: true, onToggle: () => {},
    apiKeys: [], activeProviders: [], hasActiveProviders: true, cloudEnabled: false, ...props,
  })));
  await flush();
};
const callsOf = (method) => fetch.mock.calls.filter(([, init]) => (init?.method || "GET") === method);

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  vi.stubGlobal("fetch", vi.fn(async () => reply(installed)));
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe("Hermes status read", () => {
  it("shows loading, then issues a bare one-argument GET and renders the parsed status", async () => {
    let resolve;
    fetch.mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
    await render();
    expect(text()).toContain("Checking Hermes Agent...");
    expect(fetch.mock.calls[0]).toEqual([ENDPOINT]);
    await act(async () => resolve(reply(installed)));
    await flush();
    expect(text()).not.toContain("Checking Hermes Agent...");
    expect(text()).toContain("http://127.0.0.1:20128/v1");
    expect(host.querySelector('input[aria-label="Model ID"]').value).toBe("p/main");
  });

  it("still renders a non-OK JSON payload as the status instead of treating it as a failure", async () => {
    fetch.mockImplementationOnce(async () => reply({ ...installed, settings: { model: { base_url: "http://other.example/v1" } } }, 500));
    await render();
    expect(text()).toContain("http://other.example/v1");
    expect(text()).not.toContain("not detected");
  });

  it.each([
    ["malformed JSON", () => raw("{oops", 200)],
    ["malformed non-OK JSON", () => raw("<html>", 502)],
    ["an empty 204 body", () => new Response(null, { status: 204 })],
    ["a network failure", () => Promise.reject(new TypeError("Failed to fetch"))],
  ])("falls back to not installed on %s and clears loading", async (_label, respond) => {
    fetch.mockImplementationOnce(respond);
    await render();
    expect(text()).not.toContain("Checking Hermes Agent...");
    expect(text()).toContain("Hermes Agent not detected locally");
  });

  it("keeps a valid JSON null status as null (no fabricated default)", async () => {
    fetch.mockImplementationOnce(async () => reply(null));
    await render();
    expect(text()).not.toContain("not detected");
    expect(host.querySelector('input[aria-label="Model ID"]')).toBeNull();
    expect(text()).not.toContain("Checking Hermes Agent...");
  });
});

describe("Hermes apply", () => {
  it("POSTs the same JSON body and Content-Type header, reports success and re-reads status", async () => {
    await render({ initialStatus: installed });
    expect(fetch).not.toHaveBeenCalled();
    await click(button("Apply"));
    await flush();
    const [url, init] = callsOf("POST")[0];
    expect(url).toBe(ENDPOINT);
    expect(init.headers).toEqual({ "Content-Type": "application/json" });
    expect(JSON.parse(init.body)).toEqual({ baseUrl: expect.stringMatching(/^http:\/\/127\.0\.0\.1:\d+\/v1$/), apiKey: "sk_durindoor", model: "p/main" });
    expect(text()).toContain("Settings applied successfully!");
    expect(callsOf("GET")).toHaveLength(1);
  });

  it("disables Apply while pending and re-enables it after a failure", async () => {
    await render({ initialStatus: installed });
    let resolve;
    fetch.mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
    await click(button("Apply"));
    expect(button("Apply").disabled).toBe(true);
    await act(async () => resolve(reply({ error: "Write denied" }, 403)));
    await flush();
    expect(button("Apply").disabled).toBe(false);
    expect(text()).toContain("Write denied");
    expect(callsOf("GET")).toHaveLength(0);
  });

  it.each([
    ["non-OK JSON without error", () => reply({}, 500), "Failed to apply settings"],
    ["malformed non-OK JSON", () => raw("<html>", 500), "JSON"],
    ["malformed OK JSON", () => raw("{oops", 200), "JSON"],
    ["an empty 204 body", () => new Response(null, { status: 204 }), "JSON"],
    ["a non-OK JSON null body", () => reply(null, 500), "null"],
    ["a network failure", () => Promise.reject(new TypeError("Failed to fetch")), "Failed to fetch"],
  ])("reports %s as an error without a success message", async (_label, respond, expected) => {
    await render({ initialStatus: installed });
    fetch.mockImplementationOnce(respond);
    await click(button("Apply"));
    await flush();
    expect(text()).toContain(expected);
    expect(text()).not.toContain("Settings applied successfully!");
    expect(callsOf("GET")).toHaveLength(0);
    expect(button("Apply").disabled).toBe(false);
  });
});

describe("Hermes reset", () => {
  it("sends a header-less DELETE, clears the model and re-reads status", async () => {
    await render({ initialStatus: installed });
    fetch.mockImplementationOnce(async () => reply({ success: true }));
    await click(button("Reset"));
    await flush();
    expect(callsOf("DELETE")[0]).toEqual([ENDPOINT, { method: "DELETE" }]);
    expect(text()).toContain("Settings reset successfully!");
    expect(host.querySelector('input[aria-label="Model ID"]').value).toBe("");
    expect(callsOf("GET")).toHaveLength(1);
  });

  it.each([
    ["non-OK JSON error", () => reply({ error: "Locked" }, 409), "Locked"],
    ["non-OK JSON without error", () => reply({}, 500), "Failed to reset settings"],
    ["malformed JSON", () => raw("{oops", 500), "JSON"],
  ])("keeps the model and reports %s", async (_label, respond, expected) => {
    await render({ initialStatus: installed });
    fetch.mockImplementationOnce(respond);
    await click(button("Reset"));
    await flush();
    expect(text()).toContain(expected);
    expect(text()).not.toContain("Settings reset successfully!");
    expect(host.querySelector('input[aria-label="Model ID"]').value).toBe("p/main");
    expect(button("Reset").disabled).toBe(false);
  });
});
