// @vitest-environment happy-dom
// Mounted media-provider kind page over a mocked transport; the page and the shared API client are real.
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const nav = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
// What each button handler returned, so a rejected create stays observable.
const clicks = vi.hoisted(() => []);

vi.mock("next/navigation", () => ({
  useParams: () => ({ kind: "image" }),
  useRouter: () => nav,
  notFound: () => { throw new Error("notFound"); },
}));
vi.mock("next/link", () => ({
  default: ({ children, href, ...props }) => React.createElement("a", { href, ...props }, children),
}));
vi.mock("@/shared/components", () => ({ AddCustomEmbeddingModal: () => null, AddSystemoneCompatibleModal: () => null }));
vi.mock("../../src/shared/ui/components/Button.jsx", () => ({
  default: ({ children, onClick }) => React.createElement("button", {
    type: "button",
    onClick: () => {
      const result = onClick();
      result?.catch?.(() => {});
      clicks.push(result);
    },
  }, children),
}));

import MediaProviderKindPage from "../../src/app/(dashboard)/dashboard/media-providers/[kind]/page.js";

const COMBOS_URL = "/api/combos";
const FALLBACK = "Failed to create combo";
const reply = (body, status = 200) => new Response(JSON.stringify(body), { status });
const raw = (text, status) => new Response(text, { status });

let host, root, fetchMock, createReplies;

beforeEach(async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  // Combos are switched off for every kind (`COMBO_KINDS` is an empty set), which hides the
  // button. Switch "image" on for that one empty set so the real create handler can run.
  const has = Set.prototype.has;
  vi.spyOn(Set.prototype, "has").mockImplementation(function (value) {
    return (this.size === 0 && value === "image") || has.call(this, value);
  });
  nav.push.mockReset();
  clicks.length = 0;
  createReplies = [];
  fetchMock = vi.fn(async (url, init) => {
    if (url === "/api/providers") return reply({ connections: [] });
    if (url !== COMBOS_URL) throw new Error(`Unexpected request: ${url}`);
    if (!init?.method) return reply({ combos: [{ id: "old", name: "image-combo", kind: "image", models: [] }] });
    const next = createReplies.shift();
    if (next instanceof Error) throw next;
    return next;
  });
  vi.stubGlobal("fetch", fetchMock);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(React.createElement(MediaProviderKindPage)));
  await settle();
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
/** Click "Create Combo" and return how the real handler settled. */
async function create() {
  const button = [...host.querySelectorAll("button")].find((node) => node.textContent === "Create Combo");
  await act(async () => button.click());
  await settle();
  const [outcome] = await Promise.allSettled([clicks.at(-1)]);
  return outcome;
}
const writes = () => fetchMock.mock.calls.filter(([, init]) => init?.method);
const alertText = () => host.querySelector('[role="alert"]')?.textContent ?? null;

describe("media provider kind page combo creation", () => {
  it("posts the unchanged request with the next free name and opens the new combo", async () => {
    createReplies.push(reply({ id: "combo-7" }, 201));

    expect((await create()).status).toBe("fulfilled");
    expect(writes()).toEqual([[COMBOS_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "image-combo-1", models: [], kind: "image" }),
    }]]);
    expect(nav.push.mock.calls).toEqual([["/dashboard/media-providers/combo/combo-7"]]);
    expect(alertText()).toBeNull();
  });

  it.each([
    ["the server's message", () => reply({ error: "Combo name already exists" }, 400), "Combo name already exists"],
    ["the fixed label without a message", () => reply({}, 500), FALLBACK],
    ["the fixed label for a non-JSON body", () => raw("<html>", 502), FALLBACK],
    ["the fixed label for an empty body", () => raw("", 500), FALLBACK],
    ["the fixed label for a JSON null body", () => reply(null, 500), FALLBACK],
  ])("shows %s on an HTTP failure and allows a retry", async (_name, response, message) => {
    createReplies.push(response(), reply({ id: "combo-8" }, 201));

    expect((await create()).status).toBe("fulfilled");
    expect(alertText()).toBe(message);
    expect(nav.push).not.toHaveBeenCalled();

    await create();
    expect(writes()).toHaveLength(2);
    expect(nav.push.mock.calls).toEqual([["/dashboard/media-providers/combo/combo-8"]]);
  });

  it.each([
    ["a malformed success body", () => raw("<html>", 200), "SyntaxError"],
    ["an empty success body", () => raw("", 201), "SyntaxError"],
    ["a 204", () => raw(null, 204), "SyntaxError"],
    ["a 205", () => raw(null, 205), "SyntaxError"],
    ["a JSON null success body", () => reply(null, 201), "TypeError"],
    ["a network failure", () => new TypeError("Failed to fetch"), "TypeError"],
    ["an abort", () => new DOMException("The operation was aborted.", "AbortError"), "AbortError"],
  ])("keeps %s a rejection without navigating or relabelling it", async (_name, response, errorName) => {
    createReplies.push(response());

    const outcome = await create();
    expect(outcome.status).toBe("rejected");
    expect(outcome.reason.name).toBe(errorName);
    expect(nav.push).not.toHaveBeenCalled();
    expect(alertText()).toBeNull();
  });
});
