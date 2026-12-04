// @vitest-environment happy-dom
/** CodexToolCard's settings read, apply and reset over the shared JSON client, with only `fetch` stubbed. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";

vi.mock("@/shared/components", () => ({ ModelSelectModal: () => null, ManualConfigModal: () => null }));
vi.mock("@/shared/components/DocsLink", () => ({ default: () => null }));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("@/shared/utils/modelAliases", () => ({ loadModelAliases: () => {} }));
vi.mock("@/app/(dashboard)/dashboard/cli-tools/components/CodexProfileControls", () => ({ default: () => null }));

const Card = (await import("@/app/(dashboard)/dashboard/cli-tools/components/CodexToolCard.js")).default;

const URL_ = "/api/cli-tools/codex-settings";
const INSTALLED = { installed: true, config: 'model = "p/main"\n\n[agents.subagent]\nmodel = "p/sub"\n' };
const APPLIED = "Settings applied. Restart or reopen Codex manually to use the change.";
const RESET = "Settings reset successfully!";
const MISSING = "Codex CLI not detected locally";
const CHECKING = "Checking Codex CLI...";

const json = (body, status = 200) => Response.json(body, { status });
const raw = (body, status = 200) => new Response(body, { status });
const parseMessage = async (body) => raw(body).json().then(() => { throw new Error("parsed"); }, (error) => error.message);
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((ok, fail) => { resolve = ok; reject = fail; });
  return { promise, resolve, reject };
};

let root, host;
const render = async (props = {}) => {
  await act(async () => root.render(h(Card, {
    tool: { name: "Codex", description: "CLI" }, isExpanded: true, onToggle: () => {},
    baseUrl: "http://localhost:20128", apiKeys: [], activeProviders: [], ...props,
  })));
};
const text = () => host.textContent;
const button = (label) => Array.from(host.querySelectorAll("button")).find((el) => el.textContent.trim().endsWith(label));
const click = async (label) => { expect(button(label)).toBeTruthy(); await act(async () => { button(label).click(); }); };
const model = () => host.querySelector('[aria-label="Model ID"]').value;
const subagent = () => host.querySelector('[aria-label="Subagent model"]').value;
const alert = () => host.querySelector('[role="alert"] span:last-child')?.textContent;
const calls = (method) => fetch.mock.calls.filter(([url, init]) => url === URL_ && init?.method === method);

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  vi.stubGlobal("fetch", vi.fn(async () => json(INSTALLED)));
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe("status read", () => {
  it("sends a bare request and shows loading until the body arrives", async () => {
    const reply = deferred();
    fetch.mockImplementationOnce(() => reply.promise);
    await render();
    expect(text()).toContain(CHECKING);
    expect(fetch.mock.calls).toEqual([[URL_]]);
    await act(async () => reply.resolve(json(INSTALLED)));
    expect(text()).not.toContain(CHECKING);
    expect(model()).toBe("p/main");
    expect(subagent()).toBe("p/sub");
  });

  it.each([
    ["an HTTP error whose body claims success", () => json(INSTALLED, 500)],
    ["an HTTP error with a null body", () => json(null, 500)],
    ["a malformed success body", () => raw("<html>")],
    ["an empty success body", () => raw("")],
    ["a 204", () => raw(null, 204)],
    ["a 205", () => raw(null, 205)],
    ["a network failure", () => Promise.reject(new TypeError("Failed to fetch"))],
    ["an abort", () => Promise.reject(new DOMException("aborted", "AbortError"))],
  ])("treats %s as not detected and clears loading", async (_name, reply) => {
    fetch.mockImplementationOnce(async () => reply());
    await render();
    expect(text()).toContain(MISSING);
    expect(text()).not.toContain(CHECKING);
    expect(button("Apply")).toBeUndefined();
  });

  it("keeps a valid null body as no status, so reopening reads again", async () => {
    fetch.mockImplementationOnce(async () => json(null));
    await render();
    expect(text()).not.toContain(MISSING);
    expect(text()).not.toContain(CHECKING);
    await render({ isExpanded: false });
    await render();
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(model()).toBe("p/main");
  });

  it.each([
    ["success", (reply) => reply.resolve(json({ installed: false }))],
    ["failure", (reply) => reply.reject(new TypeError("Failed to fetch"))],
  ])("ignores a stale %s after newer status arrives", async (_name, settle) => {
    const reply = deferred();
    fetch.mockImplementationOnce(() => reply.promise);
    await render();
    await render({ initialStatus: INSTALLED });
    await act(async () => settle(reply));
    expect(text()).not.toContain(MISSING);
  });
});

describe.each([
  { action: "Apply", method: "POST", success: APPLIED, fallback: "Failed to apply settings" },
  { action: "Reset", method: "DELETE", success: RESET, fallback: "Failed to reset settings" },
])("$action", ({ action, method, success, fallback }) => {
  const run = async (reply) => {
    await render({ initialStatus: INSTALLED });
    fetch.mockImplementationOnce(async () => reply());
    await click(action);
  };
  /** A rejected action keeps the form, skips the status refresh and can be retried. */
  const expectRejected = (message) => {
    expect(alert()).toBe(message);
    expect(text()).not.toContain(success);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(model()).toBe("p/main");
    expect(subagent()).toBe("p/sub");
    expect(button(action).disabled).toBe(false);
  };

  it.each([
    ["the server's error text", () => json({ error: "Refusing to overwrite it" }, 500), "Refusing to overwrite it"],
    ["the fixed label without error text", () => json({}, 400), null],
    ["the fixed label over the status text", () => new Response("{}", { status: 500, statusText: "Internal Server Error" }), null],
    ["the null-body TypeError", () => json(null, 500), "Cannot read properties of null (reading 'error')"],
    ["the network message", () => Promise.reject(new TypeError("Failed to fetch")), "Failed to fetch"],
    ["the abort message", () => Promise.reject(new DOMException("The operation was aborted.", "AbortError")), "The operation was aborted."],
  ])("reports %s", async (_name, reply, message) => {
    await run(reply);
    expectRejected(message ?? fallback);
  });

  it.each([
    ["a malformed success body", "<html>", 200],
    ["a malformed error body", "<html>", 502],
    ["an empty success body", "", 200],
  ])("reports the parse failure for %s", async (_name, body, status) => {
    const message = await parseMessage(body);
    await run(() => raw(body, status));
    expectRejected(message);
  });

  it.each([204, 205])("does not report success for an empty %i", async (status) => {
    const message = await parseMessage("");
    await run(() => raw(null, status));
    expectRejected(message);
  });

  it.each([
    ["an object", { success: true }],
    ["null", null],
  ])("succeeds on %s body and refreshes the status", async (_name, body) => {
    await run(() => json(body));
    expect(text()).toContain(success);
    expect(calls(method)).toHaveLength(1);
    expect(fetch.mock.calls.slice(1)).toEqual([[URL_]]);
  });

  it("locks while pending and succeeds on retry after a failure", async () => {
    const reply = deferred();
    await render({ initialStatus: INSTALLED });
    fetch.mockImplementationOnce(() => reply.promise);
    await click(action);
    expect(button("Apply").disabled).toBe(true);
    expect(button("Reset").disabled).toBe(true);
    await act(async () => reply.resolve(json({ error: "Busy" }, 503)));
    expect(alert()).toBe("Busy");
    await click(action);
    expect(text()).toContain(success);
    expect(alert()).toBeUndefined();
    expect(calls(method)).toHaveLength(2);
  });
});

describe("request shape", () => {
  it("posts the same method, headers and body", async () => {
    await render({ initialStatus: INSTALLED });
    await click("Apply");
    expect(calls("POST")[0][1]).toEqual({
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        baseUrl: "http://127.0.0.1:20128/v1", apiKey: "sk_durindoor", model: "p/main", subagentModel: "p/sub", contextWindow: null,
      }),
    });
  });

  it("resets with a bare DELETE and clears the model fields", async () => {
    await render({ initialStatus: INSTALLED });
    fetch.mockImplementation(async (_url, init) => json(init?.method === "DELETE" ? { success: true } : { installed: true }));
    await click("Reset");
    expect(calls("DELETE")[0][1]).toEqual({ method: "DELETE" });
    expect(model()).toBe("");
    expect(subagent()).toBe("");
  });
});
