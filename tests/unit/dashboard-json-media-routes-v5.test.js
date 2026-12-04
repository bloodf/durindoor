// @vitest-environment happy-dom
/**
 * Media routes page on the shared JSON client (#2305), driven through the mounted page with only
 * `fetch` mocked. Covers the request shapes, the fixed "Load failed" / "Save failed" labels, the
 * difference between an unreadable body and a JSON `null` one, retry, busy state and the unmount fence.
 */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import MediaRoutesPage from "@/app/(dashboard)/dashboard/media-routes/page.js";

const ENDPOINT = "/api/media-providers/routes";
const READ = [ENDPOINT, { cache: "no-store" }];
const write = (models) => [ENDPOINT, {
  method: "PUT",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ kind: "image", models }),
}];

/** `json()` parses the raw text, so empty and malformed bodies reject like a real Response. */
const reply = (status, text) => ({
  ok: status >= 200 && status < 300,
  status,
  statusText: `status ${status}`,
  json: vi.fn(async () => JSON.parse(text)),
});
const json = (status, body) => reply(status, JSON.stringify(body));
const thrownBy = (fn) => {
  try { fn(); } catch (error) { return error.message; }
  throw new Error("expected a throw");
};
/** The engine's own message for reading a property of a JSON `null` body. */
const nullRead = (property) => thrownBy(() => null[property]);
const deferred = () => {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
};

const SAVED = ["openai/gpt-image-1", "openai/dall-e-3"];
const automaticRoute = {
  id: "image",
  label: "Image generation",
  endpoint: "/v1/images/generations",
  saved: [],
  candidates: SAVED.map((id) => ({ id, name: id })),
  effective: SAVED,
  endpoints: [],
};
const customRoute = { ...automaticRoute, saved: SAVED };
const trimmedRoute = { ...automaticRoute, saved: [SAVED[0]], effective: [SAVED[0]] };

let host;
let root;
let fetchMock;

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  document.documentElement.dataset.ui = "v5";
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  act(() => root?.unmount());
  host.remove();
  delete document.documentElement.dataset.ui;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)); });
const mount = async () => {
  await act(async () => root.render(React.createElement(MediaRoutesPage)));
  await settle();
};
const click = async (node) => {
  expect(node).toBeTruthy();
  await act(async () => node.click());
  await settle();
};
const button = (label) => [...host.querySelectorAll("button")].find((node) => node.textContent.includes(label));
const alertText = () => host.querySelector('[role="alert"] p')?.textContent ?? host.querySelector('[role="alert"]')?.textContent;
const skeleton = () => host.querySelector('[aria-label="Loading card"]');

describe("media routes load", () => {
  it("reads the snapshot with a bare same-origin GET", async () => {
    fetchMock.mockResolvedValue(json(200, { routes: [automaticRoute] }));
    await mount();

    expect(fetchMock.mock.calls).toEqual([READ]);
    expect(skeleton()).toBeNull();
    expect(button("Customize")).toBeTruthy();
  });

  it.each([
    ["malformed", 200, "<html>"],
    ["empty", 200, ""],
    ["204", 204, ""],
    ["205", 205, ""],
  ])("shows no routes and no error for a %s success body", async (_name, status, text) => {
    fetchMock.mockResolvedValue(reply(status, text));
    await mount();

    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(skeleton()).toBeNull();
    expect(button("Customize")).toBeUndefined();
  });

  it.each([
    ["JSON null success body", reply(200, "null"), nullRead("routes")],
    ["JSON null error body", reply(500, "null"), nullRead("error")],
    ["server error message", json(503, { error: "Routes service unavailable" }), "Routes service unavailable"],
    ["error without a message", json(500, {}), "Load failed (500)"],
    ["unreadable error body", reply(502, "<html>"), "Load failed (502)"],
  ])("reports a %s", async (_name, response, message) => {
    fetchMock.mockResolvedValue(response);
    await mount();

    expect(alertText()).toBe(message);
    expect(skeleton()).toBeNull();
  });

  it.each([
    ["network failure", new TypeError("Failed to fetch")],
    ["abort", new DOMException("The operation was aborted.", "AbortError")],
  ])("passes a %s through unchanged", async (_name, rejection) => {
    fetchMock.mockRejectedValue(rejection);
    await mount();

    expect(alertText()).toBe(rejection.message);
    expect(button("Customize")).toBeUndefined();
  });

  it("retries with the same request and shows the skeleton while in flight", async () => {
    fetchMock.mockResolvedValueOnce(json(503, {}));
    await mount();
    const pending = deferred();
    fetchMock.mockReturnValueOnce(pending.promise);

    await click(button("Retry"));
    expect(skeleton()).not.toBeNull();
    expect(host.querySelector('[role="alert"]')).toBeNull();

    pending.resolve(json(200, { routes: [automaticRoute] }));
    await settle();
    expect(skeleton()).toBeNull();
    expect(button("Customize")).toBeTruthy();
    expect(fetchMock.mock.calls).toEqual([READ, READ]);
  });

  it("drops a response that arrives after unmount", async () => {
    const pending = deferred();
    fetchMock.mockReturnValueOnce(pending.promise);
    const errors = vi.spyOn(console, "error");
    await mount();
    act(() => root.unmount());
    root = null;

    const late = json(200, { routes: [automaticRoute] });
    pending.resolve(late);
    await settle();

    expect(late.json).toHaveBeenCalledTimes(1);
    expect(host.innerHTML).toBe("");
    expect(errors).not.toHaveBeenCalled();
  });
});

describe("media routes save", () => {
  /** Mount a saved order and drop its fallback, which leaves a dirty draft to save. */
  const mountDirty = async () => {
    fetchMock.mockResolvedValueOnce(json(200, { routes: [customRoute] }));
    await mount();
    await click(host.querySelector(`[aria-label="Remove ${SAVED[1]}"]`));
    expect(button("Save").disabled).toBe(false);
  };

  it("sends the route order and stays busy until the write settles", async () => {
    await mountDirty();
    const pending = deferred();
    fetchMock.mockReturnValueOnce(pending.promise);

    await click(button("Save"));
    expect(fetchMock.mock.calls.at(-1)).toEqual(write([SAVED[0]]));
    expect(button("Save").getAttribute("aria-busy")).toBe("true");
    expect(button("Save").disabled).toBe(true);

    pending.resolve(json(200, { route: trimmedRoute }));
    await settle();
    expect(button("Save").getAttribute("aria-busy")).toBeNull();
    expect(button("Discard")).toBeUndefined();
    expect(host.querySelector('[role="alert"]')).toBeNull();
  });

  it("resets to automatic order with an empty model list", async () => {
    fetchMock.mockResolvedValueOnce(json(200, { routes: [customRoute] }));
    await mount();
    fetchMock.mockResolvedValueOnce(json(200, { route: automaticRoute }));

    await click(button("Use automatic order"));

    expect(fetchMock.mock.calls.at(-1)).toEqual(write([]));
    expect(button("Customize")).toBeTruthy();
    expect(button("Use automatic order")).toBeUndefined();
  });

  it.each([
    ["server error message", json(409, { error: "Route is locked" }), "Route is locked"],
    ["error without a message", json(500, {}), "Save failed (500)"],
    ["unreadable error body", reply(502, "<html>"), "Save failed (502)"],
    ["empty error body", reply(500, ""), "Save failed (500)"],
    ["JSON null error body", reply(500, "null"), nullRead("error")],
    ["JSON null success body", reply(200, "null"), nullRead("route")],
  ])("keeps the draft after a %s", async (_name, response, message) => {
    await mountDirty();
    fetchMock.mockResolvedValueOnce(response);

    await click(button("Save"));

    expect(alertText()).toBe(message);
    expect(button("Save").disabled).toBe(false);
    expect(button("Discard")).toBeTruthy();
    expect(host.querySelector(`[aria-label="Remove ${SAVED[1]}"]`)).toBeNull();
  });

  /**
   * An unreadable success body reads as `{}`, so `onSaved` receives `undefined` exactly as the
   * original `res.json().catch(() => ({}))` flow did. Replacing the route with it fails while the
   * page renders: no card error, and the uncaught render error (rethrown by `act`) unmounts the root.
   */
  it.each([
    ["malformed", 200, "<html>"],
    ["empty", 200, ""],
    ["204", 204, ""],
    ["205", 205, ""],
  ])("hands the page an undefined route for a %s success body", async (_name, status, text) => {
    await mountDirty();
    const response = reply(status, text);
    fetchMock.mockResolvedValueOnce(response);

    const crash = await click(button("Save")).then(() => null, (error) => error);

    expect(response.json).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls.at(-1)).toEqual(write([SAVED[0]]));
    expect(crash).toBeInstanceOf(TypeError);
    expect(crash.message).toBe(thrownBy(() => undefined.id));
    expect(host.innerHTML).toBe("");
  });

  it("reports a JSON null body on either status in the card and never replaces the route", async () => {
    await mountDirty();

    for (const [status, property] of [[200, "route"], [500, "error"]]) {
      const pending = deferred();
      fetchMock.mockReturnValueOnce(pending.promise);
      await click(button("Save"));
      // Loading starts and the previous error clears before the reply arrives.
      expect(button("Save").getAttribute("aria-busy")).toBe("true");
      expect(host.querySelector('[role="alert"]')).toBeNull();

      pending.resolve(reply(status, "null"));
      await settle();
      expect(alertText()).toBe(nullRead(property));
      expect(button("Save").getAttribute("aria-busy")).toBeNull();
      expect(button("Discard")).toBeTruthy();
      expect(host.querySelector(`[aria-label="Remove ${SAVED[1]}"]`)).toBeNull();
    }
  });

  it("clears a prior error, replaces the route, then stops loading on success", async () => {
    await mountDirty();
    fetchMock.mockResolvedValueOnce(reply(500, "null"));
    await click(button("Save"));
    expect(alertText()).toBe(nullRead("error"));

    const pending = deferred();
    fetchMock.mockReturnValueOnce(pending.promise);
    await click(button("Save"));
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(button("Save").getAttribute("aria-busy")).toBe("true");
    expect(button("Discard")).toBeTruthy();

    pending.resolve(json(200, { route: trimmedRoute }));
    await settle();
    // The remounted card holds the saved order, so it is clean, idle and error-free.
    expect(button("Discard")).toBeUndefined();
    expect(button("Save").disabled).toBe(true);
    expect(button("Save").getAttribute("aria-busy")).toBeNull();
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(host.querySelector(`[aria-label="Remove ${SAVED[0]}"]`)).toBeTruthy();
  });

  it("clears the error and saves on a second attempt after a network failure", async () => {
    await mountDirty();
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await click(button("Save"));
    expect(alertText()).toBe("Failed to fetch");

    fetchMock.mockResolvedValueOnce(json(200, { route: trimmedRoute }));
    await click(button("Save"));

    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(button("Discard")).toBeUndefined();
    expect(fetchMock.mock.calls.at(-1)).toEqual(write([SAVED[0]]));
  });
});
