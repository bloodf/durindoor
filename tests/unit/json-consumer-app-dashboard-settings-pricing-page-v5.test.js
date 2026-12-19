// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import PricingSettingsPage from "@/app/dashboard/settings/pricing/page.js";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const ENDPOINT = "/api/pricing";
const PRICING = {
  openai: { "gpt-4o": { input: 2.5, output: 10 }, "gpt-4o-mini": { input: 0.15, output: 0.6 } },
  anthropic: { "claude-3-5-sonnet": { input: 3, output: 15 } },
};

/** Real Response objects: the shared client reads and parses bodies exactly like the browser. */
const jsonBody = (body, init) => new Response(JSON.stringify(body), init);
const rawBody = (body, init) => new Response(body, init);
const emptyBody = (init) => new Response(null, init);

let host, root, fetchMock;

const flush = () => new Promise((resolve) => setTimeout(resolve, 10));
const settle = async () => { await act(async () => { await flush(); }); };
const button = (label) => [...host.querySelectorAll("button")].find((node) => node.textContent.includes(label));
const click = async (label) => {
  const node = button(label);
  expect(node).toBeTruthy();
  await act(async () => { node.click(); await flush(); });
};
const alertText = () => host.querySelector('[role="alert"]')?.textContent ?? null;
/** The StatCard value sits right after the label row. */
const statValue = (label) => {
  const node = [...host.querySelectorAll("span")].find((span) => span.textContent.trim() === label);
  return node?.parentElement?.nextElementSibling?.textContent?.trim();
};

beforeEach(() => {
  document.documentElement.dataset.ui = "v5";
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(async () => {
  if (root) await act(async () => root.unmount());
  host?.remove();
  root = null;
  host = null;
  delete document.documentElement.dataset.ui;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const render = async () => {
  await act(async () => { root.render(React.createElement(PricingSettingsPage)); await flush(); });
  await settle();
};

describe("pricing settings JSON read", () => {
  it("reads pricing over a bare same-origin GET and renders the loaded providers", async () => {
    fetchMock.mockResolvedValueOnce(jsonBody(PRICING));
    await render();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    // Unchanged request shape: one argument, so no init, no headers and no
    // credential, cache or signal override.
    expect(fetchMock.mock.calls[0]).toEqual([ENDPOINT]);
    expect(statValue("Total Models")).toBe("3");
    expect(statValue("Providers")).toBe("2");
    expect(host.textContent).toContain("OPENAI");
    expect(host.textContent).toContain("ANTHROPIC");
    expect(host.textContent).toContain("2 models");
    expect(host.querySelector('[role="region"][aria-label="Pricing table"]')).not.toBeNull();
    expect(alertText()).toBeNull();
  });

  it("filters all providers locally, reveals matching rates, and distinguishes free rates from missing ones", async () => {
    fetchMock.mockResolvedValueOnce(jsonBody({ ...PRICING, zebra: { "local-text": { input: 0 } } }));
    await render();
    expect(host.querySelector('a[href="/dashboard/profile"]')).not.toBeNull();
    expect(host.querySelector("details[open]")).toBeNull();
    expect(host.querySelector("table")).toBeNull();
    const first = host.querySelector("details");
    await act(async () => {
      first.querySelector("summary").click();
      first.dispatchEvent(new Event("toggle"));
    });
    expect(first.open).toBe(true);
    expect(host.querySelectorAll("table")).toHaveLength(1);
    const search = host.querySelector('input[type="search"]');
    const typeSearch = (value) => act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(search, value);
      search.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await typeSearch("LOCAL-TEXT");
    expect(host.textContent).not.toContain("OPENAI");
    const group = host.querySelector("details[open]");
    expect(group.textContent).toContain("ZEBRA");
    expect([...group.querySelectorAll("td")].map((cell) => cell.textContent)).toEqual(["0", "—", "—", "—", "—"]);
    await typeSearch("unknown-id");
    await click("Clear search");
    expect(host.textContent).toContain("OPENAI");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("reports malformed provider entries without claiming that cost tracking is active", async () => {
    fetchMock.mockResolvedValueOnce(jsonBody({ openai: null }));
    await render();
    expect(alertText()).toContain("Unable to load pricing data.");
    expect(host.textContent).not.toContain("Active");
  });

  it("keeps an HTTP failure on the status branch without reading the failed body", async () => {
    const failed = jsonBody({ error: "Pricing unavailable" }, { status: 503, statusText: "Service Unavailable" });
    fetchMock.mockResolvedValueOnce(failed);
    await render();

    expect(failed.bodyUsed).toBe(false);
    expect(alertText()).toContain("Unable to load pricing data.");
    expect(button("Retry pricing")).toBeTruthy();
    expect(host.textContent).not.toContain("No pricing data available");
  });

  it("treats a malformed success body as a load failure", async () => {
    fetchMock.mockResolvedValueOnce(rawBody("<html>"));
    await render();

    expect(alertText()).toContain("Unable to load pricing data.");
    expect(host.textContent).not.toContain("No pricing data available");
  });

  it.each([204, 205])("treats an empty %i body as a load failure", async (status) => {
    fetchMock.mockResolvedValueOnce(emptyBody({ status }));
    await render();

    expect(alertText()).toContain("Unable to load pricing data.");
    expect(host.textContent).not.toContain("No pricing data available");
  });

  it("keeps a JSON null success body a successful empty load", async () => {
    fetchMock.mockResolvedValueOnce(rawBody("null"));
    await render();

    expect(alertText()).toBeNull();
    expect(host.textContent).toContain("No pricing data available");
  });

  it("retries the same read and replaces the failure with the loaded pricing", async () => {
    fetchMock.mockResolvedValueOnce(jsonBody({ error: "Pricing unavailable" }, { status: 503 }))
      .mockResolvedValueOnce(jsonBody(PRICING));
    await render();
    expect(alertText()).not.toBeNull();

    await click("Retry pricing");
    await settle();

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1]).toEqual([ENDPOINT]);
    expect(alertText()).toBeNull();
    expect(host.textContent).toContain("OPENAI");
  });

  it("shows the loading status until the read settles and clears it after a failure", async () => {
    let release;
    fetchMock.mockReturnValueOnce(new Promise((resolve) => { release = resolve; }));
    await act(async () => { root.render(React.createElement(PricingSettingsPage)); await flush(); });

    expect(host.textContent).toContain("Loading pricing data…");

    await act(async () => { release(jsonBody({ error: "Pricing unavailable" }, { status: 500 })); await flush(); });
    await settle();

    expect(host.textContent).not.toContain("Loading pricing data…");
    expect(alertText()).toContain("Unable to load pricing data.");
  });

  it("reports a transport failure as a load error", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await render();

    expect(alertText()).toContain("Unable to load pricing data.");
    expect(host.textContent).not.toContain("No pricing data available");
  });
});
