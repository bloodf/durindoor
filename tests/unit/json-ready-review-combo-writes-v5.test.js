// @vitest-environment happy-dom
/**
 * V5 review combos page delete/create/update on the shared JSON client. The real page,
 * the real form modal and the real `@/shared/utils/api` run here; only `fetch` and
 * unrelated child components are synthetic.
 */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { within } from "@testing-library/dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const modals = vi.hoisted(() => ({}));
// Pass-through: records the page's props and still renders the real modal.
vi.mock("../../src/shared/ui/v5/combos/ReviewComboFormModal.jsx", async (importOriginal) => {
  const real = await importOriginal();
  const { createElement } = await import("react");
  return {
    default: (props) => {
      modals["combo" in props ? "edit" : "create"] = props;
      return createElement(real.default, props);
    },
  };
});
vi.mock("@/shared/components", () => ({ ModelSelectModal: () => null, CapacityBadges: () => null, CardSkeleton: () => null }));
vi.mock("@/shared/hooks/useModelCaps", () => ({ useModelCaps: () => ({ getCaps: () => null }) }));
vi.mock("@/shared/components/DocsLink", () => ({ default: () => null }));
vi.mock("../../src/app/(dashboard)/dashboard/combos/ConnectionGroupsPanel.jsx", () => ({ default: () => null }));
vi.mock("../../src/app/(dashboard)/dashboard/combos/components/ComboUsageReport.jsx", () => ({ default: () => null }));

import useSettingsStore from "@/store/settingsStore";
import ReviewCombosPage from "../../src/shared/ui/v5/combos/ReviewCombosPage.jsx";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const COMBOS = "/api/combos";
const ONE = "/api/combos/a";
const CREATE = `POST ${COMBOS}`;
const UPDATE = `PUT ${ONE}`;
const DELETE_A = `DELETE ${ONE}`;
const DELETE_B = "DELETE /api/combos/b";
const PATCH = "PATCH /api/settings";
const DELETE_FAILED = "Could not delete combo. Try again.";
const BULK_FAILED = "Failed to delete selected combos. Try again.";

// `json()` parses real body text, so malformed and empty bodies reject exactly as fetch's would.
const reply = (status, text) => ({
  ok: status >= 200 && status < 300,
  status,
  statusText: "",
  json: vi.fn(async () => JSON.parse(text)),
});
const json = (status, body) => reply(status, JSON.stringify(body));
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
};
/** Headers have arrived but the body never settles. */
const stalled = (status) => ({ ...reply(status, "{}"), json: vi.fn(() => new Promise(() => {})) });
const offline = () => new TypeError("Offline");
const aborted = () => new DOMException("Aborted", "AbortError");

const first = { id: "a", name: "combo-a", models: ["x/y"], allowedConnectionIds: ["conn"] };
const second = { id: "b", name: "combo-b", models: [] };
const strategies = { "combo-a": { fallbackStrategy: "smart" }, "combo-b": { fallbackStrategy: "fusion" } };
const payload = { name: "fresh", models: ["a/b"], capabilities: { vision: true } };

let container, root, routes, log;

/** A route is a response, an Error to reject with, a promise, or a function returning one. */
const fetchImpl = async (url, init) => {
  const key = `${init?.method || "GET"} ${url}`;
  let next = routes[key];
  if (typeof next === "function") next = next(init);
  next = await next;
  if (next instanceof Error || next instanceof DOMException) throw next;
  return next ?? json(200, {});
};

const calls = (key) => fetch.mock.calls.filter(([url, init]) => `${init?.method || "GET"} ${url}` === key);
const loads = () => calls(`GET ${COMBOS}`).length;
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
const dialog = () => document.body.querySelector("dialog");
const row = (name) => within(container).queryByText(name);
const alertText = () => within(container).queryByRole("alert")?.textContent ?? null;
const statusText = () => within(container).queryAllByRole("status").map((node) => node.textContent);
const logged = (label) => log.mock.calls.filter(([first_]) => first_ === label).map(([, detail]) => detail);

/** Start a modal save without waiting for it; `done` reports whether the handler returned. */
async function save(kind, data = payload) {
  const state = { done: false, value: "unset" };
  await act(async () => {
    state.promise = modals[kind].onSave(data).then((value) => { state.done = true; state.value = value; });
  });
  await flush();
  return state;
}
const openCreate = async () => {
  await render();
  await click(button("Create Combo"));
  expect(modals.create.isOpen).toBe(true);
};
const openEdit = async () => {
  await render();
  await click(within(container).getAllByRole("button", { name: "Edit", exact: true })[0]);
  expect(modals.edit.isOpen).toBe(true);
};

beforeEach(() => {
  routes = {
    [`GET ${COMBOS}`]: () => json(200, { combos: [first, second] }),
    "GET /api/providers": () => json(200, { connections: [{ id: "conn", provider: "openai", name: "Account", isActive: true }] }),
    "GET /api/connection-groups": () => json(200, { groups: [] }),
    "GET /api/settings": () => json(200, { comboStrategies: strategies }),
    [PATCH]: (init) => json(200, JSON.parse(init.body)),
  };
  for (const key of Object.keys(modals)) delete modals[key];
  log = vi.spyOn(console, "log").mockImplementation(() => {});
  vi.stubGlobal("fetch", vi.fn(fetchImpl));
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

const WRITES = [
  {
    kind: "create", key: CREATE, url: COMBOS, method: "POST", open: openCreate,
    fallback: "Failed to create combo", done: "Created fresh", errorLabel: "Error creating combo:",
  },
  {
    kind: "edit", key: UPDATE, url: ONE, method: "PUT", open: openEdit,
    fallback: "Failed to update combo", done: "Saved fresh", errorLabel: "Error updating combo:",
  },
];

describe.each(WRITES)("$method combo", ({ kind, key, url, method, open, fallback, done, errorLabel }) => {
  it("sends the original method, JSON header and untouched payload", async () => {
    routes[key] = json(200, {});
    await open();
    await save(kind);
    expect(fetch.mock.calls.filter(([, init]) => init?.method === method)).toStrictEqual([
      [url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) }],
    ]);
  });

  it.each([
    ["an unreadable 200", () => reply(200, "<html>")],
    ["a literal null 201", () => reply(201, "null")],
    ["an error-shaped 200", () => json(200, { error: "ignored" })],
    ["an empty 204", () => reply(204, "")],
    ["an empty 205", () => reply(205, "")],
    ["a never-settling 200", () => stalled(200)],
  ])("accepts %s without reading it, then reloads and closes", async (_label, make) => {
    const response = make();
    routes[key] = response;
    await open();
    const state = await save(kind);
    expect(state).toMatchObject({ done: true, value: { ok: true } });
    expect(response.json).not.toHaveBeenCalled();
    expect(loads()).toBe(2);
    expect(modals[kind].isOpen).toBe(false);
    expect(statusText()).toContain(done);
  });

  it("keeps the modal open until the reload finishes", async () => {
    routes[key] = json(200, {});
    await open();
    const reload = deferred();
    routes[`GET ${COMBOS}`] = reload.promise;
    const state = await save(kind);
    expect(loads()).toBe(2);
    expect(state.done).toBe(false);
    expect(modals[kind].isOpen).toBe(true);
    expect(statusText()).not.toContain(done);

    await act(async () => { reload.resolve(json(200, { combos: [first] })); await state.promise; });
    expect(state.value).toEqual({ ok: true });
    expect(modals[kind].isOpen).toBe(false);
    expect(statusText()).toContain(done);
  });

  it.each([
    ["a server message", () => json(400, { error: "Name taken" }), "Name taken"],
    ["a body without a message", () => json(409, {}), null],
    ["an empty message", () => json(409, { error: "" }), null],
    ["a primitive body", () => json(500, "boom"), null],
    ["a malformed body", () => reply(500, "<html>"), null],
    ["an empty body", () => reply(502, ""), null],
    // Synthetic: a non-OK 204/205 proves the status never skips the error body.
    ["a 204 carrying a message", () => ({ ...json(204, { error: "Odd 204" }), ok: false }), "Odd 204"],
    ["an empty 205", () => ({ ...reply(205, ""), ok: false }), null],
    ["a body read that aborts", () => ({ ...reply(500, ""), json: vi.fn(async () => { throw aborted(); }) }), null],
  ])("returns the rejection for %s after one body read", async (_label, make, message) => {
    const response = make();
    routes[key] = response;
    await open();
    const state = await save(kind);
    expect(state.value).toStrictEqual({ ok: false, error: message ?? fallback });
    expect(response.json).toHaveBeenCalledTimes(1);
    expect(loads()).toBe(1);
    expect(modals[kind].isOpen).toBe(true);
    expect(statusText()).not.toContain(done);
    expect(logged(errorLabel)).toEqual([]);
    expect(logged("Combo update rejected:")).toEqual(kind === "edit" ? [message ?? fallback] : []);
  });

  it.each([
    ["a literal null error body", () => reply(500, "null"), TypeError],
    ["a network failure", offline, TypeError],
    ["an aborted request", aborted, DOMException],
  ])("reports a network error for %s", async (_label, make, type) => {
    routes[key] = make();
    await open();
    const state = await save(kind);
    expect(state.value).toStrictEqual({ ok: false, error: "Network error" });
    expect(loads()).toBe(1);
    expect(modals[kind].isOpen).toBe(true);
    expect(logged(errorLabel)).toHaveLength(1);
    expect(logged(errorLabel)[0]).toBeInstanceOf(type);
    expect(logged("Combo update rejected:")).toEqual([]);
  });

  it("stays pending while the error body is unread", async () => {
    const body = deferred();
    routes[key] = { ...reply(500, ""), json: vi.fn(() => body.promise) };
    await open();
    const state = await save(kind);
    expect(state.done).toBe(false);
    expect(modals[kind].isOpen).toBe(true);

    await act(async () => { body.resolve({ error: "Late" }); await state.promise; });
    expect(state.value).toEqual({ ok: false, error: "Late" });
  });
});

describe("operation error banner", () => {
  const duplicate = () => within(container).getAllByRole("button", { name: "Duplicate combo" })[0];

  it("is cleared by the next create but left alone by an update", async () => {
    routes[CREATE] = json(400, { error: "Name taken" });
    routes[UPDATE] = json(200, {});
    await render();
    await click(duplicate());
    expect(alertText()).toBe("Name taken");

    await click(button("Clear (unrestrict)"));
    expect(calls(UPDATE)).toStrictEqual([[ONE, {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ allowedConnectionIds: [] }),
    }]]);
    expect(alertText()).toBe("Name taken");

    const pending = deferred();
    routes[CREATE] = pending.promise;
    await click(duplicate());
    expect(alertText()).toBeNull();
    await act(async () => pending.resolve(json(201, {})));
  });

  it("copies the strategy of a duplicate only after the create is accepted", async () => {
    routes[CREATE] = json(500, {});
    await render();
    await click(duplicate());
    expect(calls(PATCH)).toHaveLength(0);

    routes[CREATE] = stalled(201);
    await click(duplicate());
    expect(calls(PATCH)).toHaveLength(1);
    expect(JSON.parse(calls(PATCH)[0][1].body).comboStrategies["combo-a-copy"]).toEqual(strategies["combo-a"]);
  });
});

describe("single delete", () => {
  const open = async () => {
    await render();
    await click(within(container).getAllByRole("button", { name: "Delete", exact: true })[0]);
  };

  it.each([200, 204])("accepts a %i on status alone and prunes only that strategy", async (status) => {
    const response = stalled(status);
    routes[DELETE_A] = response;
    await open();
    await click(button("Confirm", dialog()));
    expect(calls(DELETE_A)).toStrictEqual([[ONE, { method: "DELETE" }]]);
    expect(response.json).not.toHaveBeenCalled();
    expect(dialog()).toBeNull();
    expect(row("combo-a")).toBeNull();
    expect(row("combo-b")).toBeTruthy();
    expect(JSON.parse(calls(PATCH)[0][1].body)).toEqual({ comboStrategies: { "combo-b": strategies["combo-b"] } });
  });

  it.each([403, 500])("rejects a %i on status alone and keeps everything", async (status) => {
    const response = stalled(status);
    routes[DELETE_A] = response;
    await open();
    await click(button("Confirm", dialog()));
    expect(response.json).not.toHaveBeenCalled();
    expect(within(dialog()).getByRole("alert").textContent).toBe(DELETE_FAILED);
    expect(button("Confirm", dialog()).disabled).toBe(false);
    expect(row("combo-a")).toBeTruthy();
    expect(calls(PATCH)).toHaveLength(0);
  });

  it.each([
    ["network failure", offline, "Offline"],
    ["abort", aborted, "Aborted"],
  ])("surfaces a %s unchanged and keeps everything", async (_label, make, message) => {
    routes[DELETE_A] = make();
    await open();
    await click(button("Confirm", dialog()));
    expect(within(dialog()).getByRole("alert").textContent).toBe(message);
    expect(button("Confirm", dialog()).disabled).toBe(false);
    expect(row("combo-a")).toBeTruthy();
    expect(calls(PATCH)).toHaveLength(0);
  });

  it("changes nothing while the delete is still in flight", async () => {
    const pending = deferred();
    routes[DELETE_A] = pending.promise;
    await open();
    await click(button("Confirm", dialog()));
    expect(button("Confirm", dialog()).disabled).toBe(true);
    expect(row("combo-a")).toBeTruthy();
    expect(calls(PATCH)).toHaveLength(0);

    await act(async () => pending.resolve(stalled(200)));
    await flush();
    expect(dialog()).toBeNull();
    expect(row("combo-a")).toBeNull();
    expect(calls(PATCH)).toHaveLength(1);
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

  it("issues deletes in parallel, then prunes only the accepted ones without reading bodies", async () => {
    const a = deferred();
    const b = deferred();
    routes[DELETE_A] = a.promise;
    routes[DELETE_B] = b.promise;
    await run();
    expect(calls(DELETE_A)).toStrictEqual([[ONE, { method: "DELETE" }]]);
    expect(calls(DELETE_B)).toStrictEqual([["/api/combos/b", { method: "DELETE" }]]);

    const accepted = stalled(204);
    const refused = stalled(500);
    await act(async () => b.resolve(refused));
    expect(calls(PATCH)).toHaveLength(0);
    await act(async () => a.resolve(accepted));
    await flush();
    expect(accepted.json).not.toHaveBeenCalled();
    expect(refused.json).not.toHaveBeenCalled();
    expect(row("combo-a")).toBeNull();
    expect(row("combo-b")).toBeTruthy();
    expect(alertText()).toBe("1 combo could not be deleted. They remain in the list. Try again.");
    expect(JSON.parse(calls(PATCH)[0][1].body)).toEqual({ comboStrategies: { "combo-b": strategies["combo-b"] } });
  });

  it.each([
    ["network failure", offline],
    ["abort", aborted],
  ])("keeps every row and writes no strategy on a %s", async (_label, make) => {
    routes[DELETE_A] = stalled(200);
    routes[DELETE_B] = make();
    await run();
    expect(within(dialog()).getByRole("alert").textContent).toBe(BULK_FAILED);
    expect(row("combo-a")).toBeTruthy();
    expect(row("combo-b")).toBeTruthy();
    expect(calls(PATCH)).toHaveLength(0);
    expect(button("Delete", dialog()).disabled).toBe(false);
  });
});
