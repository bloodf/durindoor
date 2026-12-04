// @vitest-environment happy-dom
/** CLI Tools catalog status read: the mounted page over a mocked fetch and the real api client. */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({ default: ({ href, children, ...props }) => React.createElement("a", { href, ...props }, children) }));
vi.mock("next/image", () => ({ default: ({ alt = "", src }) => React.createElement("img", { alt, src }) }));

import CLIToolsPageClient from "../../src/app/(dashboard)/dashboard/cli-tools/CLIToolsPageClient.js";

const URL_STATUSES = "/api/cli-tools/all-statuses";
const LOAD_ERROR = "Could not load tool statuses.";
const statuses = { claude: { installed: true, has9Router: true }, codex: { installed: true, has9Router: false } };

let host;
let root;
const ok = (body, status = 200) => new Response(body, { status });
const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
const card = (toolId) => host.querySelector(`a[href="/dashboard/cli-tools/${toolId}"]`);
const alertBox = () => host.querySelector('[role="alert"]');
const alertText = () => alertBox()?.querySelector("span:not([aria-hidden])")?.textContent;
const loading = () => host.querySelector('[role="status"][aria-label="Loading CLI tools"]');
const retry = async () => {
  const button = [...alertBox().querySelectorAll("button")].find((node) => node.textContent.includes("Retry"));
  await act(async () => { button.click(); });
};

async function mount(fetchImpl) {
  const fetchMock = vi.fn(fetchImpl);
  vi.stubGlobal("fetch", fetchMock);
  await act(async () => { root.render(React.createElement(CLIToolsPageClient, { machineId: "machine" })); });
  await flush();
  return fetchMock;
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  document.documentElement.dataset.ui = "v5";
  vi.spyOn(console, "log").mockImplementation(() => {});
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  document.documentElement.removeAttribute("data-ui");
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("CLI Tools status read", () => {
  it("sends one bare GET and renders the returned statuses after loading", async () => {
    let resolve;
    const fetchMock = await mount(() => new Promise((done) => { resolve = done; }));
    expect(loading()).toBeTruthy();

    await act(async () => { resolve(ok(JSON.stringify(statuses))); });
    await flush();

    expect(fetchMock.mock.calls).toEqual([[URL_STATUSES]]);
    expect(loading()).toBeNull();
    expect(alertBox()).toBeNull();
    expect(card("claude").textContent).toContain("Connected");
    expect(card("codex").textContent).toContain("Not configured");
  });

  it("shows the fixed label for a non-OK response without reading its body, then retries", async () => {
    const json = vi.fn(async () => ({ error: "secret upstream detail" }));
    let resolve;
    const fetchMock = await mount(async () => ({ ok: false, status: 500, statusText: "Internal Server Error", json }));

    expect(alertText()).toBe(LOAD_ERROR);
    expect(host.textContent).not.toContain("secret upstream detail");
    expect(host.textContent).not.toContain("Internal Server Error");
    expect(json).not.toHaveBeenCalled();
    expect(loading()).toBeNull();

    fetchMock.mockImplementation(() => new Promise((done) => { resolve = done; }));
    await retry();
    expect(loading()).toBeTruthy();
    await act(async () => { resolve(ok(JSON.stringify(statuses))); });
    await flush();

    expect(fetchMock.mock.calls).toEqual([[URL_STATUSES], [URL_STATUSES]]);
    expect(alertBox()).toBeNull();
    expect(card("claude").textContent).toContain("Connected");
  });

  it.each([
    ["a network failure", new TypeError("network down")],
    ["an aborted request", new DOMException("The operation was aborted.", "AbortError")],
  ])("keeps the original message for %s", async (_name, failure) => {
    await mount(async () => { throw failure; });

    expect(alertText()).toBe(failure.message);
    expect(loading()).toBeNull();
    expect(card("claude").textContent).toContain("Unknown");
  });

  it.each([
    ["malformed 200", () => ok("<html>login</html>")],
    ["empty 200", () => ok("")],
    ["204", () => ok(null, 204)],
    ["205", () => ok(null, 205)],
  ])("reports an unparseable body (%s) as a parse error, not an empty success", async (_name, response) => {
    const parseError = await response().json().then(() => null, (error) => error);
    expect(parseError).toBeTruthy();

    await mount(async () => response());

    expect(alertText()).toBe(parseError.message);
    expect(loading()).toBeNull();
    expect(card("claude").textContent).toContain("Unknown");
  });

  it("does not mask a JSON null body as an empty status map", async () => {
    // Pre-existing contract: null reaches the render, and act() rethrows what it throws there.
    await expect(mount(async () => ok("null"))).rejects.toThrow(TypeError);
    expect(card("claude")).toBeNull();
  });
});
