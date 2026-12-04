// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { within } from "@testing-library/dom";
import ImportTokenModal from "@/shared/components/ImportTokenModal.js";
import api from "@/shared/utils/api.js";

/** Mounted ImportTokenModal over an inert fetch: the token import's JSON transport contract. */

const fixtureToken = "inert-json-consumer-fixture";
const failureCopy = "Import failed. Please try again.";
let root;
let host;
let fetchMock;
let onSuccess;
let onClose;

const dialog = () => document.body.querySelector("dialog");
const input = () => dialog().querySelector("input");
const button = (label) => within(dialog()).getByRole("button", { name: label, exact: true });
const alertText = () => dialog().querySelector('[role="alert"]')?.textContent ?? null;
const reply = (body, status = 200) => () => Promise.resolve(new Response(body, { status }));

const type = (value) => act(async () => {
  Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(input(), value);
  input().dispatchEvent(new Event("input", { bubbles: true }));
});
const connect = () => act(async () => button("Connect").click());

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(HTMLDialogElement.prototype, "showModal").mockImplementation(function () {
    this.setAttribute("open", "");
  });
  vi.spyOn(HTMLDialogElement.prototype, "close").mockImplementation(function () {
    this.removeAttribute("open");
  });
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  onSuccess = vi.fn();
  onClose = vi.fn();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(React.createElement(ImportTokenModal, {
    isOpen: true, provider: "fixture", providerInfo: { name: "Fixture" }, onSuccess, onClose,
  })));
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("ImportTokenModal JSON import", () => {
  it("sends the trimmed token once through the shared client with the same request", async () => {
    const post = vi.spyOn(api, "post");
    fetchMock.mockImplementation(reply('{"success":true}'));
    await type(`  ${fixtureToken}  `);
    await connect();

    expect(post).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls).toStrictEqual([["/api/oauth/fixture/import-token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ accessToken: fixtureToken }),
    }]]);
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(input().value).toBe("");
    expect(alertText()).toBeNull();
  });

  it.each(["null", "{}", '{"error":"ignored on success"}'])("accepts a successful JSON body %s", async (body) => {
    fetchMock.mockImplementation(reply(body));
    await type(fixtureToken);
    await connect();

    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(alertText()).toBeNull();
  });

  const echo = JSON.stringify({ error: `Rejected ${fixtureToken}` });
  it.each([
    ["malformed 200", reply(`<html>${fixtureToken}</html>`)],
    ["empty 200", reply("")],
    ["empty 204", reply(null, 204)],
    ["empty 205", reply(null, 205)],
    ["JSON 400", reply(echo, 400)],
    ["non-JSON 502", reply(`bad gateway ${fixtureToken}`, 502)],
    ["null 500", reply("null", 500)],
    ["network", () => Promise.reject(new TypeError(`offline ${fixtureToken}`))],
    ["aborted fetch", () => Promise.reject(new DOMException("aborted", "AbortError"))],
    ["aborted body", () => Promise.resolve({
      ok: true, status: 200, json: () => Promise.reject(new DOMException("aborted", "AbortError")),
    })],
  ])("keeps the token for retry and hides remote text after %s", async (_label, outcome) => {
    fetchMock.mockImplementationOnce(outcome);
    await type(fixtureToken);
    await connect();

    expect(alertText()).toBe(failureCopy);
    expect(dialog().textContent).not.toContain(fixtureToken);
    expect(input().value).toBe(fixtureToken);
    expect(button("Connect").disabled).toBe(false);
    expect(onSuccess).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();

    fetchMock.mockImplementationOnce(reply("{}"));
    await connect();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(alertText()).toBeNull();
  });

  it("stays loading until the body is read and ignores a second click", async () => {
    let finishBody;
    fetchMock.mockResolvedValue({
      ok: true, status: 200, json: () => new Promise((resolve) => { finishBody = resolve; }),
    });
    await type(fixtureToken);
    await connect();
    const pending = button("Connect");
    expect(pending.disabled).toBe(true);
    await act(async () => pending.click());
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(onSuccess).not.toHaveBeenCalled();

    await act(async () => finishBody({}));
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
