// @vitest-environment happy-dom
// Mounted shared ComboFormModal over a mocked transport; the modal and the shared API client are real.
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { fireEvent, within } from "@testing-library/dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/shared/components/ModelSelectModal", () => ({ default: () => null }));
vi.mock("@/shared/components", () => ({ ModelSelectModal: () => null }));

import ComboFormModal, { STALE_STEP_LABEL } from "../../src/shared/components/ComboFormModal.js";

const STALE_URL = "/api/combos/team%2Fone/stale-steps";
const RESTORE_URL = "/api/combos/team%2Fone/restore";
const COMBO = {
  id: "team/one",
  name: "team-one",
  models: ["openai/a", "openai/b"],
  prunedSteps: [{ model: "openai/stored", step: 0 }],
};
const STALE = { staleSteps: [{ model: "openai/b" }], prunedSteps: [{ model: "openai/gone", step: 1 }] };
const RESTORED = { combo: { models: ["openai/a", "openai/b", "openai/gone"], prunedSteps: [] } };

// A real Response, so empty and non-JSON bodies fail to parse exactly as in a browser.
const reply = (body, status = 200) => new Response(JSON.stringify(body), { status });
const empty = (status) => new Response(null, { status });
const malformed = (status = 200) => new Response("<html>oops", { status });
// A response whose body must never be read.
const unread = (status) => ({ ok: false, status, statusText: "", json: vi.fn(() => new Promise(() => {})) });
const deferred = () => {
  let resolve;
  return { promise: new Promise((done) => { resolve = done; }), resolve };
};

const FAILURES = [
  ["an HTTP error object", () => reply({ ...STALE, ...RESTORED, error: "denied" }, 500)],
  ["a non-JSON HTTP error", () => malformed(502)],
  ["malformed JSON", () => malformed()],
  ["an empty body", () => empty(200)],
  ["an empty 204", () => empty(204)],
  ["an empty 205", () => empty(205)],
  ["a JSON null body", () => reply(null)],
  ["a network failure", () => new TypeError("offline")],
];

let root, host, staleReplies, restoreReplies, fetchMock;

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  document.documentElement.dataset.ui = "v5";
  staleReplies = [];
  restoreReplies = [];
  fetchMock = vi.fn(async (url) => {
    if (url === "/api/models/alias") return reply({ aliases: {} });
    const queue = url === STALE_URL ? staleReplies : url === RESTORE_URL ? restoreReplies : null;
    if (!queue?.length) throw new Error(`Unexpected request: ${url}`);
    const next = await queue.shift();
    if (next instanceof Error) throw next;
    return next;
  });
  vi.stubGlobal("fetch", fetchMock);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  delete document.documentElement.dataset.ui;
  vi.unstubAllGlobals();
});

const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
async function mount(combo = COMBO) {
  await act(async () => root.render(React.createElement(ComboFormModal, {
    isOpen: true, combo, onClose: () => {}, onSave: () => {}, activeProviders: [],
  })));
  await settle();
}
const ui = () => within(document.body.querySelector("dialog"));
const restoreButton = (model) => ui().getByRole("button", { name: `Restore ${model}` });
const click = async (model) => { await act(async () => fireEvent.click(restoreButton(model))); await settle(); };
const pruned = () => ui().queryAllByRole("button", { name: /^Restore / }).map((button) => button.getAttribute("aria-label").slice("Restore ".length));
const models = () => ui().queryAllByRole("button", { name: /^Remove / }).map((button) => button.getAttribute("aria-label").slice("Remove ".length));
const badges = () => ui().queryAllByText(STALE_STEP_LABEL);
const calls = (url) => fetchMock.mock.calls.filter(([target]) => target === url);

describe("ComboFormModal stale-steps read", () => {
  it("sends a header-free no-store GET and applies stale badges and pruned steps", async () => {
    staleReplies.push(reply(STALE));
    await mount();
    expect(calls(STALE_URL)).toStrictEqual([[STALE_URL, { cache: "no-store" }]]);
    expect(badges()).toHaveLength(1);
    expect(badges()[0].closest("li").textContent).toContain("openai/b");
    expect(pruned()).toEqual(["openai/gone"]);
  });

  it.each(FAILURES)("silently keeps the combo's own lists for %s", async (_label, make) => {
    staleReplies.push(make());
    await mount();
    expect(badges()).toHaveLength(0);
    expect(pruned()).toEqual(["openai/stored"]);
    expect(models()).toEqual(COMBO.models);
    expect(ui().queryByRole("alert")).toBeNull();
  });

  it("does not read the body of a non-OK response", async () => {
    const response = unread(403);
    staleReplies.push(response);
    await mount();
    expect(response.json).not.toHaveBeenCalled();
    expect(pruned()).toEqual(["openai/stored"]);
  });

  it("is not requested for a combo without an id", async () => {
    await mount({ name: "draft", models: [] });
    expect(calls(STALE_URL)).toHaveLength(0);
  });
});

describe("ComboFormModal restore", () => {
  beforeEach(() => { staleReplies.push(reply(STALE)); });

  it("inserts a restored model without re-adding one removed from the draft", async () => {
    restoreReplies.push(reply(RESTORED));
    await mount();
    await act(async () => ui().getByRole("button", { name: "Remove openai/a" }).click());
    await click("openai/gone");
    expect(models()).toEqual(["openai/b", "openai/gone"]);
  });

  it("ignores a stale-steps read that finishes after a successful restore", async () => {
    const pending = deferred();
    staleReplies[0] = pending.promise;
    restoreReplies.push(reply({ combo: { models: ["openai/stored", ...COMBO.models], prunedSteps: [] } }));
    await mount();
    await click("openai/stored");
    await act(async () => pending.resolve(reply(STALE)));
    await settle();
    expect(models()).toEqual(["openai/stored", ...COMBO.models]);
    expect(pruned()).toEqual([]);
    expect(badges()).toEqual([]);
  });

  it("posts the named model as JSON, stays busy until the reply, then applies the combo", async () => {
    const pending = deferred();
    restoreReplies.push(pending.promise);
    await mount();
    await click("openai/gone");
    expect(restoreButton("openai/gone").disabled).toBe(true);
    expect(calls(RESTORE_URL)).toStrictEqual([[RESTORE_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ models: ["openai/gone"] }),
    }]]);

    await act(async () => pending.resolve(reply(RESTORED)));
    await settle();
    expect(models()).toEqual(RESTORED.combo.models);
    expect(pruned()).toEqual([]);
  });

  it.each(FAILURES)("keeps the lists after %s and allows a retry", async (_label, make) => {
    restoreReplies.push(make(), reply(RESTORED));
    await mount();
    await click("openai/gone");
    expect(pruned()).toEqual(["openai/gone"]);
    expect(models()).toEqual(COMBO.models);
    expect(restoreButton("openai/gone").disabled).toBe(false);
    expect(ui().queryByRole("alert")).toBeNull();

    await click("openai/gone");
    expect(calls(RESTORE_URL)).toHaveLength(2);
    expect(models()).toEqual(RESTORED.combo.models);
    expect(pruned()).toEqual([]);
  });
});
