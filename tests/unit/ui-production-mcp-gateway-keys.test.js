// @vitest-environment happy-dom
/**
 * MCP Gateway keys page, split out of the combined gateway page.
 *
 * The interesting property is the seam: the page renders only keys, but still
 * needs the instance list for the grants modal. Those two facts pull in
 * opposite directions, and a split that got either wrong would either show an
 * instances section on the keys page or offer an empty grants picker.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { within } from "@testing-library/dom";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const { notify } = vi.hoisted(() => ({ notify: vi.fn() }));
vi.mock("@/store/notificationStore", () => ({
  useNotificationStore: (selector) => selector({ addNotification: notify })
}));
// The double stays the default; reveal-ordering tests below switch to the real hook.
const { realClipboard } = vi.hoisted(() => ({ realClipboard: { on: false } }));
vi.mock("@/shared/hooks/useCopyToClipboard", async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, useCopyToClipboard: (...args) => (realClipboard.on ? actual.useCopyToClipboard(...args) : (() => { const copy = vi.fn(); return { copied: null, copy, beginCopy: () => ({ isCurrent: () => true, copy }), cancelCopy: () => {} }; })()) };
});

import McpGatewayKeysPage from "@/app/(dashboard)/dashboard/mcp-gateway/keys/page.js";

function mockJsonResponse(body, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}
function makeFetchMock(handlers) {
  return vi.fn(async (url, init = {}) => {
    const method = (init.method || "GET").toUpperCase();
    for (const handler of handlers) {
      const result = handler(method, url, init);
      if (result) return result;
    }
    return mockJsonResponse({ error: "no handler" }, 404);
  });
}
async function flush(ms = 5) {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
}

/** Capture the current fetch so a suite can put the real one back, own-property or inherited. */
function captureFetch() {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "fetch");
  return () => {
    if (descriptor) Object.defineProperty(globalThis, "fetch", descriptor);
    else delete globalThis.fetch;
  };
}

const noInstances = (method, url) =>
  method === "GET" && url.endsWith("/api/mcp-gateway/instances") && mockJsonResponse({ instances: [] });

describe("MCP Gateway keys page", () => {
  let container;
  let root;
  let restoreFetch;
  beforeEach(() => {
    restoreFetch = captureFetch();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    restoreFetch();
    vi.restoreAllMocks();
  });

  it("renders keys and links back to instances without rendering them", async () => {
    const fetch = makeFetchMock([
      noInstances,
      (method, url) => method === "GET" && url.endsWith("/api/mcp-gateway/keys") && mockJsonResponse({ keys: [] })
    ]);
    globalThis.fetch = fetch;
    await act(async () => {
      root.render(React.createElement(McpGatewayKeysPage, null));
    });
    await flush();
    expect(container.textContent).toContain("Gateway Keys");
    expect(within(container).getAllByRole("button", { name: "New key" })).toHaveLength(1);
    expect(container.textContent).toContain("No gateway keys yet");
    expect(container.textContent).not.toContain("No instances yet");
    expect(container.querySelector('a[href="/dashboard/mcp-gateway"]')).not.toBeNull();
    // Instances back the grants picker only, so nothing is fetched until the
    // operator opens it: an instances outage must not raise an error toast on
    // a page whose own list loaded fine.
    expect(fetch.mock.calls.some(([url]) => String(url).endsWith("/api/mcp-gateway/instances"))).toBe(false);
  });

  it("does not notify an instances failure that no visible list depends on", async () => {
    globalThis.fetch = makeFetchMock([
      (method, url) => method === "GET" && url.endsWith("/api/mcp-gateway/instances") && mockJsonResponse({ error: "upstream down" }, 500),
      (method, url) => method === "GET" && url.endsWith("/api/mcp-gateway/keys") && mockJsonResponse({ keys: [
        { id: "k1", name: "Cursor laptop", machineId: null, createdAt: "2026-08-21T10:00:00Z" }
      ] })
    ]);
    notify.mockClear();
    await act(async () => {
      root.render(React.createElement(McpGatewayKeysPage, null));
    });
    await flush();
    expect(container.textContent).toContain("Cursor laptop");
    expect(notify).not.toHaveBeenCalled();
  });

  it("renders key rows with machine id and creation date metadata", async () => {
    globalThis.fetch = makeFetchMock([
      noInstances,
      (method, url) => method === "GET" && url.endsWith("/api/mcp-gateway/keys") && mockJsonResponse({ keys: [
        { id: "k1", name: "Cursor laptop", machineId: "ab12cd34-1234-5678-9abc-def012345678", createdAt: "2026-08-21T10:00:00Z" },
        { id: "k2", name: null, machineId: null, createdAt: "2026-09-01T15:30:00Z" }
      ] })
    ]);
    await act(async () => {
      root.render(React.createElement(McpGatewayKeysPage, null));
    });
    await flush();
    expect(container.textContent).toContain("Cursor laptop");
    expect(container.textContent).toContain("ab12cd34");
    expect(container.textContent).toContain("Unnamed key");
  });

  it("fresh-mounts New key and submits an optional blank name through its footer form", async () => {
    const fetch = makeFetchMock([
      noInstances,
      (method, url) => method === "GET" && url.endsWith("/api/mcp-gateway/keys") && mockJsonResponse({ keys: [] }),
      (method, url) => method === "POST" && url.endsWith("/api/mcp-gateway/keys") && mockJsonResponse({ key: { id: "k-new", key: "sk-test" } })
    ]);
    globalThis.fetch = fetch;
    await act(async () => {
      root.render(React.createElement(McpGatewayKeysPage, null));
    });
    await flush();
    const open = within(container.querySelector("header")).getByRole("button", { name: "New key" });
    await act(async () => { open.click(); });
    const input = document.body.querySelector("input");
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, "Discarded");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => { document.body.querySelector('button[aria-label="Close"]').click(); });
    await act(async () => { open.click(); });
    const reopenedInput = document.body.querySelector("input");
    expect(reopenedInput.value).toBe("");
    const form = reopenedInput.closest("form");
    const submit = within(document.body).getByRole("button", { name: "Create key" });
    expect(submit.getAttribute("form")).toBe(form.id);
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    await flush();
    const call = fetch.mock.calls.find(([url, init]) => init?.method === "POST" && url.endsWith("/api/mcp-gateway/keys"));
    expect(JSON.parse(call[1].body)).toEqual({ name: null });
  });

  it("offers the fetched instances as grant checkboxes", async () => {
    // The whole reason this page still fetches instances. If the split had
    // dropped that fetch, the modal would render its empty state and the
    // operator could never grant anything.
    globalThis.fetch = makeFetchMock([
      (method, url) => method === "GET" && url.endsWith("/api/mcp-gateway/instances") && mockJsonResponse({ instances: [
        { id: "i1", slug: "jira-acme", kind: "http", transport: "http", url: "https://jira.example/mcp", enabled: true }
      ] }),
      (method, url) => method === "GET" && url.endsWith("/api/mcp-gateway/keys") && mockJsonResponse({ keys: [
        { id: "k1", name: "Cursor laptop", machineId: null, createdAt: "2026-08-21T10:00:00Z" }
      ] }),
      (method, url) => method === "GET" && url.endsWith("/api/mcp-gateway/keys/k1") && mockJsonResponse({ grants: [] })
    ]);
    await act(async () => {
      root.render(React.createElement(McpGatewayKeysPage, null));
    });
    await flush();
    await act(async () => {
      within(container).getByRole("button", { name: "Manage grants" }).click();
    });
    await flush();
    expect(document.body.textContent).toContain("jira-acme");
    expect(document.body.textContent).not.toContain("No instances exist yet");
  });

  it("saves the grants the operator ticked", async () => {
    const fetch = makeFetchMock([
      (method, url) => method === "GET" && url.endsWith("/api/mcp-gateway/instances") && mockJsonResponse({ instances: [
        { id: "i1", slug: "jira-acme", kind: "http", transport: "http", url: "https://jira.example/mcp", enabled: true }
      ] }),
      (method, url) => method === "GET" && url.endsWith("/api/mcp-gateway/keys") && mockJsonResponse({ keys: [
        { id: "k1", name: "Cursor laptop", machineId: null, createdAt: "2026-08-21T10:00:00Z" }
      ] }),
      (method, url) => method === "GET" && url.endsWith("/api/mcp-gateway/keys/k1") && mockJsonResponse({ grants: [] }),
      (method, url) => method === "PUT" && url.endsWith("/api/mcp-gateway/keys/k1") && mockJsonResponse({ ok: true })
    ]);
    globalThis.fetch = fetch;
    await act(async () => {
      root.render(React.createElement(McpGatewayKeysPage, null));
    });
    await flush();
    await act(async () => {
      within(container).getByRole("button", { name: "Manage grants" }).click();
    });
    await flush();
    const checkbox = document.body.querySelector('input[type="checkbox"]');
    await act(async () => { checkbox.click(); });
    await act(async () => {
      within(document.body).getByRole("button", { name: "Save grants" }).click();
    });
    await flush();
    const call = fetch.mock.calls.find(([url, init]) => init?.method === "PUT" && url.endsWith("/api/mcp-gateway/keys/k1"));
    expect(JSON.parse(call[1].body)).toEqual({ grants: ["i1"] });
  });

  it("waits for a slow instances load instead of claiming none exist", async () => {
    // Instances are fetched when the modal opens, so they can arrive AFTER the
    // grants request they race. If the modal treats its own grants fetch as
    // the only load, it renders "No instances exist yet" over a list that is
    // merely in flight — telling the operator to go create something that
    // already exists.
    let releaseInstances;
    const instancesArrived = new Promise((resolve) => { releaseInstances = resolve; });
    globalThis.fetch = makeFetchMock([
      (method, url) => method === "GET" && url.endsWith("/api/mcp-gateway/instances") &&
        instancesArrived.then(() => mockJsonResponse({ instances: [
          { id: "i1", slug: "jira-acme", kind: "http", transport: "http", url: "https://jira.example/mcp", enabled: true }
        ] })),
      (method, url) => method === "GET" && url.endsWith("/api/mcp-gateway/keys") && mockJsonResponse({ keys: [
        { id: "k1", name: "Cursor laptop", machineId: null, createdAt: "2026-08-21T10:00:00Z" }
      ] }),
      (method, url) => method === "GET" && url.endsWith("/api/mcp-gateway/keys/k1") && mockJsonResponse({ grants: [] })
    ]);
    await act(async () => {
      root.render(React.createElement(McpGatewayKeysPage, null));
    });
    await flush();
    await act(async () => {
      within(container).getByRole("button", { name: "Manage grants" }).click();
    });
    await flush();

    // Grants resolved; instances have not. The modal must not conclude there
    // are none, and must not let a save commit an empty grant list.
    expect(document.body.textContent).not.toContain("No instances exist yet");
    expect(within(document.body).getByRole("button", { name: "Save grants" }).disabled).toBe(true);

    releaseInstances();
    await flush();
    expect(document.body.textContent).toContain("jira-acme");
    expect(within(document.body).getByRole("button", { name: "Save grants" }).disabled).toBe(false);
  });

  it("distinguishes a failed instances load from an empty one", async () => {
    // "No instances exist yet" and "we could not find out" are different
    // facts. Conflating them invites the operator to save a grant list built
    // against nothing, silently dropping every grant the key had.
    globalThis.fetch = makeFetchMock([
      (method, url) => method === "GET" && url.endsWith("/api/mcp-gateway/instances") && mockJsonResponse({ error: "upstream down" }, 500),
      (method, url) => method === "GET" && url.endsWith("/api/mcp-gateway/keys") && mockJsonResponse({ keys: [
        { id: "k1", name: "Cursor laptop", machineId: null, createdAt: "2026-08-21T10:00:00Z" }
      ] }),
      (method, url) => method === "GET" && url.endsWith("/api/mcp-gateway/keys/k1") && mockJsonResponse({ grants: ["i1"] })
    ]);
    await act(async () => {
      root.render(React.createElement(McpGatewayKeysPage, null));
    });
    await flush();
    await act(async () => {
      within(container).getByRole("button", { name: "Manage grants" }).click();
    });
    await flush();

    expect(document.body.textContent).not.toContain("No instances exist yet");
    expect(document.body.textContent).toMatch(/could not be loaded/i);
    // Saving here would replace the key's existing grants with an empty list.
    expect(within(document.body).getByRole("button", { name: "Save grants" }).disabled).toBe(true);
  });

  it("recovers the grants picker when a retried instances load succeeds", async () => {
    let attempt = 0;
    globalThis.fetch = makeFetchMock([
      (method, url) => method === "GET" && url.endsWith("/api/mcp-gateway/instances") && (
        (attempt += 1) === 1
          ? mockJsonResponse({ error: "upstream down" }, 500)
          : mockJsonResponse({ instances: [
              { id: "i1", slug: "jira-acme", kind: "http", transport: "http", url: "https://jira.example/mcp", enabled: true }
            ] })
      ),
      (method, url) => method === "GET" && url.endsWith("/api/mcp-gateway/keys") && mockJsonResponse({ keys: [
        { id: "k1", name: "Cursor laptop", machineId: null, createdAt: "2026-08-21T10:00:00Z" }
      ] }),
      (method, url) => method === "GET" && url.endsWith("/api/mcp-gateway/keys/k1") && mockJsonResponse({ grants: [] })
    ]);
    await act(async () => {
      root.render(React.createElement(McpGatewayKeysPage, null));
    });
    await flush();
    await act(async () => {
      within(container).getByRole("button", { name: "Manage grants" }).click();
    });
    await flush();

    await act(async () => {
      within(document.body).getByRole("button", { name: "Retry" }).click();
    });
    await flush();
    expect(document.body.textContent).toContain("jira-acme");
    expect(within(document.body).getByRole("button", { name: "Save grants" }).disabled).toBe(false);
  });

  it("refuses to save when the key's current grants could not be read", async () => {
    // The most destructive state in this modal. A failed grants GET leaves the
    // checkbox set empty, which is indistinguishable from "this key grants
    // nothing" — so an enabled save would PUT an empty list and revoke every
    // instance the key could actually reach.
    globalThis.fetch = makeFetchMock([
      (method, url) => method === "GET" && url.endsWith("/api/mcp-gateway/instances") && mockJsonResponse({ instances: [
        { id: "i1", slug: "jira-acme", kind: "http", transport: "http", url: "https://jira.example/mcp", enabled: true }
      ] }),
      (method, url) => method === "GET" && url.endsWith("/api/mcp-gateway/keys") && mockJsonResponse({ keys: [
        { id: "k1", name: "Cursor laptop", machineId: null, createdAt: "2026-08-21T10:00:00Z" }
      ] }),
      (method, url) => method === "GET" && url.endsWith("/api/mcp-gateway/keys/k1") && mockJsonResponse({ error: "grants unavailable" }, 500)
    ]);
    await act(async () => {
      root.render(React.createElement(McpGatewayKeysPage, null));
    });
    await flush();
    await act(async () => {
      within(container).getByRole("button", { name: "Manage grants" }).click();
    });
    await flush();

    // Instances loaded fine, so nothing else would have stopped the save.
    expect(document.body.textContent).toMatch(/could not be loaded/i);
    expect(within(document.body).getByRole("button", { name: "Save grants" }).disabled).toBe(true);
  });
});

describe("MCP Gateway keys page reveal ordering with the real clipboard hook", () => {
  let container;
  let root;
  let writeText;
  let restoreFetch;
  const keys = [
    { id: "k1", name: "Cursor laptop", machineId: null, createdAt: "2026-08-21T10:00:00Z" },
    { id: "k2", name: "CI runner", machineId: null, createdAt: "2026-08-22T10:00:00Z" }
  ];
  const deferred = () => {
    const d = {};
    d.promise = new Promise((resolve, reject) => { d.resolve = resolve; d.reject = reject; });
    return d;
  };
  const outcomes = [
    ["a secret", () => mockJsonResponse({ key: "sk-fake-stale" })],
    ["a rejection", () => mockJsonResponse({ error: "reveal denied" }, 403)],
    ["a network failure", () => new TypeError("offline")]
  ];
  const errorToasts = () => notify.mock.calls.filter(([notice]) => notice.type === "error");
  let handlers;
  /** Hold one key's reveal read until the test answers it. */
  const hold = (id) => {
    const d = deferred();
    handlers.unshift((method, url) => method === "GET" && url.endsWith(`/api/mcp-gateway/keys/${id}/reveal`) && d.promise);
    return d;
  };
  const answer = async (d, outcome) => {
    await act(async () => { if (outcome instanceof Error) d.reject(outcome); else d.resolve(outcome); });
    await flush();
  };
  const render = async () => {
    globalThis.fetch = makeFetchMock(handlers);
    await act(async () => { root.render(React.createElement(McpGatewayKeysPage, null)); });
    await flush();
  };
  const copyKey = async (index) => {
    await act(async () => { within(container).getAllByRole("button", { name: /^(Copy key|Copied)$/ })[index].click(); });
    await flush();
  };

  beforeEach(() => {
    realClipboard.on = true;
    restoreFetch = captureFetch();
    writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    notify.mockClear();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    handlers = [
      noInstances,
      (method, url) => method === "GET" && url.endsWith("/api/mcp-gateway/keys") && mockJsonResponse({ keys })
    ];
  });
  afterEach(async () => {
    realClipboard.on = false;
    await act(async () => root.unmount());
    container.remove();
    restoreFetch();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("copies a current reveal and reports a current failure", async () => {
    const first = hold("k1");
    await render();
    await copyKey(0);
    await answer(first, mockJsonResponse({ key: "sk-fake-current" }));
    expect(writeText.mock.calls).toEqual([["sk-fake-current"]]);
    expect(errorToasts()).toEqual([]);

    const second = hold("k2");
    await copyKey(1);
    await answer(second, mockJsonResponse({ error: "reveal denied" }, 403));
    expect(errorToasts()).toEqual([[{ type: "error", message: "reveal denied" }]]);
    expect(writeText).toHaveBeenCalledTimes(1);
  });

  it.each(outcomes)("ignores an older reveal answered after a newer one: %s", async (_name, outcome) => {
    const older = hold("k1");
    const newer = hold("k2");
    await render();
    await copyKey(0);
    await copyKey(1);
    await answer(newer, mockJsonResponse({ key: "sk-fake-newer" }));
    expect(writeText.mock.calls).toEqual([["sk-fake-newer"]]);
    await answer(older, outcome());
    expect(writeText.mock.calls).toEqual([["sk-fake-newer"]]);
    expect(errorToasts()).toEqual([]);
  });

  it("ignores an older reveal answered first while a newer click on another row is still pending", async () => {
    const older = hold("k1");
    const newer = hold("k2");
    await render();
    await copyKey(0);
    await copyKey(1);
    await answer(older, mockJsonResponse({ key: "sk-fake-older" }));
    expect(writeText).not.toHaveBeenCalled();
    await answer(newer, mockJsonResponse({ key: "sk-fake-newer" }));
    expect(writeText.mock.calls).toEqual([["sk-fake-newer"]]);
  });

  it.each(outcomes)("ignores an answer that arrives after the page unmounted: %s", async (_name, outcome) => {
    const pending = hold("k1");
    await render();
    await copyKey(0);
    await act(async () => root.unmount());
    await answer(pending, outcome());
    expect(writeText).not.toHaveBeenCalled();
    expect(errorToasts()).toEqual([]);
  });

  it.each(outcomes)("ignores an answer that arrives after the created-key dialog copied another value: %s", async (_name, outcome) => {
    const pending = hold("k1");
    handlers.unshift((method, url) => method === "POST" && url.endsWith("/api/mcp-gateway/keys") && mockJsonResponse({ key: { id: "k-new", key: "sk-fake-created" } }));
    await render();
    await copyKey(0);
    await act(async () => { within(container.querySelector("header")).getByRole("button", { name: "New key" }).click(); });
    const form = document.body.querySelector("form");
    await act(async () => { form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
    await flush();
    await act(async () => { within(document.body).getByRole("button", { name: "Copy" }).click(); });
    await flush();
    expect(writeText.mock.calls).toEqual([["sk-fake-created"]]);
    await answer(pending, outcome());
    expect(writeText.mock.calls).toEqual([["sk-fake-created"]]);
    expect(errorToasts()).toEqual([]);
  });

  const deleteKeyAt = async (index) => {
    await act(async () => { within(container).getAllByRole("button", { name: "Delete key" })[index].click(); });
    const dialog = document.body.querySelector("dialog");
    await act(async () => { within(dialog).getByRole("button", { name: "Delete key" }).click(); });
    await flush();
  };

  it.each(outcomes)("ignores an answer that arrives after its own key was deleted: %s", async (_name, outcome) => {
    const pending = hold("k1");
    handlers.unshift((method, url) => method === "DELETE" && url.endsWith("/api/mcp-gateway/keys/k1") && mockJsonResponse({ ok: true }));
    await render();
    await copyKey(0);
    await deleteKeyAt(0);
    expect(notify).toHaveBeenCalledWith({ type: "success", message: "Key deleted" });
    await answer(pending, outcome());
    expect(writeText).not.toHaveBeenCalled();
    expect(errorToasts()).toEqual([]);
  });

  it("keeps a reveal valid when another key is deleted, or when its own delete was refused", async () => {
    const pending = hold("k2");
    handlers.unshift(
      (method, url) => method === "DELETE" && url.endsWith("/api/mcp-gateway/keys/k1") && mockJsonResponse({ ok: true }),
      (method, url) => method === "DELETE" && url.endsWith("/api/mcp-gateway/keys/k2") && mockJsonResponse({ error: "delete blocked" }, 500)
    );
    await render();
    await copyKey(1);
    await deleteKeyAt(0);
    await answer(pending, mockJsonResponse({ key: "sk-fake-ci" }));
    expect(writeText.mock.calls).toEqual([["sk-fake-ci"]]);

    const refused = hold("k2");
    await copyKey(1);
    await deleteKeyAt(1);
    await answer(refused, mockJsonResponse({ key: "sk-fake-still-valid" }));
    expect(errorToasts()).toEqual([[{ type: "error", message: "delete blocked" }]]);
    expect(writeText.mock.calls).toEqual([["sk-fake-ci"], ["sk-fake-still-valid"]]);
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
    /** Copy the key at `index`, answer its read and stop with the native write pending. */
    const revealUntilNativePending = async (id, index, secret) => {
      const read = hold(id);
      const w = holdNative();
      await copyKey(index);
      await answer(read, mockJsonResponse({ key: secret }));
      return w;
    };
    let exec;
    beforeEach(() => { exec = stubExecCommand(); });
    afterEach(() => { exec.restore(); });

    it("late fallback: does not write after its own key was deleted", async () => {
      handlers.unshift((method, url) => method === "DELETE" && url.endsWith("/api/mcp-gateway/keys/k1") && mockJsonResponse({ ok: true }));
      await render();
      const w = await revealUntilNativePending("k1", 0, "sk-fake-deleted");
      expect(writeText.mock.calls).toEqual([["sk-fake-deleted"]]);
      await deleteKeyAt(0);
      expect(notify).toHaveBeenCalledWith({ type: "success", message: "Key deleted" });
      await decide(w, deny);
      expect(exec.writes).toEqual([]);
      expect(document.querySelector("textarea")).toBeNull();
      expect(errorToasts()).toEqual([]);
    });

    it("late fallback: does not write when another reveal starts first", async () => {
      await render();
      const w = await revealUntilNativePending("k1", 0, "sk-fake-older");
      const newer = hold("k2");
      await copyKey(1);
      await decide(w, deny);
      expect(exec.writes).toEqual([]);
      await answer(newer, mockJsonResponse({ key: "sk-fake-newer" }));
      expect(writeText.mock.calls).toEqual([["sk-fake-older"], ["sk-fake-newer"]]);
      expect(exec.writes).toEqual([]);
      expect(errorToasts()).toEqual([]);
    });

    it("late fallback: keeps the current copy when another key is deleted or its own delete is refused", async () => {
      handlers.unshift(
        (method, url) => method === "DELETE" && url.endsWith("/api/mcp-gateway/keys/k1") && mockJsonResponse({ ok: true }),
        (method, url) => method === "DELETE" && url.endsWith("/api/mcp-gateway/keys/k2") && mockJsonResponse({ error: "delete blocked" }, 500)
      );
      await render();
      const first = await revealUntilNativePending("k2", 1, "sk-fake-current");
      await deleteKeyAt(0);
      await decide(first, deny);
      expect(exec.writes).toEqual(["sk-fake-current"]);

      const second = await revealUntilNativePending("k2", 1, "sk-fake-still-valid");
      await deleteKeyAt(1);
      await decide(second, deny);
      expect(errorToasts()).toEqual([[{ type: "error", message: "delete blocked" }]]);
      expect(exec.writes).toEqual(["sk-fake-current", "sk-fake-still-valid"]);
      expect(document.querySelector("textarea")).toBeNull();
    });

    it("late fallback: leaves a native write that already landed alone after its key was deleted", async () => {
      handlers.unshift((method, url) => method === "DELETE" && url.endsWith("/api/mcp-gateway/keys/k1") && mockJsonResponse({ ok: true }));
      await render();
      const w = await revealUntilNativePending("k1", 0, "sk-fake-landed");
      await deleteKeyAt(0);
      await decide(w, (native) => native.resolve());
      expect(writeText.mock.calls).toEqual([["sk-fake-landed"]]);
      expect(exec.writes).toEqual([]);
      expect(errorToasts()).toEqual([]);
    });

    it("late fallback: does not write after the page unmounted", async () => {
      await render();
      const w = await revealUntilNativePending("k1", 0, "sk-fake-unmounted");
      await act(async () => root.unmount());
      await decide(w, deny);
      expect(exec.writes).toEqual([]);
      expect(document.querySelector("textarea")).toBeNull();
      expect(errorToasts()).toEqual([]);
    });
  });
});

describe("MCP Gateway keys page delete confirmation under failure and repeat clicks", () => {
  const FIXED = "Couldn’t delete the key. Check the connection and try again.";
  const keys = [{ id: "k1", name: "Cursor laptop", machineId: null, createdAt: "2026-08-21T10:00:00Z" }];
  const deferred = () => { const d = {}; d.promise = new Promise((resolve, reject) => { d.resolve = resolve; d.reject = reject; }); return d; };
  const reactProps = (el) => el[Object.keys(el).find((key) => key.startsWith("__reactProps$"))];
  const dialogAlerts = () => [...document.body.querySelectorAll('dialog [role="alert"]')].map((el) => el.textContent);
  const confirmButton = () => within(document.body.querySelector("dialog")).getByRole("button", { name: "Delete key" });
  let container;
  let root;
  let restoreFetch;
  let deleteHandler;

  /** Collect unhandled rejections raised while `body` runs and the loop drains. */
  async function withUnhandled(body) {
    const seen = [];
    const onUnhandled = (reason) => seen.push(reason);
    process.on("unhandledRejection", onUnhandled);
    try { await body(); await flush(30); } finally { process.off("unhandledRejection", onUnhandled); }
    return seen;
  }
  async function render(onDelete) {
    deleteHandler = vi.fn(onDelete);
    globalThis.fetch = makeFetchMock([
      noInstances,
      (method, url) => method === "GET" && url.endsWith("/api/mcp-gateway/keys") && mockJsonResponse({ keys }),
      (method, url) => method === "DELETE" && url.endsWith("/api/mcp-gateway/keys/k1") && deleteHandler()
    ]);
    await act(async () => { root.render(React.createElement(McpGatewayKeysPage, null)); });
    await flush();
    await act(async () => { within(container).getByRole("button", { name: "Delete key" }).click(); });
  }
  /** A real DOM click on the confirm button. */
  const confirm = async () => { await act(async () => { confirmButton().click(); }); await flush(); };

  beforeEach(() => {
    restoreFetch = captureFetch();
    notify.mockClear();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    document.body.querySelectorAll("dialog").forEach((node) => node.remove());
    restoreFetch();
    vi.restoreAllMocks();
  });

  it("keeps the dialog and shows a fixed inline alert after a transport failure, then retries", async () => {
    let attempt = 0;
    await render(() => { if (++attempt === 1) throw new TypeError("Failed to fetch"); return mockJsonResponse({ ok: true }); });
    const unhandled = await withUnhandled(confirm);

    expect(unhandled).toEqual([]);
    expect(document.body.querySelector("dialog")).not.toBeNull();
    expect(dialogAlerts()).toEqual([FIXED]);
    expect(document.body.textContent).not.toContain("Failed to fetch");
    expect(confirmButton().disabled).toBe(false);
    expect(notify).not.toHaveBeenCalled();

    await confirm();
    expect(deleteHandler).toHaveBeenCalledTimes(2);
    expect(document.body.querySelector("dialog")).toBeNull();
    expect(notify).toHaveBeenCalledWith({ type: "success", message: "Key deleted" });
  });

  it("shows the same alert for a null refusal body", async () => {
    await render(() => mockJsonResponse(null, 500));
    const unhandled = await withUnhandled(confirm);

    expect(unhandled).toEqual([]);
    expect(dialogAlerts()).toEqual([FIXED]);
    expect(confirmButton().disabled).toBe(false);
    expect(notify).not.toHaveBeenCalled();
  });

  it("keeps the original rejection observable to an awaiter", async () => {
    const failure = new TypeError("Failed to fetch");
    await render(() => { throw failure; });
    let result;
    await act(async () => { result = reactProps(confirmButton()).onClick(); await result.then(() => {}, () => {}); });
    await flush();

    await expect(result).rejects.toBe(failure);
    expect(dialogAlerts()).toEqual([FIXED]);
  });

  it("adds no alert to a refusal that was already notified", async () => {
    await render(() => mockJsonResponse({ error: "delete blocked" }, 500));
    await confirm();

    expect(dialogAlerts()).toEqual([]);
    expect(notify.mock.calls).toEqual([[{ type: "error", message: "delete blocked" }]]);
    expect(document.body.querySelector("dialog")).not.toBeNull();
    expect(confirmButton().disabled).toBe(false);
  });

  it("sends one DELETE for repeated confirms and locks the dialog while it is in flight", async () => {
    const write = deferred();
    await render(() => write.promise);
    // Two handler calls in one tick: only a synchronous guard stops the second.
    await act(async () => { const { onClick } = reactProps(confirmButton()); onClick(); onClick(); });
    await confirm();

    expect(deleteHandler).toHaveBeenCalledTimes(1);
    const dialog = document.body.querySelector("dialog");
    expect(confirmButton().disabled).toBe(true);
    expect(within(dialog).getByRole("button", { name: "Cancel" }).disabled).toBe(true);
    expect(within(dialog).getByRole("button", { name: "Close" }).disabled).toBe(true);
    await act(async () => { dialog.dispatchEvent(new Event("cancel", { cancelable: true })); });
    expect(document.body.querySelector("dialog")).not.toBeNull();

    await act(async () => { write.resolve(mockJsonResponse({ ok: true })); });
    await flush();
    expect(document.body.querySelector("dialog")).toBeNull();
    expect(deleteHandler).toHaveBeenCalledTimes(1);
  });

  it("hides the alert and disables confirm while the retry is in flight", async () => {
    const retry = deferred();
    let attempt = 0;
    await render(() => { if (++attempt === 1) throw new TypeError("Failed to fetch"); return retry.promise; });
    await confirm();
    expect(dialogAlerts()).toEqual([FIXED]);

    await confirm();
    expect(dialogAlerts()).toEqual([]);
    expect(confirmButton().disabled).toBe(true);
    await act(async () => { retry.resolve(mockJsonResponse({ ok: true })); });
    await flush();
    expect(document.body.querySelector("dialog")).toBeNull();
  });

  it("does not show a late failure after the page unmounted", async () => {
    const write = deferred();
    await render(() => write.promise);
    const unhandled = await withUnhandled(async () => {
      await confirm();
      await act(async () => root.unmount());
      await act(async () => { write.reject(new TypeError("late offline")); });
      await flush();
    });

    expect(unhandled).toEqual([]);
    expect(document.body.textContent).not.toContain("late offline");
    expect(dialogAlerts()).toEqual([]);
    expect(notify).not.toHaveBeenCalled();
  });
});
