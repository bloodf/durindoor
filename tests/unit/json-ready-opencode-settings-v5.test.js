// @vitest-environment happy-dom
/**
 * Status-only OpenCode settings writes (picker save, clear active model, remove model) through the
 * real shared client. The response status is the whole outcome: bodies stay unread on any status,
 * HTTP rejections are silent, and transport or abort failures are logged. Fetch is the only fake
 * boundary for the client; the spies on it call through.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import OpenCodeToolCard from "@/app/(dashboard)/dashboard/cli-tools/components/OpenCodeToolCard.js";
import api from "@/shared/utils/api";

// The barrel pulls the whole dashboard; only the picker's callbacks matter to this card.
vi.mock("@/shared/components", async () => {
  const { createElement: h } = await import("react");
  return {
    ModelSelectModal: ({ isOpen, onClose, onDeselect, title }) => isOpen
      ? h("div", null,
        h("button", { type: "button", onClick: () => onDeselect?.({ value: "a/one" }) }, `Deselect in ${title}`),
        h("button", { type: "button", onClick: onClose }, `Close ${title}`))
      : null,
    ManualConfigModal: () => null,
  };
});
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("@/app/(dashboard)/dashboard/cli-tools/components/BaseUrlSelect", () => ({ default: () => null }));
vi.mock("@/app/(dashboard)/dashboard/cli-tools/components/ApiKeySelect", () => ({ default: () => null }));

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const SETTINGS = "/api/cli-tools/opencode-settings";
const MODELS = ["a/one", "b/two words"];
const installed = { installed: true, has9Router: true, opencode: { models: MODELS, activeModel: "a/one" } };
// A re-read without `opencode` leaves the card's local list and active model on screen.
const afterWrite = { installed: true, has9Router: true };
const STATUS_ONLY = { skipSuccessBody: true, skipErrorBody: true };
const jsonInit = (method, body) => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const saveBody = (models, activeModel) => ({ baseUrl: "http://gateway.test/v1", apiKey: "sk_durindoor", models, activeModel, subagentModel: "" });

// Real Response objects: `bodyUsed` proves whether anything consumed them.
const replies = {
  "JSON success": [200, () => JSON.stringify({ success: true })],
  "JSON null": [200, () => "null"],
  "malformed body": [200, () => "<html>"],
  "empty 204": [204, () => null],
  "empty 205": [205, () => null],
  "never-ending body": [200, () => new ReadableStream({})],
};
const rejections = {
  "JSON error": [400, () => JSON.stringify({ error: "no" })],
  "JSON null": [401, () => "null"],
  "malformed body": [502, () => "<html>"],
  "empty body": [500, () => null],
  "never-ending body": [503, () => new ReadableStream({})],
};
const failures = {
  "network failure": () => new TypeError("offline"),
  "aborted request": () => new DOMException("The operation was aborted.", "AbortError"),
};

let root, container, fetchMock, logged, handlers;

const calls = () => fetchMock.mock.calls.filter(([url]) => url.startsWith(SETTINGS));
const writes = () => calls().filter((call) => call.length > 1);
const reads = () => calls().filter((call) => call.length === 1);
const button = (match) => [...container.querySelectorAll("button")]
  .find((node) => node.getAttribute("aria-label") === match || node.title === match || node.textContent.endsWith(match));
const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
const click = async (match) => {
  await act(async () => { button(match).click(); });
  await settle();
};
const chips = () => MODELS.filter((model) => button(`Remove model ${model}`));
const activeShown = () => container.textContent.includes("Active: a/one");
const checking = () => container.textContent.includes("Checking OpenCode CLI...");

// Holds a reply until released, to observe the card while headers are still pending.
function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { handler: () => promise, release: async (response) => { await act(async () => resolve(response)); await settle(); } };
}

function respond(method, [status, body]) {
  const response = new Response(body(), { status });
  handlers[method] = () => response;
  return response;
}

beforeEach(async () => {
  handlers = { GET: () => Response.json(installed) };
  fetchMock = vi.fn(async (url, init) => {
    if (url === "/api/models/alias") return Response.json({ aliases: {} });
    return handlers[init?.method ?? "GET"]();
  });
  vi.stubGlobal("fetch", fetchMock);
  logged = vi.spyOn(console, "log").mockImplementation(() => {});
  for (const verb of ["post", "patch", "del"]) vi.spyOn(api, verb);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => root.render(React.createElement(OpenCodeToolCard, {
    tool: { name: "OpenCode", description: "cli" },
    isExpanded: true,
    onToggle: () => {},
    baseUrl: "http://gateway.test",
    apiKeys: [],
    activeProviders: [{ provider: "a" }],
    cloudEnabled: false,
  })));
  await settle();
  handlers.GET = () => Response.json(afterWrite);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const writeCases = [
  {
    name: "clear active model",
    control: "Click to clear active model",
    method: "PATCH",
    verb: "patch",
    call: [SETTINGS, jsonInit("PATCH", { clearActiveModel: true })],
    clientArgs: [SETTINGS, { clearActiveModel: true }, STATUS_ONLY],
    label: "Error clearing active model:",
    remaining: MODELS,
  },
  {
    name: "remove model",
    control: "Remove model a/one",
    method: "DELETE",
    verb: "del",
    // No headers key at all: the original DELETE sent no Content-Type.
    call: [`${SETTINGS}?model=a%2Fone`, { method: "DELETE" }],
    clientArgs: [`${SETTINGS}?model=a%2Fone`, { ...STATUS_ONLY, defaultHeaders: false }],
    label: "Error removing model:",
    remaining: ["b/two words"],
  },
];

describe.each(writeCases)("$name", ({ control, method, verb, call, clientArgs, label, remaining }) => {
  const expectUnchanged = () => {
    expect(chips()).toEqual(MODELS);
    expect(activeShown()).toBe(true);
    expect(checking()).toBe(false);
    expect(reads()).toHaveLength(1);
  };

  it.each(Object.entries(replies))("applies the change and re-reads on an OK status: %s", async (_name, reply) => {
    const response = respond(method, reply);
    await click(control);
    expect(api[verb]).toHaveBeenCalledExactlyOnceWith(...clientArgs);
    expect(writes()).toStrictEqual([call]);
    expect(response.bodyUsed).toBe(false);
    expect(chips()).toEqual(remaining);
    expect(activeShown()).toBe(false);
    expect(reads()).toHaveLength(2);
    expect(logged).not.toHaveBeenCalled();
  });

  it.each(Object.entries(rejections))("stays silent and unchanged on an HTTP rejection: %s", async (_name, reply) => {
    const response = respond(method, reply);
    await click(control);
    expect(writes()).toStrictEqual([call]);
    expect(response.bodyUsed).toBe(false);
    expectUnchanged();
    expect(logged).not.toHaveBeenCalled();
  });

  it.each(Object.entries(failures))("logs and stays unchanged on a %s", async (_name, make) => {
    const failure = make();
    handlers[method] = () => Promise.reject(failure);
    await click(control);
    expectUnchanged();
    expect(logged).toHaveBeenCalledExactlyOnceWith(label, failure);
  });

  it("changes nothing until headers arrive, then updates before the status re-read settles", async () => {
    const write = deferred();
    const reread = deferred();
    handlers[method] = write.handler;
    handlers.GET = reread.handler;
    await click(control);
    expectUnchanged();
    await write.release(Response.json({}));
    expect(reads()).toHaveLength(2);
    expect(checking()).toBe(true);
    await reread.release(Response.json(afterWrite));
    expect(checking()).toBe(false);
    expect(chips()).toEqual(remaining);
    expect(activeShown()).toBe(false);
  });
});

it("keeps the active model when a different model is removed", async () => {
  respond("DELETE", replies["JSON success"]);
  await click("Remove model b/two words");
  expect(chips()).toEqual(["a/one"]);
  expect(activeShown()).toBe(true);
});

it("merges successful removals that finish in reverse order", async () => {
  const first = deferred();
  const second = deferred();
  handlers.DELETE = first.handler;
  await click("Remove model a/one");
  handlers.DELETE = second.handler;
  await click("Remove model b/two words");
  await second.release(Response.json({}));
  expect(chips()).toEqual(["a/one"]);
  expect(activeShown()).toBe(true);
  await first.release(Response.json({}));
  expect(chips()).toEqual([]);
  expect(activeShown()).toBe(false);
});

it("sends overlapping removals immediately, with no queue or cancellation", async () => {
  const write = deferred();
  handlers.DELETE = write.handler;
  await click("Remove model a/one");
  await click("Remove model b/two words");
  expect(writes()).toStrictEqual([
    [`${SETTINGS}?model=a%2Fone`, { method: "DELETE" }],
    [`${SETTINGS}?model=b%2Ftwo%20words`, { method: "DELETE" }],
  ]);
  await write.release(new Response(null, { status: 500 }));
  expect(chips()).toEqual(MODELS);
});

describe("save on closing the model picker", () => {
  const close = async () => {
    await click("Add Model");
    await click("Close Add Model for OpenCode");
  };
  const expectNoStateChange = () => {
    expect(chips()).toEqual(MODELS);
    expect(activeShown()).toBe(true);
    expect(reads()).toHaveLength(1);
  };

  it.each(Object.entries({ ...replies, ...Object.fromEntries(Object.entries(rejections).map(([name, reply]) => [`rejected ${name}`, reply])) }))(
    "ignores the reply without reading it: %s",
    async (_name, reply) => {
      const response = respond("POST", reply);
      await close();
      expect(api.post).toHaveBeenCalledExactlyOnceWith(SETTINGS, saveBody(MODELS, "a/one"), STATUS_ONLY);
      expect(writes()).toStrictEqual([[SETTINGS, jsonInit("POST", saveBody(MODELS, "a/one"))]]);
      expect(response.bodyUsed).toBe(false);
      expectNoStateChange();
      expect(logged).not.toHaveBeenCalled();
    },
  );

  it.each(Object.entries(failures))("logs a %s", async (_name, make) => {
    const failure = make();
    handlers.POST = () => Promise.reject(failure);
    await close();
    expectNoStateChange();
    expect(logged).toHaveBeenCalledExactlyOnceWith("Error saving models:", failure);
  });

  it("saves the selection as it stands when the picker closes", async () => {
    respond("POST", replies["JSON success"]);
    await click("Add Model");
    await click("Deselect in Add Model for OpenCode");
    await click("Close Add Model for OpenCode");
    expect(writes()).toStrictEqual([[SETTINGS, jsonInit("POST", saveBody(["b/two words"], "b/two words"))]]);
  });
});
