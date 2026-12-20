// @vitest-environment happy-dom
/**
 * API Keys page revoke workflow, end to end on the real page and the real
 * `ApiKeyLimitsCard` against a stateful synthetic backend.
 *
 * The page and the limits card read `/api/keys` independently: the page keeps
 * its own list, the card keeps its own and refreshes it on its own poll. A
 * confirmed revoke therefore has to reach the card too, or the revoked key's
 * name stays on screen until the card's next poll. These tests pin that, and
 * pin that a revoke the server refused keeps the key visible everywhere.
 *
 * Only the browser boundary is faked (`navigator.clipboard.writeText`); the
 * real `useCopyToClipboard` hook, the card, the dialogs and the shared `api`
 * client run, so the fault cannot be mocked away.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import KeysPageClient from "@/app/(dashboard)/dashboard/keys/KeysPageClient.jsx";

const SECRET = "sk-issued-secret-value";
const NAME = "qa-1796521937728";
const seedKey = (id, name) => ({
  id, name, maskedKey: "sk-••••", isActive: true, createdAt: "2026-01-01T00:00:00Z",
  groupIds: [], usage: {}, allowedCombos: [], providerConnectionIds: [], tokenLimit: 1000000,
});

let store;
let calls;
let deleteAnswer;
let revealAnswer;
let writeText;
let container;
let root;

const json = (body, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  statusText: status === 200 ? "OK" : "Error",
  json: vi.fn(async () => body),
});

beforeEach(() => {
  document.documentElement.dataset.ui = "v5";
  store = [seedKey("seed-1", "QA Primary Key")];
  calls = [];
  deleteAnswer = () => json({ message: "API key revoked" });
  revealAnswer = () => { throw new Error("unexpected reveal"); };
  writeText = vi.fn(async () => {});
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.stubGlobal("fetch", vi.fn(async (url, init) => {
    const method = init?.method || "GET";
    calls.push(`${method} ${url}`);
    if (method === "GET" && url === "/api/keys") return json({ keys: store, groups: [], providerConnections: [] });
    if (method === "GET" && url === "/api/combos") return json({ combos: [] });
    if (method === "GET" && url === "/api/keys/usage") return json({ usage: {} });
    if (method === "GET" && url === "/api/keys/policy-catalog") return json({ models: [] });
    if (method === "POST" && url === "/api/keys") {
      const body = JSON.parse(init.body);
      const created = seedKey(`created-${store.length}`, body.name);
      store.push(created);
      return json({ id: created.id, key: SECRET, expiresAt: null }, 201);
    }
    if (method === "GET" && url.startsWith("/api/keys/") && url.endsWith("/reveal")) {
      return revealAnswer(url.slice("/api/keys/".length, -"/reveal".length));
    }
    if (method === "DELETE" && url.startsWith("/api/keys/")) {
      const answer = await deleteAnswer(url.slice("/api/keys/".length));
      // The backend is the only thing that decides the key is gone.
      if (answer.ok) store = store.filter((key) => key.id !== url.slice("/api/keys/".length));
      return answer;
    }
    throw new Error(`unexpected ${method} ${url}`);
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
  delete navigator.clipboard;
});

const flush = () => act(async () => {
  for (let tick = 0; tick < 60; tick += 1) await Promise.resolve();
});
const render = async () => {
  await act(async () => root.render(React.createElement(KeysPageClient)));
  await flush();
};
/** A browser reload: a fresh mount against the same backend. */
const reload = async () => {
  act(() => root.unmount());
  container.remove();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await render();
};

const buttons = () => Array.from(document.querySelectorAll("button"));
const byText = (text) => buttons().find((node) => node.textContent.trim() === text);
const byLabel = (label) => buttons().find((node) => node.getAttribute("aria-label") === label);
const dialogTitled = (title) => Array.from(document.querySelectorAll("dialog"))
  .find((dialog) => dialog.querySelector("h2")?.textContent === title);
const click = async (node) => {
  expect(node, "clickable node must exist").toBeDefined();
  await act(async () => node.click());
  await flush();
};
const fill = async (input, value) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(input, value);
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
  });
  await flush();
};

/** Elements whose own text nodes contain `needle` — what a text locator matches. */
function ownTextMatches(needle) {
  const out = [];
  for (const el of Array.from(document.body.querySelectorAll("*"))) {
    let own = "";
    for (const node of Array.from(el.childNodes)) if (node.nodeType === 3) own += node.nodeValue;
    if (own.replace(/\s+/g, " ").trim().toLowerCase().includes(needle.toLowerCase())) out.push(el);
  }
  return out;
}

/**
 * The limits card root: walk up from its header title to the card surface, so
 * the key rows rendered in the card body come with it.
 */
const limitsCard = () => {
  const title = Array.from(document.body.querySelectorAll("span"))
    .find((node) => node.textContent === "API key limits");
  for (let node = title; node; node = node.parentElement) {
    if (typeof node.className === "string" && node.className.includes("rounded-dd-lg")) return node;
  }
  return null;
};
/** Every own-text label rendered inside the limits card. */
function cardLabels() {
  const card = limitsCard();
  if (!card) return [];
  const labels = [];
  for (const el of Array.from(card.querySelectorAll("*"))) {
    let own = "";
    for (const node of Array.from(el.childNodes)) if (node.nodeType === 3) own += node.nodeValue;
    const text = own.replace(/\s+/g, " ").trim();
    if (text) labels.push(text);
  }
  return labels;
}

const createKey = async (name) => {
  await click(byText("Create Key"));
  const dialog = dialogTitled("Create API Key");
  expect(dialog, "create dialog must open").toBeDefined();
  await fill(dialog.querySelector('input[placeholder="Production Key"]'), name);
  await click(Array.from(dialog.querySelectorAll("button")).find((node) => node.textContent.trim() === "Create"));
  const created = dialogTitled("API Key Created");
  expect(created, "one-time secret dialog must open").toBeDefined();
  return created;
};
const openDeleteConfirm = async (name) => {
  await click(byLabel(`Delete ${name}`));
  const dialog = dialogTitled("Delete API Key");
  expect(dialog, "delete confirmation must open").toBeDefined();
  return dialog;
};
const confirmIn = (dialog) => Array.from(dialog.querySelectorAll("button"))
  .find((node) => node.textContent.trim() === "Confirm");
const keysReads = () => calls.filter((call) => call === "GET /api/keys").length;

describe("API key revoke workflow", () => {
  it("drops the revoked key from the page and the limits card and re-reads the backend", async () => {
    await render();
    await createKey(NAME);
    await click(Array.from(dialogTitled("API Key Created").querySelectorAll("button"))
      .find((node) => node.textContent.trim() === "Done"));
    await reload();

    const createdId = store.find((key) => key.name === NAME).id;
    const readsBefore = keysReads();

    await click(confirmIn(await openDeleteConfirm(NAME)));

    // The backend is the source of truth: the key really is gone.
    expect(store.map((key) => key.name)).toEqual(["QA Primary Key"]);
    // No element anywhere still carries the revoked name.
    expect(ownTextMatches(NAME)).toEqual([]);
    // The card was told to re-read rather than having its list blanked.
    expect(keysReads()).toBeGreaterThan(readsBefore);
    expect(cardLabels()).toContain("QA Primary Key");
    expect(cardLabels()).not.toContain(NAME);
    // The page still shows the surviving key and reports the revoke.
    expect(byLabel("Edit QA Primary Key")).toBeDefined();
    expect(byLabel(`Edit ${NAME}`)).toBeUndefined();
    expect(dialogTitled("Delete API Key")).toBeUndefined();
  });

  it("revokes exactly the requested id and leaves the other key listed", async () => {
    store = [seedKey("seed-1", "QA Primary Key"), seedKey("other-2", "QA Secondary Key")];
    await render();

    await click(confirmIn(await openDeleteConfirm("QA Secondary Key")));

    expect(calls.filter((call) => call.startsWith("DELETE "))).toEqual(["DELETE /api/keys/other-2"]);
    expect(store.map((key) => key.id)).toEqual(["seed-1"]);
    expect(ownTextMatches("QA Secondary Key")).toEqual([]);
    expect(byLabel("Edit QA Primary Key")).toBeDefined();
    expect(cardLabels()).toContain("QA Primary Key");
  });

  it("keeps the key listed everywhere when the server refuses the revoke", async () => {
    await render();
    await createKey(NAME);
    await click(Array.from(dialogTitled("API Key Created").querySelectorAll("button"))
      .find((node) => node.textContent.trim() === "Done"));
    await reload();

    deleteAnswer = () => json({ error: "Key is in use" }, 409);
    const readsBefore = keysReads();
    await click(confirmIn(await openDeleteConfirm(NAME)));

    // Nothing was deleted, so nothing may disappear — and no re-read was asked for.
    expect(store.map((key) => key.name)).toContain(NAME);
    expect(ownTextMatches(NAME).length).toBeGreaterThan(0);
    expect(byLabel(`Edit ${NAME}`)).toBeDefined();
    expect(cardLabels()).toContain(NAME);
    expect(keysReads()).toBe(readsBefore);
    // The failure stays on screen and retryable.
    const dialog = dialogTitled("Delete API Key");
    expect(dialog, "confirmation must stay open for a retry").toBeDefined();
    expect(dialog.querySelector('p[role="alert"]').textContent).toBe("Key is in use");
  });

  it("keeps the key listed when the revoke never reaches the server", async () => {
    await render();
    await createKey(NAME);
    await click(Array.from(dialogTitled("API Key Created").querySelectorAll("button"))
      .find((node) => node.textContent.trim() === "Done"));
    await reload();

    deleteAnswer = () => Promise.reject(new TypeError("offline"));
    await click(confirmIn(await openDeleteConfirm(NAME)));

    expect(store.map((key) => key.name)).toContain(NAME);
    expect(byLabel(`Edit ${NAME}`)).toBeDefined();
    expect(cardLabels()).toContain(NAME);
    expect(dialogTitled("Delete API Key")).toBeDefined();
  });

  it("sends one DELETE when confirm is clicked twice", async () => {
    let release;
    deleteAnswer = () => new Promise((resolve) => { release = resolve; });
    await render();

    const dialog = await openDeleteConfirm("QA Primary Key");
    const confirm = confirmIn(dialog);
    await click(confirm);
    await act(async () => confirm.click());
    expect(calls.filter((call) => call.startsWith("DELETE "))).toHaveLength(1);

    await act(async () => release(json({ message: "API key revoked" })));
    await flush();
    expect(byLabel("Edit QA Primary Key")).toBeUndefined();
  });

  it("still copies a pending reveal of key A once after key B is revoked", async () => {
    const SECRET_A = "sk-secret-of-key-a";
    store = [seedKey("a-1", "QA Alpha Key"), seedKey("b-2", "QA Beta Key")];
    let release;
    revealAnswer = () => new Promise((resolve) => { release = resolve; });
    await render();
    expect(cardLabels()).toEqual(expect.arrayContaining(["QA Alpha Key", "QA Beta Key"]));

    // Reveal and copy A: the read stays pending, so nothing is copied yet.
    await click(byLabel("Reveal and copy QA Alpha Key"));
    expect(calls).toContain("GET /api/keys/a-1/reveal");
    expect(writeText).not.toHaveBeenCalled();

    // Revoke B through the dialog while A's read is still in flight.
    await click(confirmIn(await openDeleteConfirm("QA Beta Key")));
    expect(calls.filter((call) => call.startsWith("DELETE "))).toEqual(["DELETE /api/keys/b-2"]);
    expect(store.map((key) => key.id)).toEqual(["a-1"]);
    expect(ownTextMatches("QA Beta Key")).toEqual([]);
    expect(cardLabels()).toContain("QA Alpha Key");
    expect(cardLabels()).not.toContain("QA Beta Key");
    expect(byLabel("Edit QA Alpha Key")).toBeDefined();
    expect(byLabel("Edit QA Beta Key")).toBeUndefined();
    expect(writeText).not.toHaveBeenCalled();

    // A's late answer is still current: it copies A, exactly once.
    await act(async () => release(json({ key: SECRET_A })));
    await flush();
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText).toHaveBeenCalledWith(SECRET_A);
    expect(calls.filter((call) => call.endsWith("/reveal"))).toEqual(["GET /api/keys/a-1/reveal"]);
  });

  it("renders the issued secret only inside its own dialog", async () => {
    await render();
    const created = await createKey(NAME);

    expect(created.querySelector("input").value).toBe(SECRET);
    const outside = document.body.cloneNode(true);
    Array.from(outside.querySelectorAll("dialog")).forEach((dialog) => {
      if (dialog.querySelector("h2")?.textContent === "API Key Created") dialog.remove();
    });
    expect(outside.textContent).not.toContain(SECRET);
    expect(outside.innerHTML).not.toContain(SECRET);
  });
});
