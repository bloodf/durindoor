// @vitest-environment happy-dom
/** Proxy Pools JSON writes: the mounted page over a mocked fetch and the real api client. */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({ default: ({ href, children, ...props }) => React.createElement("a", { href, ...props }, children) }));
vi.mock("next/image", () => ({ default: ({ alt = "", src }) => React.createElement("img", { alt, src }) }));

import ProxyPoolsPage from "../../src/app/(dashboard)/dashboard/proxy-pools/page.js";
import { useNotificationStore } from "../../src/store/notificationStore.js";

const LIST_URL = "/api/proxy-pools?includeUsage=true";
const JSON_HEADERS = { "Content-Type": "application/json" };
const makePool = (id, name, extra = {}) => ({ id, name, proxyUrl: `http://${id}.example:8080`, noProxy: "", isActive: true, testStatus: "active", boundConnectionCount: 0, ...extra });
const alpha = makePool("a", "Alpha");

const reply = (body, status = 200) => new Response(body === null ? null : body, { status });
const asJson = (value, status = 200) => reply(JSON.stringify(value), status);
const MALFORMED = "<html>secret upstream page</html>";
const offline = () => Promise.reject(new TypeError("Network down"));

let host;
let root;
let logs;
const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 25)); });
const toasts = () => useNotificationStore.getState().notifications.map(({ type, message }) => [type, message]);
const clearToasts = () => act(async () => { useNotificationStore.getState().clearAll(); });
const labelled = (label) => document.body.querySelector(`[aria-label="${label}"]`);
const buttons = (scope = document.body) => [...scope.querySelectorAll("button")];
/** Match a button by its visible text, ignoring a leading icon ligature. */
const exact = (text, scope) => buttons(scope).find((node) => node.textContent.replace(/^[a-z_]+(?=[A-Z])/, "").trim() === text);
const dialog = () => document.body.querySelector("dialog");
const click = async (node) => { expect(node).toBeTruthy(); await act(async () => { node.click(); }); await flush(); };
const setValue = async (node, value) => act(async () => {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(node), "value").set.call(node, value);
  node.dispatchEvent(new Event("input", { bubbles: true }));
});

/** Mount the page. `write` answers every request except the list read. */
async function mount(write, pools = [alpha]) {
  const calls = [];
  let lists = 0;
  vi.stubGlobal("fetch", vi.fn(async (url, init) => {
    calls.push(init === undefined ? [url] : [url, init]);
    if (url === LIST_URL) { lists += 1; return asJson({ proxyPools: pools }); }
    return write(url, init);
  }));
  await act(async () => { root.render(React.createElement(ProxyPoolsPage)); });
  await flush();
  return { writes: () => calls.filter(([url]) => url !== LIST_URL), reloads: () => lists - 1 };
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  document.documentElement.dataset.ui = "v5";
  useNotificationStore.getState().clearAll();
  logs = vi.spyOn(console, "log").mockImplementation(() => {});
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  document.documentElement.removeAttribute("data-ui");
  useNotificationStore.getState().clearAll();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("save", () => {
  const openCreate = async () => {
    await click(exact("Add proxy pool"));
    const [name, url] = dialog().querySelectorAll("input");
    await setValue(name, "Beta");
    await setValue(url, "http://beta.example:8080");
  };

  it("keeps the form open across rejections, then succeeds on an empty OK body", async () => {
    const answers = [
      () => asJson({ error: "Proxy endpoint rejected" }, 400),
      () => asJson({}, 500),
      () => reply(MALFORMED, 502),
      () => reply("null", 500),
      offline,
      () => reply("", 201),
    ];
    const page = await mount(() => answers.shift()());
    await openCreate();
    const save = () => click(exact("Save", dialog()));

    await save();
    expect(toasts()).toEqual([["error", "Proxy endpoint rejected"]]);
    await clearToasts();
    await save();
    expect(toasts()).toEqual([["error", "Failed to save proxy pool"]]);
    await clearToasts();
    // Malformed body, JSON null body and transport failure only log.
    for (let attempt = 0; attempt < 3; attempt += 1) await save();
    expect(toasts()).toEqual([]);
    expect(logs.mock.calls.filter(([label]) => label === "Error saving proxy pool:")).toHaveLength(3);
    expect(page.reloads()).toBe(0);
    expect(exact("Save", dialog()).disabled).toBe(false);

    await save();
    expect(toasts()).toEqual([["success", "Proxy pool created"]]);
    expect(page.reloads()).toBe(1);
    expect(dialog()).toBeNull();
    expect(page.writes()[0]).toEqual(["/api/proxy-pools", {
      method: "POST",
      headers: JSON_HEADERS,
      body: JSON.stringify({ name: "Beta", proxyUrl: "http://beta.example:8080", noProxy: "", isActive: true, strictProxy: false }),
    }]);
  });

  it("updates an existing pool with PUT", async () => {
    const page = await mount(() => asJson({ proxyPool: alpha }));
    await click(labelled("Edit Alpha"));
    await click(exact("Save", dialog()));
    expect(page.writes()).toEqual([["/api/proxy-pools/a", expect.objectContaining({ method: "PUT", headers: JSON_HEADERS })]]);
    expect(toasts()).toEqual([["success", "Proxy pool updated"]]);
  });
});

describe("single delete", () => {
  const confirmDelete = async (answer) => {
    const page = await mount(answer);
    await click(labelled("Delete Alpha"));
    await click(exact("Delete proxy pool"));
    return page;
  };

  it("removes the row on 204 and sends no headers or body", async () => {
    const page = await confirmDelete(() => reply(null, 204));
    expect(page.writes()).toEqual([["/api/proxy-pools/a", { method: "DELETE" }]]);
    expect(toasts()).toEqual([["success", "Proxy pool deleted"]]);
    expect(host.textContent).not.toContain("Alpha");
  });

  it.each([
    ["bound pool", () => asJson({ error: "in use", boundConnectionCount: 2 }, 409), ["warning", "Cannot delete: 2 connection(s) are still using this pool."]],
    ["server message", () => asJson({ error: "Cannot delete right now" }, 500), ["error", "Cannot delete right now"]],
    ["malformed 409", () => reply(MALFORMED, 409), ["error", "Failed to delete proxy pool"]],
    ["null 409", () => reply("null", 409), ["error", "Failed to delete proxy pool"]],
    ["transport failure", offline, ["error", "Failed to delete proxy pool"]],
  ])("keeps the row for a %s", async (_name, answer, toast) => {
    await confirmDelete(answer);
    expect(toasts()).toEqual([toast]);
    expect(host.textContent).toContain("Alpha");
  });
});

describe("single test", () => {
  it.each([
    ["passing result", () => asJson({ ok: true }), ["success", "Proxy test passed"], 1],
    ["failing result", () => asJson({ ok: false }), ["error", "Proxy test failed"], 1],
    ["server message", () => asJson({ error: "Proxy pool not found" }, 404), ["error", "Proxy pool not found"], 0],
    ["null OK body", () => reply("null"), ["error", "Failed to test proxy"], 1],
    ["empty OK body", () => reply(""), ["error", "Failed to test proxy"], 0],
    ["204", () => reply(null, 204), ["error", "Failed to test proxy"], 0],
    ["malformed OK body", () => reply(MALFORMED), ["error", "Failed to test proxy"], 0],
    ["null error body", () => reply("null", 500), ["error", "Failed to test proxy"], 0],
    ["transport failure", offline, ["error", "Failed to test proxy"], 0],
  ])("reports a %s and releases the button", async (_name, answer, toast, reloads) => {
    const page = await mount(answer);
    await click(labelled("Test Alpha"));
    expect(page.writes()).toEqual([["/api/proxy-pools/a/test", { method: "POST" }]]);
    expect(toasts()).toEqual([toast]);
    expect(page.reloads()).toBe(reloads);
    expect(labelled("Test Alpha").disabled).toBe(false);
  });
});

describe("active toggle", () => {
  it.each([
    ["an empty OK body", () => reply(""), [], "Enable Alpha"],
    ["an HTTP rejection", () => reply(MALFORMED, 500), [["error", "Failed to update active state"]], "Disable Alpha"],
    ["a transport failure", offline, [], "Disable Alpha"],
  ])("settles the switch after %s", async (_name, answer, expected, label) => {
    const page = await mount(answer);
    await click(labelled("Disable Alpha"));
    expect(page.writes()).toEqual([["/api/proxy-pools/a", { method: "PUT", headers: JSON_HEADERS, body: JSON.stringify({ isActive: false }) }]]);
    expect(toasts()).toEqual(expected);
    expect(labelled(label)).toBeTruthy();
  });
});

describe("bulk operations", () => {
  const pools = ["a", "b", "c", "d"].map((id) => makePool(id, `Pool ${id}`));
  const selectAll = () => click([...host.querySelectorAll("label")].find((node) => node.textContent.includes("Select all")).querySelector("input"));
  const byId = (answers) => (url) => answers[url.split("/")[3]]();

  it("counts activation rejections and continues past a transport failure", async () => {
    const page = await mount(byId({ a: () => reply(""), b: () => asJson({ error: "no" }, 500), c: offline, d: () => reply(null, 204) }), pools);
    await selectAll();
    await click(exact("Deactivate"));
    expect(page.writes()).toHaveLength(4);
    expect(toasts()).toEqual([["success", "Deactivated 2, failed 2"]]);
  });

  it("separates bound pools from other delete failures", async () => {
    const page = await mount(byId({ a: () => asJson({ success: true }), b: () => reply(MALFORMED, 409), c: offline, d: () => reply("null", 500) }), pools);
    await selectAll();
    await click(exact("Delete"));
    await click(exact("Delete proxy pools"));
    expect(page.writes()).toEqual(pools.map(({ id }) => [`/api/proxy-pools/${id}`, { method: "DELETE" }]));
    expect(toasts()).toEqual([["success", "Deleted 1, 1 bound, 2 failed"]]);
  });

  it("applies the same counting to the delete-dead dialog", async () => {
    const dead = pools.slice(0, 3).map((pool) => ({ ...pool, testStatus: "error" }));
    await mount(byId({ a: () => reply(null, 204), b: () => asJson({}, 409), c: offline }), dead);
    await click(buttons(host).find((node) => node.textContent.includes("Delete dead (3)")));
    await click(exact("Delete 3", dialog()));
    expect(toasts()).toEqual([["success", "Deleted 1, 1 bound, 1 failed"]]);
    expect(dialog()).toBeNull();
  });

  it("marks unreadable health results dead and disables every one of them", async () => {
    const targets = ["a", "b", "c", "d", "e", "f"].map((id) => makePool(id, `Pool ${id}`));
    const tests = {
      a: () => asJson({ ok: true }),
      b: () => asJson({ ok: true }, 500),
      c: () => reply("null"),
      d: () => reply(MALFORMED),
      e: () => reply(null, 204),
      f: offline,
    };
    let updates = 0;
    const page = await mount((url, init) => {
      if (init.method === "PUT") { updates += 1; return updates === 1 ? offline() : reply(MALFORMED, 500); }
      return tests[url.split("/")[3]]();
    }, targets);

    await click(buttons(host).find((node) => node.textContent.includes("Health check")));
    expect(dialog().textContent).toContain("Alive: 1, Dead: 5.");
    expect(page.writes().every(([, init]) => init.method === "POST" && !init.headers && !init.body)).toBe(true);

    await click(exact("Disable dead proxies"));
    expect(updates).toBe(5);
    expect(page.writes().at(-1)[1]).toEqual({ method: "PUT", headers: JSON_HEADERS, body: JSON.stringify({ isActive: false }) });
    expect(toasts()).toEqual([["success", "Disabled 5 dead proxies"]]);
  });
});

describe("batch import", () => {
  const runImport = async (answers) => {
    const page = await mount(() => answers.shift()());
    await click(exact("Batch import"));
    await setValue(dialog().querySelector("textarea"), "one.example:80\ntwo.example:80\nthree.example:80");
    await click(exact("Import", dialog()));
    return page;
  };

  it("counts rejected lines and keeps importing", async () => {
    const page = await runImport([() => reply("", 201), () => reply(MALFORMED, 400), () => asJson({}, 201)]);
    expect(page.writes()).toHaveLength(3);
    expect(page.writes()[0][1]).toEqual({ method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ name: "Imported one.example:80", proxyUrl: "http://one.example:80", noProxy: "", isActive: true }) });
    expect(toasts()).toEqual([["success", "Batch import completed: Created 2, Skipped 0, Failed 1"]]);
    expect(dialog()).toBeNull();
  });

  it("aborts on a transport failure and leaves the dialog open", async () => {
    const page = await runImport([() => reply("", 201), offline]);
    expect(page.writes()).toHaveLength(2);
    expect(toasts()).toEqual([["error", "Batch import failed"]]);
    expect(page.reloads()).toBe(0);
    expect(dialog()).toBeTruthy();
  });
});

describe.each([
  ["Vercel", "/api/proxy-pools/vercel-deploy", "Deploy", ["token-secret"], { vercelToken: "token-secret", projectName: "vercel-relay" }],
  ["Cloudflare", "/api/proxy-pools/cloudflare-deploy", "Deploy worker", ["account-1", "token-secret"], { accountId: "account-1", apiToken: "token-secret", projectName: "cloudflare-relay" }],
])("%s relay deploy", (provider, url, submit, values, payload) => {
  const deploy = async (answer) => {
    const page = await mount(answer);
    await click(exact("Deploy relay"));
    await click(exact(`${provider} relay`));
    const inputs = dialog().querySelectorAll("input");
    for (const [index, value] of values.entries()) await setValue(inputs[index], value);
    await click(exact(submit, dialog()));
    return page;
  };

  it("posts the form, reloads and closes on success", async () => {
    const page = await deploy(() => asJson({ deployUrl: "https://relay.example" }, 201));
    expect(page.writes()).toEqual([[url, { method: "POST", headers: JSON_HEADERS, body: JSON.stringify(payload) }]]);
    expect(toasts()).toEqual([["success", "Deployed: https://relay.example"]]);
    expect(page.reloads()).toBe(1);
    expect(dialog()).toBeNull();
  });

  it.each([
    ["server message", () => asJson({ error: "Token rejected" }, 401), "Token rejected", 0],
    ["error body without a message", () => asJson({}, 500), "Deploy failed", 0],
    ["null error body", () => reply("null", 500), "Deploy failed", 0],
    ["malformed error body", () => reply(MALFORMED, 502), "Deploy failed", 0],
    ["malformed OK body", () => reply(MALFORMED, 201), "Deploy failed", 0],
    ["empty OK body", () => reply("", 201), "Deploy failed", 0],
    ["204", () => reply(null, 204), "Deploy failed", 0],
    ["null OK body", () => reply("null", 201), "Deploy failed", 1],
    ["transport failure", offline, "Deploy failed", 0],
  ])("reports a %s without a false success or a logged token", async (_name, answer, message, reloads) => {
    const page = await deploy(answer);
    expect(toasts()).toEqual([["error", message]]);
    expect(page.reloads()).toBe(reloads);
    // A null OK body has already refreshed and closed before reading deployUrl fails.
    expect(Boolean(dialog())).toBe(reloads === 0);
    if (reloads === 0) expect(exact(submit, dialog()).disabled).toBe(false);
    expect(logs.mock.calls.flat().map((entry) => `${entry?.message ?? entry}${JSON.stringify(entry?.body ?? null)}`).join()).not.toContain("token-secret");
  });
});
