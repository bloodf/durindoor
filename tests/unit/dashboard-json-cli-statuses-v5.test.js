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

  it("keeps confirmed installations and valid siblings when individual probes are malformed", async () => {
    const fetchMock = await mount(async () => ok(JSON.stringify({
      ...statuses,
      openclaw: { installed: "false", has9Router: true },
      opencode: { installed: true, has9Router: "false" },
      droid: { installed: true },
      cline: { installed: false, message: "CLI is not installed" },
      hermes: { installed: false, error: "private probe failure" },
      kilo: null,
      cursor: { installed: true, has9Router: true },
    })));
    expect(alertBox()).toBeNull();
    expect(host.textContent).not.toContain("private probe failure");
    expect(card("claude").textContent).toContain("Connected");
    expect(card("codex").textContent).toContain("Not configured");
    expect(card("cline").textContent).toContain("Not installed");
    expect(card("cursor").textContent).toContain("Guide");
    for (const id of ["openclaw", "opencode", "droid", "hermes", "kilo"]) {
      expect(card(id).textContent).toContain("Unknown");
    }

    await act(async () => host.querySelectorAll('[role="radio"]')[1].click());
    expect([...host.querySelectorAll('a[href^="/dashboard/cli-tools/"]')]).toEqual(
      ["claude", "codex", "opencode", "droid"].map(card)
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("distinguishes unavailable probes from confirmed absence in the Installed filter", async () => {
    const fetchMock = await mount(async () => ok(JSON.stringify({
      claude: { installed: 0 }, codex: { error: "probe failed" },
    })));
    await act(async () => host.querySelectorAll('[role="radio"]')[1].click());
    expect(host.textContent).toContain("Installation status is unavailable.");
    fetchMock.mockImplementation(async () => ok(JSON.stringify({ claude: { installed: false } })));
    await act(async () => host.querySelector('[aria-label="Refresh tool statuses"]').click());
    await flush();
    expect(host.textContent).toContain("No tools match these filters.");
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

  it.each(["null", "[]", "false"])("keeps links reachable and offers retry for an invalid status map (%s)", async (body) => {
    const fetchMock = await mount(async () => ok(body));
    expect(alertText()).toBe(LOAD_ERROR);
    expect(card("claude").textContent).toContain("Unknown");
    fetchMock.mockImplementation(async () => ok(JSON.stringify(statuses)));
    await retry();
    await flush();
    expect(alertBox()).toBeNull();
    expect(card("claude").textContent).toContain("Connected");
  });

  it("matches hyphens, accents and words in a different order without rereading clients", async () => {
    const fetchMock = await mount(async () => ok(JSON.stringify(statuses)));
    const search = host.querySelector('input[type="search"]');
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(search, "CÓDEX open-ai");
      search.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(card("codex")).toBeTruthy();
    expect(card("cursor")).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("shows installed tools first, then filters the same snapshot by name and setup type", async () => {
    const fetchMock = await mount(async () => ok(JSON.stringify({ codex: statuses.codex })));
    const links = () => [...host.querySelectorAll('a[href^="/dashboard/cli-tools/"]')];
    const [, installed, guides] = host.querySelectorAll('[role="radio"]');
    expect(links()[0]).toBe(card("codex"));
    await act(async () => installed.click());
    expect(links()).toEqual([card("codex")]);
    await act(async () => guides.click());
    expect(card("codex")).toBeNull();
    expect(card("cursor")).toBeTruthy();

    const search = host.querySelector('input[type="search"]');
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(search, "cUrSoR");
      search.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(links()).toEqual([card("cursor")]);
    await act(async () => installed.click());
    expect(links()).toHaveLength(0);
    const clear = [...host.querySelectorAll("button")].find((node) => node.textContent.includes("Clear filters"));
    await act(async () => clear.click());
    expect(search.value).toBe("");
    expect(links()[0]).toBe(card("codex"));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("keeps the previous status when refreshing fails", async () => {
    const fetchMock = await mount(async () => ok(JSON.stringify(statuses)));
    fetchMock.mockImplementation(async () => ok("null"));
    await act(async () => host.querySelector('[aria-label="Refresh tool statuses"]').click());
    await flush();
    expect(alertText()).toContain("Showing previous results");
    expect(card("claude").textContent).toContain("Connected");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
