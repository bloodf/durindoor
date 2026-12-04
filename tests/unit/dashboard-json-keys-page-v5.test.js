// @vitest-environment happy-dom
/**
 * Rendered JSON-handling behavior of the API Keys page: which requests it
 * sends, and what the operator sees when a response is rejected, null or
 * unreadable. Only the transport and presentational components are mocked.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const { copy } = vi.hoisted(() => ({ copy: vi.fn() }));
const h = (...args) => React.createElement(...args);

vi.mock("@/shared/hooks/useCopyToClipboard", () => ({ useCopyToClipboard: () => ({ copied: null, copy }) }));
vi.mock("@/shared/ui/components/Card.jsx", () => ({
  Card: ({ children }) => h("section", null, children),
  CardHeader: ({ title, actions }) => h("header", null, title, actions),
  CardContent: ({ children }) => h("div", null, children),
}));
vi.mock("@/shared/ui/components/Button.jsx", () => ({ default: ({ children, icon, ...props }) => h("button", props, children) }));
vi.mock("@/shared/ui/components/IconButton.jsx", () => ({
  default: ({ label, icon, ...props }) => h("button", { ...props, "aria-label": label }, label),
}));
vi.mock("@/shared/ui/components/PageHeader.jsx", () => ({ default: ({ title }) => h("h1", null, title) }));
vi.mock("@/shared/ui/components/Badge.jsx", () => ({ Badge: ({ children }) => h("span", null, children) }));
vi.mock("@/shared/ui/components/EmptyState.jsx", () => ({ default: ({ title }) => h("p", null, title) }));
vi.mock("@/shared/ui/components/Input.jsx", () => ({
  default: ({ label, ...props }) => h("input", { ...props, "aria-label": props["aria-label"] || label }),
}));
vi.mock("@/shared/ui/components/Field.jsx", () => ({ default: ({ children }) => h("div", null, children) }));
vi.mock("@/shared/ui/components/Select.jsx", () => ({ default: () => null }));
vi.mock("@/shared/ui/components/DataTable.jsx", () => ({ default: () => null }));
vi.mock("@/shared/ui/components/Checkbox.jsx", () => ({ default: () => null }));
vi.mock("@/shared/ui/components/Toggle.jsx", () => ({ default: () => null }));
vi.mock("@/shared/ui/components/Modal.jsx", () => ({
  default: ({ open, title, children, footer }) => (open ? h("dialog", { open: true, "aria-label": title }, children, footer) : null),
}));
vi.mock("@/app/(dashboard)/dashboard/keys/components/ApiKeyLimitsCard", () => ({ default: () => null }));
vi.mock("@/app/(dashboard)/dashboard/endpoint/components/StatusAlert", () => ({
  default: ({ status }) => h("p", { "data-status": status.type }, status.message),
}));
vi.mock("@/app/(dashboard)/dashboard/endpoint/components/ApiKeyPolicyFields", () => ({
  default: ({ catalog, loading }) => h("p", { "data-catalog": `${catalog.length}:${loading}` }),
}));
vi.mock("@/app/(dashboard)/dashboard/endpoint/components/ApiKeyLimits", () => ({
  KeyUsageSummary: ({ usage }) => h("p", { "data-usage": usage.label }),
  KeyLimitsModal: () => null,
}));

import KeysPageClient from "@/app/(dashboard)/dashboard/keys/KeysPageClient.jsx";
import { KEY_USAGE_POLL_MS } from "@/app/(dashboard)/dashboard/endpoint/endpointConstants";

const key = {
  id: "k1", name: "ci-deploy", maskedKey: "sk-••••", isActive: true, createdAt: "2026-01-01T00:00:00Z",
  groupIds: ["g-ci"], usage: {}, allowedCombos: [], providerConnectionIds: [],
};
const groups = [{ id: "g-ci", name: "CI" }];

/** One fake Response; `json` is a spy so unread bodies are observable. */
const reply = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, json: vi.fn(async () => body) });
const unreadable = (status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: vi.fn(async () => { throw new SyntaxError("Unexpected token <"); }),
});
const offline = () => Promise.reject(new TypeError("offline"));

let container;
let root;
let routes;
let log;

const defaults = () => ({
  "GET /api/keys": () => reply({ keys: [key], groups, providerConnections: [] }),
  "GET /api/combos": () => reply({ combos: [] }),
  "GET /api/keys/usage": () => reply({ usage: {} }),
  "GET /api/keys/policy-catalog": () => reply({ models: [] }),
});

beforeEach(() => {
  routes = defaults();
  copy.mockReset();
  log = vi.spyOn(console, "log").mockImplementation(() => {});
  vi.stubGlobal("fetch", vi.fn((url, init) => {
    const route = routes[`${init?.method || "GET"} ${url}`];
    return Promise.resolve(route ? route(init) : reply({}));
  }));
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const flush = () => act(async () => {
  for (let tick = 0; tick < 40; tick += 1) await Promise.resolve();
});
const render = async () => {
  await act(async () => root.render(h(KeysPageClient)));
  await flush();
};
const buttons = () => Array.from(container.querySelectorAll("button"));
const byText = (text) => buttons().find((node) => node.textContent.trim() === text);
const byLabel = (label) => buttons().find((node) => node.getAttribute("aria-label") === label);
const click = async (node) => {
  await act(async () => node.click());
  await flush();
};
const alerts = () => Array.from(container.querySelectorAll('[data-status="error"]'), (node) => node.textContent);
const calls = (url, method = "GET") =>
  fetch.mock.calls.filter(([target, init]) => target === url && (init?.method || "GET") === method);

describe("API Keys page JSON reads", () => {
  it("keeps bare request shapes and fills usage and catalog from good responses", async () => {
    routes["GET /api/keys/usage"] = () => reply({ usage: { k1: { label: "first" } } });
    routes["GET /api/keys/policy-catalog"] = () => reply({ models: [{ id: "a" }, { id: "b" }] });
    await render();

    expect(calls("/api/keys/usage")).toEqual([["/api/keys/usage", { cache: "no-store" }]]);
    expect(calls("/api/keys/policy-catalog")).toEqual([["/api/keys/policy-catalog"]]);
    expect(container.querySelector("[data-usage]").dataset.usage).toBe("first");
    await click(byText("Create Key"));
    expect(container.querySelector("[data-catalog]").dataset.catalog).toBe("2:false");
  });

  it("keeps the last usage through rejected polls and accepts the next good one", async () => {
    vi.useFakeTimers();
    let answer = () => reply({ usage: { k1: { label: "first" } } });
    routes["GET /api/keys/usage"] = () => answer();
    await render();
    const poll = async (next) => {
      answer = next;
      await act(async () => { await vi.advanceTimersByTimeAsync(KEY_USAGE_POLL_MS); });
      await flush();
      return container.querySelector("[data-usage]")?.dataset.usage;
    };

    const rejected = reply({ usage: {} }, 503);
    expect(await poll(() => rejected)).toBe("first");
    expect(rejected.json).not.toHaveBeenCalled();
    expect(await poll(() => reply(null))).toBe("first");
    expect(await poll(() => unreadable())).toBe("first");
    expect(await poll(() => unreadable(204))).toBe("first");
    expect(await poll(offline)).toBe("first");
    expect(await poll(() => reply({ usage: { k1: { label: "second" } } }))).toBe("second");
    expect(alerts()).toEqual([]);
  });

  it.each([
    ["an HTTP rejection, body unread and unlogged", () => reply({ error: "no" }, 500), 0, false],
    ["a JSON null body", () => reply(null), 1, true],
    ["an unreadable body", () => unreadable(), 1, true],
    ["an empty 204", () => unreadable(204), 1, true],
  ])("ends catalog loading after %s", async (_name, answer, reads, logged) => {
    const response = answer();
    routes["GET /api/keys/policy-catalog"] = () => response;
    await render();
    await click(byText("Create Key"));

    expect(container.querySelector("[data-catalog]").dataset.catalog).toBe("0:false");
    expect(response.json).toHaveBeenCalledTimes(reads);
    expect(log.mock.calls.some(([line]) => line === "Error fetching API-key policy catalog:")).toBe(logged);
  });
});

describe("API Keys page reveal", () => {
  const url = "/api/keys/k1/reveal";
  const reveal = async (answer) => {
    routes[`GET ${url}`] = answer;
    await render();
    await click(byLabel("Reveal and copy ci-deploy"));
    // The page renders reveal feedback in the create dialog's status slot.
    await click(byText("Create Key"));
  };

  it("copies the revealed secret with a one-argument read", async () => {
    await reveal(() => reply({ key: "sk-secret" }));
    expect(calls(url)).toEqual([[url]]);
    expect(copy).toHaveBeenCalledWith("sk-secret", "reveal_k1");
    expect(alerts()).toEqual([]);
  });

  it.each([
    ["the server error", () => reply({ error: "Reveal is disabled" }, 403), "Reveal is disabled"],
    ["the server error on a 200 without a key", () => reply({ error: "Not stored" }), "Not stored"],
    ["a 200 without a key", () => reply({}), "Failed to reveal key"],
    ["a JSON null success", () => reply(null), "Failed to reveal key"],
    ["a JSON null rejection", () => reply(null, 500), "Failed to reveal key"],
    ["an unreadable success", () => unreadable(), "Failed to reveal key"],
    ["an unreadable rejection", () => unreadable(502), "Failed to reveal key"],
    ["an empty 204", () => unreadable(204), "Failed to reveal key"],
    ["a network failure", offline, "Failed to reveal key"],
  ])("copies nothing and shows %s", async (_name, answer, message) => {
    await reveal(answer);
    expect(copy).not.toHaveBeenCalled();
    expect(alerts()).toEqual([message]);
  });
});

describe("API Keys page key update", () => {
  const url = "/api/keys/k1";
  const dialog = () => container.querySelector("dialog");
  const save = () => click(byText("Save"));
  const chip = () => buttons().find((node) => node.textContent.trim() === "CI" && node.closest("dialog"));
  const edit = async (answer) => {
    routes[`PUT ${url}`] = answer;
    await render();
    await click(byLabel("Edit ci-deploy"));
  };

  it("sends the JSON write unchanged, applies the returned key and closes", async () => {
    await edit(() => reply({ key: { ...key, name: "renamed" } }));
    await save();

    const [[, init]] = calls(url, "PUT");
    expect(Object.keys(init).sort()).toEqual(["body", "headers", "method"]);
    expect(init.headers).toEqual({ "Content-Type": "application/json" });
    expect(JSON.parse(init.body)).toMatchObject({ groupIds: ["g-ci"], allowedCombos: [], isAdmin: false });
    expect(dialog()).toBeNull();
    expect(byLabel("Edit renamed")).toBeDefined();
  });

  it.each([
    ["the server error", () => reply({ error: "Not allowed" }, 403), "Not allowed", false],
    // Predecessor parity: a literal null error body made `data.error` throw, so
    // the write was logged; an unreadable one fell back to {} and was not.
    ["a JSON null rejection", () => reply(null, 400), "Failed to update API key", true],
    ["an unreadable rejection", () => unreadable(400), "Failed to update API key", false],
    ["an unreadable success", () => unreadable(), "Failed to update API key", true],
    ["an empty 204", () => unreadable(204), "Failed to update API key", true],
    ["a network failure", offline, "Failed to update API key", true],
  ])("stays open on %s, then saves on retry", async (_name, answer, message, logged) => {
    await edit(answer);
    await save();

    expect(dialog()).not.toBeNull();
    expect(alerts()).toEqual([message]);
    expect(log.mock.calls.some(([line]) => line === "Error updating key details:")).toBe(logged);
    // Only a 400 that names a group re-reads the catalog.
    expect(calls("/api/keys")).toHaveLength(1);

    routes[`PUT ${url}`] = () => reply({ key });
    await save();
    expect(dialog()).toBeNull();
  });

  it("logs the engine TypeError for a JSON null rejection, as reading its error did before", async () => {
    let expected;
    try { null.error; } catch (error) { expected = error; }
    await edit(() => reply(null, 400));
    await save();

    const logged = log.mock.calls.filter(([line]) => line === "Error updating key details:");
    expect(logged).toHaveLength(1);
    expect(logged[0][1]).toBeInstanceOf(TypeError);
    expect(logged[0][1].message).toBe(expected.message);
    expect(alerts()).toEqual(["Failed to update API key"]);
    expect(calls("/api/keys")).toHaveLength(1);
  });

  it("drops a deleted group after a 400 and retries without it", async () => {
    await edit(() => reply({ error: "Group not found" }, 400));
    routes["GET /api/keys"] = () => reply({ keys: [{ ...key, groupIds: [] }], groups: [], providerConnections: [] });
    await act(async () => byText("Save").click());

    expect(calls("/api/keys")).toEqual([["/api/keys"], ["/api/keys"]]);
    expect(alerts()).toEqual(["Group not found"]);
    expect(chip()).toBeUndefined();

    routes[`PUT ${url}`] = () => reply({ key: { ...key, groupIds: [] } });
    await save();
    expect(JSON.parse(calls(url, "PUT").at(-1)[1].body).groupIds).toEqual([]);
    expect(dialog()).toBeNull();
  });

  it.each([
    ["rejected", () => reply({ groups: [] }, 500), 0],
    ["JSON null", () => reply(null), 1],
    ["unreadable", () => unreadable(), 1],
    ["unreachable", offline, null],
  ])("keeps the selection when the group re-read is %s", async (_name, answer, reads) => {
    await edit(() => reply({ error: "Group not found" }, 400));
    let refresh;
    routes["GET /api/keys"] = () => { refresh = answer(); return refresh; };
    await save();

    if (reads === null) await expect(refresh).rejects.toThrow("offline");
    else expect(refresh.json).toHaveBeenCalledTimes(reads);
    expect(alerts()).toEqual(["Group not found"]);
    expect(chip().getAttribute("aria-pressed")).toBe("true");
    expect(byLabel("Edit ci-deploy")).toBeDefined();
  });
});

describe("API Keys page status-only writes", () => {
  it("confirms a revoke from the status without waiting for a success body", async () => {
    const response = { ok: true, status: 200, json: vi.fn(() => new Promise(() => {})) };
    routes["DELETE /api/keys/k1"] = () => response;
    await render();
    await click(byLabel("Delete ci-deploy"));
    await click(byText("Confirm"));

    expect(response.json).not.toHaveBeenCalled();
    expect(byLabel("Edit ci-deploy")).toBeUndefined();
  });
});
