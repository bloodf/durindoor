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

// The double stays the default; reveal-ordering tests below switch to the real hook.
const { realClipboard } = vi.hoisted(() => ({ realClipboard: { on: false } }));
vi.mock("@/shared/hooks/useCopyToClipboard", async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, useCopyToClipboard: (...args) => (realClipboard.on ? actual.useCopyToClipboard(...args) : { copied: null, copy, beginCopy: () => ({ isCurrent: () => true, copy }), cancelCopy: () => {} }) };
});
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
    expect(container.querySelector('dialog[aria-label="Create API Key"]')).toBeNull();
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
    ["a missing updated key", () => reply({}), "Failed to update API key", true],
    ["a different updated key", () => reply({ key: { id: "other" } }), "Failed to update API key", true],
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

describe("key editor submission", () => {
  const input = async (label, value) => {
    const field = container.querySelector(`input[aria-label="${label}"]`);
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(field, value);
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };
  const start = async () => {
    await render();
    await click(byText("Create Key"));
    await input("Key Name", "New client");
  };

  it("preserves the draft and explains an invalid daily limit without issuing a key", async () => {
    await start();
    await input("Daily token limit", "3.5");
    await click(byText("Create"));
    expect(calls("/api/keys", "POST")).toHaveLength(0);
    expect(alerts()).toContain("Daily limit must be a non-negative whole number");
    expect(container.querySelector('input[aria-label="Key Name"]').value).toBe("New client");
    await input("Daily token limit", "3");
    expect(alerts()).toEqual([]);
  });

  it("blocks duplicate submissions and opens just the secret dialog before a slow list refresh", async () => {
    let finish;
    let refresh;
    routes["POST /api/keys"] = () => new Promise((resolve) => { finish = resolve; });
    await start();
    routes["GET /api/keys"] = () => new Promise((resolve) => { refresh = resolve; });
    const create = byText("Create");
    await act(async () => { create.click(); create.click(); });
    expect(calls("/api/keys", "POST")).toHaveLength(1);
    expect(create.disabled).toBe(true);
    await act(async () => finish(reply({ key: "sk-new" })));
    expect(container.querySelectorAll("dialog")).toHaveLength(1);
    expect(container.querySelector('dialog[aria-label="API Key Created"] input').value).toBe("sk-new");
    await act(async () => refresh(reply({ keys: [key] })));
    await click(byText("Done"));
    expect(container.innerHTML).not.toContain("sk-new");
  });

  it("handles a confirmed creation with a lost body without inviting another write", async () => {
    routes["POST /api/keys"] = () => unreadable();
    await start();
    await click(byText("Create"));
    expect(calls("/api/keys", "POST")).toHaveLength(1);
    expect(calls("/api/keys")).toHaveLength(2);
    expect(container.querySelector("dialog")).toBeNull();
    expect(container.querySelector('[data-status="warning"]').textContent).toContain("Reveal and copy");
  });

  it("allows just one edit save while a key write is pending", async () => {
    let finish;
    routes["PUT /api/keys/k1"] = () => new Promise((resolve) => { finish = resolve; });
    await render();
    await click(byLabel("Edit ci-deploy"));
    const save = byText("Save");
    await act(async () => { save.click(); save.click(); });
    expect(calls("/api/keys/k1", "PUT")).toHaveLength(1);
    expect(save.disabled).toBe(true);
    await act(async () => finish(reply({ key })));
    expect(container.querySelector("dialog")).toBeNull();
  });
});

describe("API Keys page reveal ordering with the real clipboard hook", () => {
  const other = { ...key, id: "k2", name: "ci-staging" };
  let writeText;
  const deferred = () => {
    const d = {};
    d.promise = new Promise((resolve, reject) => { d.resolve = resolve; d.reject = reject; });
    return d;
  };
  /** Hold the reveal read of one fictional key until the test answers it. */
  const hold = (id) => {
    const d = deferred();
    routes[`GET /api/keys/${id}/reveal`] = () => d.promise;
    return d;
  };
  const answer = async (d, outcome) => {
    await act(async () => { if (outcome instanceof Error) d.reject(outcome); else d.resolve(outcome); });
    await flush();
  };
  const reveal = (name) => click(byLabel(`Reveal and copy ${name}`));
  const input = async (label, value) => {
    const field = container.querySelector(`input[aria-label="${label}"]`);
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(field, value);
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };
  const outcomes = [
    ["a secret", () => reply({ key: "sk-fake-stale" })],
    ["a rejection", () => reply({ error: "Reveal is disabled" }, 403)],
    ["a network failure", () => new TypeError("offline")],
  ];

  beforeEach(() => {
    realClipboard.on = true;
    writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    routes["GET /api/keys"] = () => reply({ keys: [key, other], groups, providerConnections: [] });
  });
  afterEach(() => { realClipboard.on = false; });

  it("copies a current reveal and reports a current failure", async () => {
    const first = hold("k1");
    await render();
    await reveal("ci-deploy");
    await answer(first, reply({ key: "sk-fake-current" }));
    expect(writeText.mock.calls).toEqual([["sk-fake-current"]]);
    expect(alerts()).toEqual([]);

    const second = hold("k2");
    await reveal("ci-staging");
    await answer(second, reply({ error: "Reveal is disabled" }, 403));
    expect(alerts()).toEqual(["Reveal is disabled"]);
    expect(writeText).toHaveBeenCalledTimes(1);
  });

  it.each(outcomes)("ignores an older reveal answered after a newer one: %s", async (_name, outcome) => {
    const older = hold("k1");
    const newer = hold("k2");
    await render();
    await reveal("ci-deploy");
    await reveal("ci-staging");
    await answer(newer, reply({ key: "sk-fake-newer" }));
    expect(writeText.mock.calls).toEqual([["sk-fake-newer"]]);
    await answer(older, outcome());
    expect(writeText.mock.calls).toEqual([["sk-fake-newer"]]);
    expect(alerts()).toEqual([]);
  });

  it("ignores an older reveal answered first while a newer click on another row is still pending", async () => {
    const older = hold("k1");
    const newer = hold("k2");
    await render();
    await reveal("ci-deploy");
    await reveal("ci-staging");
    await answer(older, reply({ key: "sk-fake-older" }));
    expect(writeText).not.toHaveBeenCalled();
    await answer(newer, reply({ key: "sk-fake-newer" }));
    expect(writeText.mock.calls).toEqual([["sk-fake-newer"]]);
  });

  it.each(outcomes)("ignores an answer that arrives after the page unmounted: %s", async (_name, outcome) => {
    const pending = hold("k1");
    await render();
    await reveal("ci-deploy");
    await act(async () => root.unmount());
    await answer(pending, outcome());
    expect(writeText).not.toHaveBeenCalled();
  });

  it.each(outcomes)("ignores an answer that arrives after the secret modal copied another value: %s", async (_name, outcome) => {
    const pending = hold("k1");
    routes["POST /api/keys"] = () => reply({ key: "sk-fake-created" });
    await render();
    await reveal("ci-deploy");
    await click(byText("Create Key"));
    await input("Key Name", "New client");
    await click(byText("Create"));
    expect(container.querySelector('dialog[aria-label="API Key Created"]')).not.toBeNull();
    await click(byText("Copy"));
    expect(writeText.mock.calls).toEqual([["sk-fake-created"]]);
    await answer(pending, outcome());
    expect(writeText.mock.calls).toEqual([["sk-fake-created"]]);
    expect(alerts()).toEqual([]);
  });

  it.each(outcomes)("ignores an answer that arrives after its own key was revoked: %s", async (_name, outcome) => {
    const pending = hold("k1");
    routes["DELETE /api/keys/k1"] = () => reply({});
    await render();
    await reveal("ci-deploy");
    await click(byLabel("Delete ci-deploy"));
    await click(byText("Confirm"));
    expect(byLabel("Edit ci-deploy")).toBeUndefined();
    await answer(pending, outcome());
    expect(writeText).not.toHaveBeenCalled();
    expect(alerts()).toEqual([]);
  });

  it.each(outcomes)("ignores an answer that arrives after its own key was rotated: %s", async (_name, outcome) => {
    const pending = hold("k1");
    routes["POST /api/keys/k1/rotate"] = () => reply({ key: "sk-fake-rotated" });
    await render();
    await reveal("ci-deploy");
    await click(byLabel("Rotate API key ci-deploy"));
    await click(byText("Confirm"));
    expect(container.querySelector('dialog[aria-label="API Key Rotated"]')).not.toBeNull();
    await answer(pending, outcome());
    expect(writeText).not.toHaveBeenCalled();
    expect(alerts()).toEqual([]);
  });

  it("keeps a reveal valid when another key is rotated, or when its own rotation was refused", async () => {
    const pending = hold("k2");
    routes["POST /api/keys/k1/rotate"] = () => reply({ key: "sk-fake-rotated" });
    await render();
    await reveal("ci-staging");
    await click(byLabel("Rotate API key ci-deploy"));
    await click(byText("Confirm"));
    await answer(pending, reply({ key: "sk-fake-staging" }));
    expect(writeText.mock.calls).toEqual([["sk-fake-staging"]]);

    const refused = hold("k1");
    routes["POST /api/keys/k1/rotate"] = () => reply({ error: "Rotation failed" }, 500);
    await reveal("ci-deploy");
    await click(byLabel("Rotate API key ci-deploy"));
    await click(byText("Confirm"));
    await answer(refused, reply({ key: "sk-fake-still-valid" }));
    expect(writeText.mock.calls).toEqual([["sk-fake-staging"], ["sk-fake-still-valid"]]);
  });

  const succeeded = () => byLabel("Reveal and copy ci-deploy").className.includes("text-dd-success");

  it("residual: a repeated reveal clears the earlier success check while its error is shown", async () => {
    const first = hold("k1");
    await render();
    await reveal("ci-deploy");
    await answer(first, reply({ key: "sk-fake-first" }));
    expect(writeText.mock.calls).toEqual([["sk-fake-first"]]);
    expect(succeeded()).toBe(true);

    const repeated = hold("k1");
    await reveal("ci-deploy");
    expect(succeeded()).toBe(false);
    await answer(repeated, reply({ error: "Reveal is disabled" }, 403));
    expect(alerts()).toEqual(["Reveal is disabled"]);
    expect(succeeded()).toBe(false);
    expect(writeText).toHaveBeenCalledTimes(1);
  });

  it("residual: an older native write landing after a failed repeated reveal does not bring the check back", async () => {
    const first = hold("k1");
    let landed;
    writeText.mockImplementationOnce(() => new Promise((resolve) => { landed = resolve; }));
    await render();
    await reveal("ci-deploy");
    await answer(first, reply({ key: "sk-fake-first" }));
    expect(succeeded()).toBe(false);

    const repeated = hold("k1");
    await reveal("ci-deploy");
    await answer(repeated, reply({ error: "Reveal is disabled" }, 403));
    expect(alerts()).toEqual(["Reveal is disabled"]);
    await act(async () => { landed(); });
    await flush();
    expect(succeeded()).toBe(false);
    expect(alerts()).toEqual(["Reveal is disabled"]);
    expect(writeText).toHaveBeenCalledTimes(1);
  });

  describe("late fallback after the reveal was already answered", () => {
    /** Document command recorder; `restore` puts the original back. */
    const stubExecCommand = () => {
      const previous = document.execCommand;
      const writes = [];
      document.execCommand = vi.fn(() => { writes.push(document.querySelector("textarea").value); return true; });
      return { writes, restore: () => { document.execCommand = previous; } };
    };
    /** Leave the next native write waiting for the browser's decision. */
    const holdNative = () => {
      const w = {};
      writeText.mockImplementationOnce(() => new Promise((resolve, reject) => { w.resolve = resolve; w.reject = reject; }));
      return w;
    };
    const decide = async (w, settle) => { await act(async () => { settle(w); }); await flush(); };
    const deny = (w) => w.reject(new Error("denied"));
    /** Reveal `name`, answer its read and stop with the native write pending. */
    const revealUntilNativePending = async (id, name, secret) => {
      const read = hold(id);
      const w = holdNative();
      await reveal(name);
      await answer(read, reply({ key: secret }));
      return w;
    };
    let exec;
    beforeEach(() => { exec = stubExecCommand(); });
    afterEach(() => { exec.restore(); });

    it("late fallback: does not write after its own key was revoked", async () => {
      routes["DELETE /api/keys/k1"] = () => reply({});
      await render();
      const w = await revealUntilNativePending("k1", "ci-deploy", "sk-fake-revoked");
      expect(writeText.mock.calls).toEqual([["sk-fake-revoked"]]);
      await click(byLabel("Delete ci-deploy"));
      await click(byText("Confirm"));
      expect(byLabel("Edit ci-deploy")).toBeUndefined();
      await decide(w, deny);
      expect(exec.writes).toEqual([]);
      expect(document.querySelector("textarea")).toBeNull();
      expect(alerts()).toEqual([]);
    });

    it("late fallback: does not write after its own key was rotated", async () => {
      routes["POST /api/keys/k1/rotate"] = () => reply({ key: "sk-fake-rotated" });
      await render();
      const w = await revealUntilNativePending("k1", "ci-deploy", "sk-fake-replaced");
      await click(byLabel("Rotate API key ci-deploy"));
      await click(byText("Confirm"));
      expect(container.querySelector('dialog[aria-label="API Key Rotated"]')).not.toBeNull();
      await decide(w, deny);
      expect(exec.writes).toEqual([]);
      expect(document.querySelector("textarea")).toBeNull();
      expect(alerts()).toEqual([]);
    });

    it("late fallback: does not write when another reveal starts first", async () => {
      await render();
      const w = await revealUntilNativePending("k1", "ci-deploy", "sk-fake-older");
      const newer = hold("k2");
      await reveal("ci-staging");
      await decide(w, deny);
      expect(exec.writes).toEqual([]);
      await answer(newer, reply({ key: "sk-fake-newer" }));
      expect(writeText.mock.calls).toEqual([["sk-fake-older"], ["sk-fake-newer"]]);
      expect(exec.writes).toEqual([]);
      expect(alerts()).toEqual([]);
    });

    it("late fallback: keeps the current copy when another key is rotated or its own rotation is refused", async () => {
      routes["POST /api/keys/k2/rotate"] = () => reply({ key: "sk-fake-rotated" });
      await render();
      const first = await revealUntilNativePending("k1", "ci-deploy", "sk-fake-current");
      await click(byLabel("Rotate API key ci-staging"));
      await click(byText("Confirm"));
      await decide(first, deny);
      expect(exec.writes).toEqual(["sk-fake-current"]);

      routes["POST /api/keys/k1/rotate"] = () => reply({ error: "Rotation failed" }, 500);
      const second = await revealUntilNativePending("k1", "ci-deploy", "sk-fake-still-valid");
      await click(byLabel("Rotate API key ci-deploy"));
      await click(byText("Confirm"));
      await decide(second, deny);
      expect(exec.writes).toEqual(["sk-fake-current", "sk-fake-still-valid"]);
      expect(document.querySelector("textarea")).toBeNull();
    });

    it("late fallback: leaves a native write that already landed alone after its key was revoked", async () => {
      routes["DELETE /api/keys/k1"] = () => reply({});
      await render();
      const w = await revealUntilNativePending("k1", "ci-deploy", "sk-fake-landed");
      await click(byLabel("Delete ci-deploy"));
      await click(byText("Confirm"));
      await decide(w, (native) => native.resolve());
      expect(writeText.mock.calls).toEqual([["sk-fake-landed"]]);
      expect(exec.writes).toEqual([]);
      expect(alerts()).toEqual([]);
    });
  });
});
