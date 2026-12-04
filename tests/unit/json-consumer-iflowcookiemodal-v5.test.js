// @vitest-environment happy-dom
/**
 * V5 JSON consumer regression for the iFlow cookie dialog (#2305).
 *
 * Mounts the real dialog over the real shared JSON client; only `fetch` is a
 * synthetic stand-in. Every assertion except the shared-client one describes
 * behaviour the dialog already had with its raw `fetch` + `res.json()` call.
 */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import IFlowCookieModal from "@/shared/components/IFlowCookieModal";
import api from "@/shared/utils/api";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const URL_PATH = "/api/oauth/iflow/cookie";
const REQUEST = {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ cookie: "BXAuth=synthetic;" }),
};
const SUCCESS_TEXT = "Authentication successful!";

let host;
let root;
let fetchMock;
let onSuccess;
let onClose;

/** Real Response objects, so empty and malformed bodies fail the way they do in a browser. */
const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
const raw = (body, status) => new Response(body, { status });

const textarea = () => document.querySelector("textarea");
const button = (label) => [...document.querySelectorAll("button")].find((node) => node.textContent.includes(label));
const alertText = () => document.querySelector('[role="alert"]')?.textContent.trim() ?? null;
const succeeded = () => document.body.textContent.includes(SUCCESS_TEXT);

async function type(value) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(textarea(), value);
    textarea().dispatchEvent(new Event("input", { bubbles: true }));
  });
}

/** Clicks, then lets the response body and the state updates behind it settle. */
async function click(label) {
  await act(async () => {
    button(label).click();
    await new Promise((resolve) => setImmediate(resolve));
  });
}

async function submit(cookie = "  BXAuth=synthetic;  ") {
  await type(cookie);
  await click("Authenticate");
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  vi.spyOn(HTMLDialogElement.prototype, "showModal").mockImplementation(function () { this.setAttribute("open", ""); });
  vi.spyOn(HTMLDialogElement.prototype, "close").mockImplementation(function () { this.removeAttribute("open"); });
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  onSuccess = vi.fn();
  onClose = vi.fn();
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () => root.render(React.createElement(IFlowCookieModal, { isOpen: true, onSuccess, onClose })));
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("IFlowCookieModal JSON transport", () => {
  it("sends the same request through the shared client", async () => {
    const post = vi.spyOn(api, "post");
    fetchMock.mockResolvedValue(json({ success: true }));
    await submit();

    expect(post).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls).toEqual([[URL_PATH, REQUEST]]);
  });

  it("sends nothing for a blank cookie", async () => {
    await submit("   ");

    expect(fetchMock).not.toHaveBeenCalled();
    expect(alertText()).toBe("Please paste your cookie");
  });

  it("locks the form while pending, then reports success once the timer elapses", async () => {
    let respond;
    fetchMock.mockReturnValue(new Promise((resolve) => { respond = resolve; }));
    await submit();

    expect(textarea().disabled).toBe(true);
    expect(button("Cancel").disabled).toBe(true);
    expect(succeeded()).toBe(false);

    await act(async () => {
      respond(json({ success: true }));
      await new Promise((resolve) => setImmediate(resolve));
    });
    expect(succeeded()).toBe(true);

    await act(async () => { vi.advanceTimersByTime(1499); });
    expect(onSuccess).not.toHaveBeenCalled();
    await act(async () => { vi.advanceTimersByTime(1); });
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("accepts a successful JSON null reply", async () => {
    fetchMock.mockResolvedValue(json(null));
    await submit();

    expect(succeeded()).toBe(true);
  });

  it.each([
    ["the server's reason", () => json({ error: "Cookie is expired" }, 400), "Cookie is expired"],
    ["the fixed label without a reason", () => json({ detail: "ignored" }, 401), "Authentication failed"],
    ["the fixed label for an empty reason", () => json({ error: "" }, 500), "Authentication failed"],
    ["the property-read error for a null body", () => json(null, 500), /Cannot read properties of null.*error/],
    ["the parse error over a rejected non-JSON body", () => raw("<html>", 502), /Unexpected token|not valid JSON/],
    ["the parse error for a malformed success body", () => raw("<html>", 200), /Unexpected token|not valid JSON/],
    ["the parse error for an empty success body", () => raw("", 200), /Unexpected end of JSON/],
    ["the parse error for a 204 reply", () => raw(null, 204), /Unexpected end of JSON/],
    ["the parse error for a 205 reply", () => raw(null, 205), /Unexpected end of JSON/],
  ])("shows %s and unlocks the form", async (_name, response, expected) => {
    fetchMock.mockResolvedValue(response());
    await submit();
    await act(async () => { vi.runAllTimers(); });

    if (expected instanceof RegExp) expect(alertText()).toMatch(expected);
    else expect(alertText()).toBe(expected);
    expect(succeeded()).toBe(false);
    expect(onSuccess).not.toHaveBeenCalled();
    expect(textarea().disabled).toBe(false);
    expect(button("Cancel").disabled).toBe(false);
  });

  it.each([
    ["a network failure", new TypeError("Failed to fetch")],
    ["an abort", new DOMException("The operation was aborted.", "AbortError")],
  ])("keeps the message of %s and never reports success", async (_name, failure) => {
    fetchMock.mockRejectedValue(failure);
    await submit();
    await act(async () => { vi.runAllTimers(); });

    expect(alertText()).toBe(failure.message);
    expect(succeeded()).toBe(false);
    expect(onSuccess).not.toHaveBeenCalled();
    expect(textarea().disabled).toBe(false);
  });

  it("clears the previous error and retries with the same request", async () => {
    fetchMock.mockResolvedValueOnce(json({ error: "Cookie is expired" }, 400)).mockResolvedValueOnce(json({ success: true }));
    await submit();
    expect(alertText()).toBe("Cookie is expired");

    await click("Authenticate");

    expect(fetchMock.mock.calls).toEqual([[URL_PATH, REQUEST], [URL_PATH, REQUEST]]);
    expect(alertText()).toBe(null);
    expect(succeeded()).toBe(true);
  });
});
