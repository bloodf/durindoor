// @vitest-environment happy-dom
/**
 * Media combo detail page: save and delete run through the shared JSON client,
 * so an accepted write resolves at the response headers and a success whose
 * body never finishes still saves or leaves. A refusal shows the parsed body's
 * error field and falls back to the generic message when that body is malformed
 * or null; a transport failure keeps its own message. The load and test-run
 * flows stay on raw fetch too; their parse order and binary branch are pinned
 * here.
 *
 * The api module is deliberately NOT mocked: the synthetic fetch below is the
 * only seam, so every assertion here describes what the real shared client puts
 * on the wire and in the error it throws.
 */
import React, { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({
  useParams: () => ({ id: "combo-1" }),
  useRouter: () => ({ push }),
  notFound: () => "combo not found",
}));
vi.mock("@/shared/components", () => ({
  ModelSelectModal: ({ onSelect }) => createElement("button", { type: "button", onClick: () => onSelect("acme/new") }, "Pick model"),
}));
import ComboDetailPage from "../../src/app/(dashboard)/dashboard/media-providers/combo/[id]/page.js";
import api from "@/shared/utils/api.js";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const URL_COMBO = "/api/combos/combo-1";
const COMBO = { id: "combo-1", name: "search-combo", kind: "webSearch", models: ["openai/gpt-4o", "tavily/search"] };
// The client's own HTTP fallback message, which the page must not surface for a refusal.
const CLIENT_FALLBACK = "Server Said No";
// The options the page hands to the shared client for a save.
const SAVE_OPTIONS = { skipSuccessBody: true, parseEmptyJson: true, jsonParseFallback: {} };
// The options the page hands to the shared client for a delete.
const DELETE_OPTIONS = { defaultHeaders: false, skipSuccessBody: true, parseEmptyJson: true, jsonParseFallback: {} };

/** The part of a Response the page may consume; `text` is parsed like a real body. */
const reply = (status, text, contentType = "application/json") => ({
  ok: status >= 200 && status < 300,
  status,
  statusText: CLIENT_FALLBACK,
  headers: new Headers({ "content-type": contentType }),
  json: () => Promise.resolve().then(() => JSON.parse(text)),
  blob: () => Promise.resolve(new Blob([text], { type: contentType })),
});
const json = (status, body) => reply(status, JSON.stringify(body));
/** A response whose status arrives but whose body never finishes streaming. */
const hanging = (status) => ({
  ...reply(status, ""),
  json: vi.fn(() => new Promise(() => {})),
  text: vi.fn(() => new Promise(() => {})),
});

let host;
let root;
let reads;
let write;
let fetchMock;

beforeEach(() => {
  push.mockReset();
  reads = {
    [URL_COMBO]: () => json(200, COMBO),
    "/api/settings": () => json(200, { comboStrategies: {} }),
    "/api/usage/logs": () => json(200, ["search-combo ok"]),
    "/api/providers": () => json(200, { connections: [] }),
    "/api/models/alias": () => json(200, { aliases: {} }),
  };
  write = vi.fn(async () => json(200, COMBO));
  fetchMock = vi.fn(async (url, options) => {
    if (options?.method) return write(url, options);
    return reads[url]();
  });
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(HTMLDialogElement.prototype, "showModal").mockImplementation(function shim() { this.setAttribute("open", ""); });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
const mount = async () => {
  await act(async () => root.render(React.createElement(ComboDetailPage)));
  await settle();
};
const buttons = (scope = host) => [...scope.querySelectorAll("button")];
const button = (name) => buttons().find((el) => el.getAttribute("aria-label") === name || el.textContent.includes(name));
const click = async (el) => {
  expect(el).toBeTruthy();
  await act(async () => el.click());
  await settle();
};
const alerts = () => [...host.querySelectorAll('[role="alert"]')].map((el) => el.textContent);
const comboReads = () => fetchMock.mock.calls.filter(([url, options]) => url === URL_COMBO && !options?.method);
const rename = async (value) => {
  const input = host.querySelector("input");
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => { input.dispatchEvent(new FocusEvent("focusout", { bubbles: true })); });
  expect(write).not.toHaveBeenCalled();
  await click(button("Save name"));
};

/** `[label, response factory or rejection, text the page must show]` for a failing write. */
const failures = (fallback) => [
  ["HTTP error with its own message", () => json(409, { error: "Combo is in use" }), "Combo is in use"],
  ["HTTP error without a message", () => json(500, {}), fallback],
  ["HTTP error with a malformed body", () => reply(502, "<html>"), fallback],
  ["HTTP error with an empty body", () => reply(500, ""), fallback],
  ["HTTP error with a JSON null body", () => reply(500, "null"), fallback],
  ["network failure", () => Promise.reject(new TypeError("Failed to fetch")), "Failed to fetch"],
  ["network failure without a message", () => Promise.reject(new Error("")), fallback],
  ["abort", () => Promise.reject(new DOMException("The operation was aborted.", "AbortError")), "The operation was aborted."],
];

/** A write succeeds on status alone, whatever its body holds. */
const successes = [
  ["JSON body", () => json(200, { success: true })],
  ["JSON null body", () => reply(200, "null")],
  ["malformed body", () => reply(200, "<html>")],
  ["empty 204", () => reply(204, "")],
  ["empty 205", () => reply(205, "")],
];

describe("saving the combo", () => {
  it("keeps the confirmed order after a failed move and retries the same change", async () => {
    await mount();
    write.mockImplementationOnce(() => json(409, { error: "Busy" }));
    await click(button("Move down"));
    expect(alerts()).toEqual(["Busy"]);
    await click(button("Move down"));
    expect(write.mock.calls.map(([, options]) => JSON.parse(options.body).models))
      .toEqual([[...COMBO.models].reverse(), [...COMBO.models].reverse()]);
  });

  it("leaves round robin unchanged after a failed settings read", async () => {
    await mount();
    reads["/api/settings"] = () => json(503, {});
    await click(button("Round Robin"));
    expect(write).not.toHaveBeenCalled();
    expect(button("Round Robin").getAttribute("aria-checked")).toBe("false");
    expect(alerts()).toEqual(["Could not update round robin. Try again."]);
  });

  it("sends the same PUT request", async () => {
    await mount();
    await click(button("Pick model"));
    expect(write.mock.calls).toEqual([[URL_COMBO, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ models: [...COMBO.models, "acme/new"] }),
    }]]);
    expect(alerts()).toEqual([]);
  });

  it("sends the request the shared client builds for the same options", async () => {
    await mount();
    await click(button("Pick model"));

    // A direct call through the same shared client must put the identical request on the wire.
    write.mockImplementationOnce(() => json(200, { success: true }));
    await api.put(URL_COMBO, { models: [...COMBO.models, "acme/new"] }, SAVE_OPTIONS);

    expect(write.mock.calls[0]).toEqual(write.mock.calls[1]);
  });

  it.each(failures("Failed to save"))("reports a %s and clears it on the next save", async (_name, respond, message) => {
    await mount();
    write.mockImplementationOnce(respond);
    await click(button("Move down"));
    expect(alerts()).toEqual([message]);

    await click(button("Move down"));
    expect(alerts()).toEqual([]);
    expect(write).toHaveBeenCalledTimes(2);
  });

  it("parses the body only when the save fails", async () => {
    await mount();
    const failed = json(409, { error: "Combo is in use" });
    const parse = vi.spyOn(failed, "json");
    write.mockImplementationOnce(() => failed);
    await click(button("Move down"));

    expect(parse).toHaveBeenCalledTimes(1);
    expect(alerts()).toEqual(["Combo is in use"]);
  });

  it("reports a refusal from the parsed body, never from the client's own status message", async () => {
    await mount();
    // The shared client answers a malformed refusal body with its own status
    // message; the page reads the parsed body, so the generic message shows.
    write.mockImplementationOnce(() => reply(502, "<html>"));
    await click(button("Move down"));

    expect(alerts()).toEqual(["Failed to save"]);
    expect(alerts()).not.toContain(CLIENT_FALLBACK);
  });

  it.each(successes)("reloads after a rename answered with a %s", async (_name, respond) => {
    await mount();
    write.mockImplementationOnce(respond);
    await rename("renamed");
    expect(write.mock.calls[0][1].body).toBe(JSON.stringify({ name: "renamed" }));
    expect(comboReads()).toHaveLength(2);
    expect(alerts()).toEqual([]);
  });

  it("succeeds on the status line alone while the body never finishes", async () => {
    await mount();
    write.mockImplementationOnce(() => json(409, { error: "Combo is in use" }));
    await click(button("Move down"));
    expect(alerts()).toEqual(["Combo is in use"]);

    const response = hanging(200);
    write.mockImplementationOnce(() => response);
    await click(button("Move down"));
    expect(alerts()).toEqual([]);
    expect(response.json).not.toHaveBeenCalled();
    expect(response.text).not.toHaveBeenCalled();

    // The order controls stay usable and keep writing.
    await click(buttons().find((el) => el.getAttribute("aria-label") === "Move up" && !el.disabled));
    expect(write).toHaveBeenCalledTimes(3);
    expect(alerts()).toEqual([]);
  });

  it("skips the success body even when the server sends one", async () => {
    await mount();
    const response = json(200, { success: true });
    const parse = vi.spyOn(response, "json");
    write.mockImplementationOnce(() => response);
    await click(button("Move down"));

    // skipSuccessBody resolves at the headers, so an accepted save never reads the body.
    expect(parse).not.toHaveBeenCalled();
    expect(alerts()).toEqual([]);
  });

  it("reloads after a rename answered with a body that never finishes", async () => {
    await mount();
    const response = hanging(200);
    write.mockImplementationOnce(() => response);
    await rename("renamed");
    expect(response.json).not.toHaveBeenCalled();
    expect(comboReads()).toHaveLength(2);
    expect(alerts()).toEqual([]);
  });

  it("does not reload after a rejected rename", async () => {
    await mount();
    write.mockImplementationOnce(() => json(409, { error: "Name taken" }));
    await rename("renamed");
    expect(alerts()).toEqual(["Name taken"]);
    expect(comboReads()).toHaveLength(1);
  });
});

describe("deleting the combo", () => {
  const confirmDelete = async () => {
    await click(button("Delete"));
    await click(buttons(document.querySelector("dialog")).find((el) => el.textContent.trim() === "Delete"));
  };

  it("sends a bare DELETE and leaves only once the server answers", async () => {
    await mount();
    let answer;
    write.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
    await confirmDelete();
    expect(write.mock.calls).toEqual([[URL_COMBO, { method: "DELETE" }]]);
    expect(push).not.toHaveBeenCalled();

    await act(async () => answer(json(200, { success: true })));
    await settle();
    expect(push.mock.calls).toEqual([["/dashboard/media-providers/web"]]);
    expect(alerts()).toEqual([]);
  });

  it("sends the request the shared client builds for the same options", async () => {
    await mount();
    await confirmDelete();

    // A direct call through the same shared client must put the identical request
    // on the wire: defaultHeaders:false keeps the delete bare.
    write.mockImplementationOnce(() => json(200, { success: true }));
    await api.del(URL_COMBO, DELETE_OPTIONS);

    expect(write.mock.calls[0]).toEqual(write.mock.calls[1]);
  });

  it.each(successes)("leaves after a %s", async (_name, respond) => {
    await mount();
    write.mockImplementationOnce(respond);
    await confirmDelete();
    expect(push.mock.calls).toEqual([["/dashboard/media-providers/web"]]);
    expect(alerts()).toEqual([]);
  });

  it("leaves on the status line alone while the body never finishes", async () => {
    await mount();
    const response = hanging(200);
    write.mockImplementationOnce(() => response);
    await confirmDelete();
    expect(push.mock.calls).toEqual([["/dashboard/media-providers/web"]]);
    expect(response.json).not.toHaveBeenCalled();
    expect(response.text).not.toHaveBeenCalled();
    expect(alerts()).toEqual([]);
    expect(document.querySelector("dialog[open]")).toBeNull();
  });

  it("parses the body only when the delete fails", async () => {
    await mount();
    const failed = json(409, { error: "Combo is in use" });
    const parse = vi.spyOn(failed, "json");
    write.mockImplementationOnce(() => failed);
    await confirmDelete();
    expect(parse).toHaveBeenCalledTimes(1);
    expect(alerts()).toEqual(["Combo is in use"]);
    expect(push).not.toHaveBeenCalled();
  });

  it("skips the success body even when the server sends one", async () => {
    await mount();
    const response = json(200, { success: true });
    const parse = vi.spyOn(response, "json");
    write.mockImplementationOnce(() => response);
    await confirmDelete();

    // skipSuccessBody resolves at the headers, so an accepted delete never reads the body.
    expect(parse).not.toHaveBeenCalled();
    expect(push.mock.calls).toEqual([["/dashboard/media-providers/web"]]);
    expect(alerts()).toEqual([]);
  });

  it("reports a refusal from the parsed body, never from the client's own status message", async () => {
    await mount();
    // The shared client answers a malformed refusal body with its own status
    // message; the page reads the parsed body, so the generic message shows.
    write.mockImplementationOnce(() => reply(502, "<html>"));
    await confirmDelete();

    expect(alerts()).toEqual(["Failed to delete combo"]);
    expect(alerts()).not.toContain(CLIENT_FALLBACK);
    expect(push).not.toHaveBeenCalled();
  });

  it.each(failures("Failed to delete combo"))("stays after a %s and can retry", async (_name, respond, message) => {
    await mount();
    write.mockImplementationOnce(respond);
    await confirmDelete();
    expect(alerts()).toEqual([message]);
    expect(push).not.toHaveBeenCalled();
    expect(document.querySelector("dialog[open]")).toBeNull();

    await confirmDelete();
    expect(alerts()).toEqual([]);
    expect(push).toHaveBeenCalledTimes(1);
  });
});

describe("flows that stay on raw fetch", () => {
  it("keeps the loaded combo when a later log body is malformed", async () => {
    reads["/api/usage/logs"] = () => reply(200, "<html>");
    await mount();
    expect(host.textContent).toContain("search-combo");
    expect(host.textContent).toContain("No usage yet.");
  });

  it("shows not found for an HTTP failure on the combo, without parsing its body", async () => {
    const response = reply(404, "<html>");
    const parse = vi.spyOn(response, "json");
    reads[URL_COMBO] = () => response;
    await mount();
    expect(host.textContent).toBe("combo not found");
    expect(parse).not.toHaveBeenCalled();
  });

  it("reads a binary test result as a blob", async () => {
    const createUrl = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:result");
    await mount();
    const response = reply(200, "bytes", "image/png");
    const parse = vi.spyOn(response, "json");
    write.mockImplementationOnce(() => response);
    await click(button("Run"));
    expect(createUrl).toHaveBeenCalledTimes(1);
    expect(parse).not.toHaveBeenCalled();
    const preview = host.querySelector('img[alt="Generated"]');
    expect(preview.getAttribute("src")).toBe("blob:result");
    expect(preview.hasAttribute("srcset")).toBe(false);
    expect(button("Run").disabled).toBe(false);
    expect(write).toHaveBeenCalledTimes(1);
  });

  it("allows an explicit retry after a refused preview", async () => {
    await mount();
    write.mockResolvedValueOnce(json(403, { error: "refused" }));
    await click(button("Run"));
    expect(write).toHaveBeenCalledTimes(1);
    expect(button("Run").disabled).toBe(false);
    await click(button("Run"));
    expect(write).toHaveBeenCalledTimes(2);
  });
});
