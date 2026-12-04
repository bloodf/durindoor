// @vitest-environment happy-dom
/**
 * Rendered JSON-handling behavior of the V5 review combos page: which requests
 * it sends, and what the operator sees when a response is rejected, null or
 * unreadable. Only the transport and unrelated panels are mocked.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { within } from "@testing-library/dom";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@/shared/components", () => ({ ModelSelectModal: () => null, CapacityBadges: () => null, CardSkeleton: () => null }));
vi.mock("@/shared/hooks/useModelCaps", () => ({ useModelCaps: () => ({ getCaps: () => null }) }));
vi.mock("@/shared/components/DocsLink", () => ({ default: () => null }));
vi.mock("../../src/app/(dashboard)/dashboard/combos/ConnectionGroupsPanel.jsx", () => ({ default: () => null }));
vi.mock("../../src/app/(dashboard)/dashboard/combos/components/ComboUsageReport.jsx", () => ({ default: () => null }));

import useSettingsStore from "@/store/settingsStore";
import ReviewCombosPage from "../../src/shared/ui/v5/combos/ReviewCombosPage.jsx";

const PREVIEW = "/api/combos/presets?source=cursor";
const CONFIRM = "POST /api/combos/presets";
const SYNC = "/api/models/auto-sync";

/** One fake Response; `json` is a spy so unread bodies are observable. */
const reply = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, json: vi.fn(async () => body) });
const unreadable = (status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: vi.fn(async () => { throw new SyntaxError("Unexpected token <"); }),
});
const offline = () => { throw new TypeError("Offline"); };
/** A 200 whose body never settles: only a status-only delete can complete. */
const stalled = () => ({ ok: true, status: 200, json: vi.fn(() => new Promise(() => {})) });

const first = { id: "a", name: "combo-a", models: [], allowedConnectionIds: ["conn"] };
const second = { id: "b", name: "combo-b", models: [] };

let container;
let root;
let routes;
let sent;
let log;
let alert;

beforeEach(() => {
  routes = {
    "GET /api/combos": () => reply({ combos: [first, second] }),
    "GET /api/providers": () => reply({ connections: [{ id: "conn", provider: "openai", name: "Account", isActive: true }] }),
    "GET /api/connection-groups": () => reply({ groups: [] }),
    [`GET ${PREVIEW}`]: () => reply({ items: [{ exists: false }] }),
  };
  sent = {};
  log = vi.spyOn(console, "log").mockImplementation(() => {});
  alert = vi.fn();
  vi.stubGlobal("alert", alert);
  vi.stubGlobal("fetch", vi.fn(async (url, init) => {
    const key = `${init?.method || "GET"} ${url}`;
    const response = (routes[key] ?? (() => reply({})))(init);
    (sent[key] ??= []).push(response);
    return response;
  }));
  useSettingsStore.setState({ settings: null, lastFetched: 0, error: null, loading: false });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
const render = async () => {
  await act(async () => root.render(React.createElement(ReviewCombosPage)));
  await flush();
};
const click = async (node) => {
  expect(node).toBeTruthy();
  await act(async () => node.click());
  await flush();
};
const button = (name, host = container) => within(host).getByRole("button", { name, exact: true });
const presetButton = () => [...container.querySelectorAll("button")].find((node) => node.textContent.includes("Cursor Default"));
const dialog = () => document.body.querySelector("dialog");
const calls = (url, method) => fetch.mock.calls.filter(([target, init]) => target === url && init?.method === method);
const loads = () => calls("/api/combos", undefined).length;
const row = (name) => within(container).queryByText(name);
const dialogError = () => within(dialog()).getByRole("alert").textContent;

describe("preset preview", () => {
  it("sends a bare one-argument read and offers the confirmation", async () => {
    await render();
    await click(presetButton());
    expect(fetch.mock.calls).toContainEqual([PREVIEW]);
    expect(dialog().textContent).toContain("Create 1 combo");
    expect(alert).not.toHaveBeenCalled();
  });

  it.each([
    ["server message", () => reply({ error: "Preview denied" }, 403), "Preview denied", false],
    ["error body without a message", () => reply({}, 500), "Failed to preview Cursor Default", false],
    ["null error body", () => reply(null, 500), "Failed to preview Cursor Default", true],
    ["unreadable error body", () => unreadable(500), "Failed to preview Cursor Default", true],
    ["unreadable success body", () => unreadable(200), "Failed to preview Cursor Default", true],
    ["unreadable 204", () => unreadable(204), "Failed to preview Cursor Default", true],
    ["unreadable 205", () => unreadable(205), "Failed to preview Cursor Default", true],
    ["null success body", () => reply(null), "Failed to preview Cursor Default", true],
    ["network failure", offline, "Failed to preview Cursor Default", true],
  ])("reports a %s, releases loading and allows a retry", async (_name, route, message, logged) => {
    routes[`GET ${PREVIEW}`] = route;
    await render();
    await click(presetButton());
    expect(alert.mock.calls).toEqual([[message]]);
    expect(log.mock.calls.some(([label]) => label === "Error previewing Cursor Default:")).toBe(logged);
    expect(dialog()).toBeNull();
    expect(presetButton().disabled).toBe(false);

    routes[`GET ${PREVIEW}`] = () => reply({ items: [{ exists: false }] });
    await click(presetButton());
    expect(dialog().textContent).toContain("Create 1 combo");
  });
});

describe("preset confirm", () => {
  const confirm = async (route) => {
    routes[CONFIRM] = route;
    await render();
    await click(presetButton());
    await click(button("Generate", dialog()));
  };

  it("posts the original payload, then reloads and closes even for a null body", async () => {
    await confirm(() => reply(null));
    expect(calls("/api/combos/presets", "POST")).toEqual([["/api/combos/presets", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ source: "cursor" }),
    }]]);
    expect(dialog()).toBeNull();
    expect(loads()).toBe(2);
    expect(alert).not.toHaveBeenCalled();
  });

  it.each([
    ["server message", () => reply({ error: "Preset rejected" }, 409), "Preset rejected"],
    ["error body without a message", () => reply({}, 409), "Failed to generate Cursor Default"],
  ])("keeps the dialog pending after an HTTP %s", async (_name, route, message) => {
    await confirm(route);
    expect(alert.mock.calls).toEqual([[message]]);
    expect(button("Generate", dialog()).disabled).toBe(true);
    expect(loads()).toBe(1);
  });

  it.each([
    ["unreadable success body", () => unreadable(200)],
    ["unreadable error body", () => unreadable(500)],
    ["null error body", () => reply(null, 500)],
    ["unreadable 204", () => unreadable(204)],
    ["network failure", offline],
  ])("releases pending after an %s so the confirm can be retried", async (_name, route) => {
    await confirm(route);
    expect(alert.mock.calls).toEqual([["Failed to generate Cursor Default"]]);
    expect(loads()).toBe(1);
    expect(button("Generate", dialog()).disabled).toBe(false);

    routes[CONFIRM] = () => reply({});
    await click(button("Generate", dialog()));
    expect(dialog()).toBeNull();
    expect(calls("/api/combos/presets", "POST")).toHaveLength(2);
  });
});

describe("pruned-member metadata", () => {
  const badge = () => within(container).queryByText("1 model no longer listed");

  it("shows the badge from a successful read that keeps no-store and no headers", async () => {
    routes[`GET ${SYNC}`] = () => reply({ prunedReferences: { combos: { "combo-a": ["openai/gone"] } } });
    await render();
    expect(badge()).toBeTruthy();
    expect(fetch.mock.calls).toContainEqual([SYNC, { cache: "no-store" }]);
  });

  it.each([
    ["an HTTP error", () => reply({ prunedReferences: { combos: { "combo-a": ["x"] } } }, 500), 0],
    ["a null body", () => reply(null), 1],
    ["an unreadable body", () => unreadable(200), 1],
    ["a network failure", offline, 0],
  ])("stays optional on %s", async (_name, route, reads) => {
    routes[`GET ${SYNC}`] = route;
    await render();
    expect(row("combo-a")).toBeTruthy();
    expect(badge()).toBeNull();
    expect(within(container).queryByRole("alert")).toBeNull();
    const response = sent[`GET ${SYNC}`]?.[0];
    if (response) expect(response.json).toHaveBeenCalledTimes(reads);
  });
});

describe("single delete", () => {
  const open = async () => {
    await render();
    await click(within(container).getAllByRole("button", { name: "Delete", exact: true })[0]);
  };

  it.each([
    ["HTTP error with a server message", () => reply({ error: "internal detail" }, 500), "Could not delete combo. Try again."],
    ["unreadable HTTP error", () => unreadable(503), "Could not delete combo. Try again."],
    ["null HTTP error", () => reply(null, 500), "Could not delete combo. Try again."],
    ["network failure", offline, "Offline"],
  ])("retains the combo after an %s and completes a retry", async (_name, route, message) => {
    routes["DELETE /api/combos/a"] = route;
    await open();
    await click(button("Confirm", dialog()));
    expect(dialogError()).toBe(message);
    expect(row("combo-a")).toBeTruthy();
    expect(calls("/api/settings", "PATCH")).toHaveLength(0);

    routes["DELETE /api/combos/a"] = () => reply({ success: true });
    await click(button("Confirm", dialog()));
    expect(dialog()).toBeNull();
    expect(row("combo-a")).toBeNull();
    expect(calls("/api/combos/a", "DELETE")).toEqual([
      ["/api/combos/a", { method: "DELETE" }],
      ["/api/combos/a", { method: "DELETE" }],
    ]);
  });

  it.each([
    ["an unreadable success body", () => unreadable(200)],
    ["an empty 204", () => unreadable(204)],
  ])("accepts %s because only the status decides", async (_name, route) => {
    routes["DELETE /api/combos/a"] = route;
    await open();
    await click(button("Confirm", dialog()));
    expect(dialog()).toBeNull();
    expect(row("combo-a")).toBeNull();
    expect(calls("/api/settings", "PATCH")).toHaveLength(1);
  });

  it("completes a 200 whose body never settles without reading it", async () => {
    routes["DELETE /api/combos/a"] = stalled;
    await open();
    await click(button("Confirm", dialog()));
    expect(dialog()).toBeNull();
    expect(row("combo-a")).toBeNull();
    expect(row("combo-b")).toBeTruthy();
    expect(calls("/api/settings", "PATCH")).toHaveLength(1);
    expect(sent["DELETE /api/combos/a"][0].json).not.toHaveBeenCalled();
    expect(calls("/api/combos/a", "DELETE")).toEqual([["/api/combos/a", { method: "DELETE" }]]);
  });
});

describe("bulk delete", () => {
  const run = async () => {
    await render();
    await click(within(container).getByRole("checkbox", { name: "Select combo-a" }));
    await click(within(container).getByRole("checkbox", { name: "Select combo-b" }));
    await click(button("Delete (2)"));
    await click(button("Delete", dialog()));
  };

  it("removes accepted deletes and counts an HTTP rejection", async () => {
    routes["DELETE /api/combos/b"] = () => unreadable(500);
    await run();
    expect(row("combo-a")).toBeNull();
    expect(row("combo-b")).toBeTruthy();
    expect(within(container).getByRole("alert").textContent)
      .toBe("1 combo could not be deleted. They remain in the list. Try again.");
    expect(dialog()).toBeNull();
  });

  it("completes 200s whose bodies never settle without reading them", async () => {
    routes["DELETE /api/combos/a"] = stalled;
    routes["DELETE /api/combos/b"] = stalled;
    await run();
    expect(dialog()).toBeNull();
    expect(row("combo-a")).toBeNull();
    expect(row("combo-b")).toBeNull();
    expect(within(container).queryByRole("alert")).toBeNull();
    expect(calls("/api/settings", "PATCH")).toHaveLength(1);
    expect(sent["DELETE /api/combos/a"][0].json).not.toHaveBeenCalled();
    expect(sent["DELETE /api/combos/b"][0].json).not.toHaveBeenCalled();
  });

  it("keeps every row and writes no strategy when a delete rejects on the network", async () => {
    routes["DELETE /api/combos/b"] = offline;
    await run();
    expect(dialogError()).toBe("Failed to delete selected combos. Try again.");
    expect(row("combo-a")).toBeTruthy();
    expect(row("combo-b")).toBeTruthy();
    expect(calls("/api/settings", "PATCH")).toHaveLength(0);
    expect(button("Delete", dialog()).disabled).toBe(false);
  });
});

describe("collection load", () => {
  it.each([
    ["server message", () => reply({ error: "Combos down" }, 500), "Combos down"],
    ["unreadable body", () => unreadable(200), "Unexpected token <"],
    ["network failure", offline, "Offline"],
  ])("shows a combos %s and recovers on Retry", async (_name, route, message) => {
    routes["GET /api/combos"] = route;
    await render();
    expect(within(container).getByRole("alert").textContent).toContain(message);
    expect(row("combo-a")).toBeNull();

    routes["GET /api/combos"] = () => reply({ combos: [first] });
    await click(button("Retry"));
    expect(row("combo-a")).toBeTruthy();
    expect(within(container).queryByRole("alert")).toBeNull();
  });
});

describe("create and update rejection bodies", () => {
  it.each([
    ["server message", () => reply({ error: "Name taken" }, 400), "Name taken"],
    ["unreadable body", () => unreadable(500), "Failed to create combo"],
    ["literal null body", () => reply(null, 500), "Network error"],
    ["network failure", offline, "Network error"],
  ])("keeps the duplicate (create) outcome for a %s", async (_name, route, message) => {
    routes["POST /api/combos"] = route;
    await render();
    await click(within(container).getAllByRole("button", { name: "Duplicate combo" })[0]);
    expect(within(container).getByRole("alert").textContent).toBe(message);
    expect(loads()).toBe(1);
  });

  it.each([
    ["unreadable body", () => unreadable(500), "Failed to update combo"],
    ["literal null body", () => reply(null, 500), "Network error"],
  ])("keeps the allow-list (update) outcome for an %s", async (_name, route, message) => {
    routes["PUT /api/combos/a"] = route;
    await render();
    await click(within(container).getAllByRole("button", { name: /Clear \(unrestrict\)/ })[0]);
    expect(container.textContent).toContain(message);
    expect(loads()).toBe(1);
  });

  it("never reads a successful create body before reloading", async () => {
    routes["POST /api/combos"] = () => unreadable(200);
    await render();
    await click(within(container).getAllByRole("button", { name: "Duplicate combo" })[0]);
    expect(sent["POST /api/combos"][0].json).not.toHaveBeenCalled();
    expect(loads()).toBe(2);
    expect(within(container).queryByRole("alert")).toBeNull();
  });
});
