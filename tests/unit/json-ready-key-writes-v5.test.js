// @vitest-environment happy-dom
/**
 * API Keys page writes on the shared JSON client: limits save, group delete,
 * key revoke and key rotate. The real page and the real `api` client run
 * against a synthetic fetch; only presentational components are mocked.
 * Each write keeps its original request shape, body-read timing and labels.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const { copy, limitsModal } = vi.hoisted(() => ({ copy: vi.fn(), limitsModal: { props: null } }));
const h = (...args) => React.createElement(...args);

vi.mock("@/shared/hooks/useCopyToClipboard", () => ({ useCopyToClipboard: () => ({ copied: null, copy, cancelCopy: () => {} }) }));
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
vi.mock("@/app/(dashboard)/dashboard/endpoint/components/ApiKeyPolicyFields", () => ({ default: () => null }));
vi.mock("@/app/(dashboard)/dashboard/endpoint/components/ApiKeyLimits", () => ({
  KeyUsageSummary: () => null,
  KeyLimitsModal: (props) => { limitsModal.props = props; return null; },
}));

import KeysPageClient from "@/app/(dashboard)/dashboard/keys/KeysPageClient.jsx";

const SECRET = "sk-rotated-secret-value";
const key = {
  id: "k1", name: "ci-deploy", maskedKey: "sk-••••", isActive: true, createdAt: "2026-01-01T00:00:00Z",
  groupIds: ["g-ci"], usage: {}, allowedCombos: [], providerConnectionIds: [], tokenLimit: 1,
};
const groups = [{ id: "g-ci", name: "CI" }];

/** Fake Responses; `json` is a spy so read and unread bodies are observable. */
const reply = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, json: vi.fn(async () => body) });
const unreadable = (status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: vi.fn(async () => { throw new SyntaxError("Unexpected token <"); }),
});
const neverRead = (status = 200) => ({ ok: true, status, json: vi.fn(() => new Promise(() => {})) });
const offline = () => Promise.reject(new TypeError("offline"));
const NULL_ACCESS = /null/;

let container;
let root;
let routes;

beforeEach(() => {
  limitsModal.props = null;
  routes = {
    "GET /api/keys": () => reply({ keys: [key], groups, providerConnections: [] }),
    "GET /api/combos": () => reply({ combos: [] }),
    "GET /api/keys/usage": () => reply({ usage: {} }),
    "GET /api/keys/policy-catalog": () => reply({ models: [] }),
  };
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.stubGlobal("fetch", vi.fn((url, init) => {
    const route = routes[`${init?.method || "GET"} ${url}`];
    return route ? Promise.resolve().then(() => route(init)) : Promise.reject(new Error(`unexpected ${url}`));
  }));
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
  expect(node).toBeDefined();
  await act(async () => node.click());
  await flush();
};
const confirmButton = () => byText("Confirm") || byText("Retry");
const statuses = (type) => Array.from(container.querySelectorAll(`[data-status="${type}"]`), (node) => node.textContent);
/** Read the feedback next to the list without opening another dialog. */
const keyStatus = async () => {
  expect(container.querySelector('dialog[aria-label="Create API Key"]')).toBeNull();
  const node = container.querySelector('[data-status]');
  return node ? { type: node.dataset.status, message: node.textContent } : null;
};
const confirmError = () => container.querySelector('dialog p[role="alert"]')?.textContent;
const calls = (url, method = "GET") =>
  fetch.mock.calls.filter(([target, init]) => target === url && (init?.method || "GET") === method);

describe("limits save", () => {
  const save = async (answer) => {
    routes["PUT /api/keys/k1"] = answer;
    await render();
    await click(byLabel("Limits for ci-deploy"));
    const pending = limitsModal.props.onSave("k1", { tokenLimit: 5 });
    let outcome;
    await act(async () => { outcome = await pending.then((value) => ({ value }), (error) => ({ error })); });
    await flush();
    return outcome;
  };

  it("sends the same JSON PUT, merges the returned key and re-reads usage", async () => {
    const usageBefore = () => calls("/api/keys/usage").length;
    const outcome = await save(() => reply({ key: { id: "k1", tokenLimit: 5 } }));
    expect(outcome).toEqual({ value: undefined });
    expect(calls("/api/keys/k1", "PUT")).toEqual([["/api/keys/k1", {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tokenLimit: 5 }),
    }]]);
    expect(usageBefore()).toBe(2);
  });

  it("treats an unreadable 204 as {} and keeps the key", async () => {
    let response;
    const outcome = await save(() => (response = unreadable(204)));
    expect(outcome).toEqual({ value: undefined });
    expect(response.json).toHaveBeenCalledTimes(1);
    expect(byLabel("Edit ci-deploy")).toBeDefined();
  });

  it.each([
    ["an error body", () => reply({ error: "Limit too high" }, 400), "Limit too high"],
    ["an unreadable rejection", () => unreadable(500), "Failed to save limits"],
    ["an error-less rejection", () => reply({}, 409), "Failed to save limits"],
  ])("rejects %s with the original label", async (_name, answer, message) => {
    const outcome = await save(answer);
    expect(outcome.error).toBeInstanceOf(Error);
    expect(outcome.error.message).toBe(message);
    expect(outcome.error.status).toBeUndefined();
    expect(calls("/api/keys/usage")).toHaveLength(1);
  });

  it("keeps the null-property TypeError on a JSON null rejection", async () => {
    const outcome = await save(() => reply(null, 500));
    expect(outcome.error).toBeInstanceOf(TypeError);
    expect(outcome.error.message).toMatch(NULL_ACCESS);
  });

  it("passes a network failure through unchanged", async () => {
    const outcome = await save(offline);
    expect(outcome.error).toBeInstanceOf(TypeError);
    expect(outcome.error.message).toBe("offline");
  });
});

describe("group delete", () => {
  const remove = async (answer) => {
    routes["DELETE /api/key-groups/g-ci"] = answer;
    await render();
    await click(byLabel("Delete CI"));
    await click(byText("Delete"));
  };

  it("sends a bare DELETE, never reads a success body and drops the group everywhere", async () => {
    const response = neverRead();
    await remove(() => response);
    expect(calls("/api/key-groups/g-ci", "DELETE")).toEqual([["/api/key-groups/g-ci", { method: "DELETE" }]]);
    expect(response.json).not.toHaveBeenCalled();
    expect(byLabel("Delete CI")).toBeUndefined();
    expect(statuses("error")).toEqual([]);
  });

  it.each([
    ["an error body", () => reply({ error: "Group is locked" }, 409), "Group is locked", false],
    ["an unreadable rejection", () => unreadable(500), "Failed to delete group", false],
    ["a network failure", offline, "offline", false],
    ["a JSON null rejection", () => reply(null, 500), NULL_ACCESS],
  ])("keeps the group on %s", async (_name, answer, message) => {
    await remove(answer);
    const [shown] = statuses("error");
    if (message instanceof RegExp) expect(shown).toMatch(message);
    else expect(shown).toBe(message);
    expect(byLabel("Delete CI")).toBeDefined();
  });
});

describe("key revoke", () => {
  const revoke = async () => {
    await render();
    await click(byLabel("Delete ci-deploy"));
    await click(confirmButton());
  };

  it("sends a bare DELETE and confirms from the status alone", async () => {
    const response = neverRead();
    routes["DELETE /api/keys/k1"] = () => response;
    // A second key keeps the list (and its Create Key button) on screen.
    routes["GET /api/keys"] = () => reply({ keys: [key, { ...key, id: "k2", name: "spare" }], groups, providerConnections: [] });
    await revoke();
    expect(calls("/api/keys/k1", "DELETE")).toEqual([["/api/keys/k1", { method: "DELETE" }]]);
    expect(response.json).not.toHaveBeenCalled();
    expect(byLabel("Edit ci-deploy")).toBeUndefined();
    expect(byLabel("Edit spare")).toBeDefined();
    expect(container.querySelector('dialog[aria-label="Delete API Key"]')).toBeNull();
    expect(await keyStatus()).toEqual({ type: "success", message: "API key revoked" });
  });

  it.each([
    ["an error body", () => reply({ error: "Key is in use" }, 409), "Key is in use"],
    ["an unreadable rejection", () => unreadable(502), "Key could not be revoked. Access remains active. Retry."],
    ["a network failure", offline, "offline"],
    ["a JSON null rejection", () => reply(null, 500), NULL_ACCESS],
  ])("keeps the key and the dialog on %s", async (_name, answer, message) => {
    routes["DELETE /api/keys/k1"] = answer;
    await revoke();
    const check = (text) => (message instanceof RegExp ? expect(text).toMatch(message) : expect(text).toBe(message));
    check(confirmError());
    const status = await keyStatus();
    expect(status.type).toBe("error");
    check(status.message);
    expect(byLabel("Edit ci-deploy")).toBeDefined();
  });

  it("ignores a second confirm while the revoke is in flight", async () => {
    let release;
    routes["DELETE /api/keys/k1"] = () => new Promise((resolve) => { release = resolve; });
    await render();
    await click(byLabel("Delete ci-deploy"));
    const confirm = confirmButton();
    await click(confirm);
    await act(async () => confirm.click());
    expect(calls("/api/keys/k1", "DELETE")).toHaveLength(1);
    await act(async () => release(neverRead()));
    await flush();
    expect(byLabel("Edit ci-deploy")).toBeUndefined();
  });
});

describe("key rotate", () => {
  const rotate = async (answer) => {
    routes["POST /api/keys/k1/rotate"] = answer;
    await render();
    await click(byLabel("Rotate API key ci-deploy"));
    await click(confirmButton());
  };
  const secretDialog = () => container.querySelector('dialog[aria-label="API Key Rotated"]');

  it("sends a bare POST, shows the secret only in its dialog and then re-reads keys", async () => {
    const order = [];
    await rotate(() => { order.push("rotate"); return reply({ key: SECRET, expiresAt: null }); });
    expect(calls("/api/keys/k1/rotate", "POST")).toEqual([["/api/keys/k1/rotate", { method: "POST" }]]);
    expect(secretDialog().querySelector("input").value).toBe(SECRET);
    const outside = container.cloneNode(true);
    outside.querySelector('dialog[aria-label="API Key Rotated"]').remove();
    expect(outside.innerHTML).not.toContain(SECRET);
    expect(await keyStatus()).toEqual({ type: "success", message: "API key rotated" });
    expect(calls("/api/keys")).toHaveLength(2);
    expect(fetch.mock.calls.findIndex(([url]) => url === "/api/keys/k1/rotate"))
      .toBeLessThan(fetch.mock.calls.findLastIndex(([url]) => url === "/api/keys"));
  });

  it("reads an unreadable 204 as {} and still reports the rotation", async () => {
    let response;
    await rotate(() => (response = unreadable(204)));
    expect(response.json).toHaveBeenCalledTimes(1);
    expect(secretDialog()).toBeNull();
    expect(await keyStatus()).toEqual({ type: "warning", message: "API key rotated. Use Reveal and copy in the key list to get its new secret." });
    expect(calls("/api/keys")).toHaveLength(2);
  });

  it.each([
    ["an error body", () => reply({ error: "Rotation locked" }, 423), "Rotation locked"],
    ["an unreadable rejection", () => unreadable(500), "Key could not be rotated. The current secret still works. Retry."],
    ["a network failure", offline, "offline"],
    ["a JSON null rejection", () => reply(null, 500), NULL_ACCESS],
  ])("shows no secret and does not re-read keys on %s", async (_name, answer, message) => {
    await rotate(answer);
    const check = (text) => (message instanceof RegExp ? expect(text).toMatch(message) : expect(text).toBe(message));
    check(confirmError());
    const status = await keyStatus();
    expect(status.type).toBe("error");
    check(status.message);
    expect(secretDialog()).toBeNull();
    expect(calls("/api/keys")).toHaveLength(1);
  });

  it("refreshes after a JSON null success without inviting another rotation", async () => {
    await rotate(() => reply(null));
    expect((await keyStatus()).message).toContain("Reveal and copy");
    expect(secretDialog()).toBeNull();
    expect(calls("/api/keys")).toHaveLength(2);
    expect(calls("/api/keys/k1/rotate", "POST")).toHaveLength(1);
  });
});
