// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { within } from "@testing-library/dom";
import api from "@/shared/utils/api.js";
import { EmbeddingExampleCard } from "@/app/(dashboard)/dashboard/media-providers/[kind]/[id]/components/EmbeddingExampleCard.js";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const TUNNEL = "https://synthetic-tunnel.example";
const BODY = JSON.stringify({ publicUrl: TUNNEL });

/** The part of a Response the card may consume; `text` is parsed like a real body. */
const reply = (status, text) => ({
  ok: status >= 200 && status < 300,
  status,
  statusText: "Synthetic",
  json: vi.fn(() => Promise.resolve().then(() => JSON.parse(text))),
});

let host;
let root;
let fetchMock;
let view;

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  view = within(host);
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const render = (providerId = "openai") =>
  act(async () => root.render(React.createElement(EmbeddingExampleCard, { providerId })));
const endpoint = () => view.getByRole("textbox", { name: "Endpoint" }).value;
const tunnelToggle = () => view.queryByRole("button", { name: /Local$|Tunnel$/ });

const expectTunnelApplied = async () => {
  expect(endpoint()).toBe(window.location.origin);
  await act(async () => tunnelToggle().click());
  expect(endpoint()).toBe(TUNNEL);
};
const expectLocalOnly = () => {
  expect(tunnelToggle()).toBeNull();
  expect(endpoint()).toBe(window.location.origin);
  expect(view.queryByRole("alert")).toBeNull();
};

describe("embedding example tunnel status read", () => {
  it("reads once through the shared client as a bare GET, across provider changes", async () => {
    const get = vi.spyOn(api, "get");
    fetchMock.mockResolvedValueOnce(reply(200, BODY));
    await render();
    await render("gemini");
    expect(get.mock.calls).toEqual([["/api/tunnel/status", { defaultHeaders: false, strictJson: true, parseEmptyJson: true }]]);
    expect(fetchMock.mock.calls).toEqual([["/api/tunnel/status"]]);
    await expectTunnelApplied();
  });

  it.each([401, 500, 204, 205])("applies a parsed body on status %i like a success", async (status) => {
    const response = reply(status, BODY);
    fetchMock.mockResolvedValueOnce(response);
    await render();
    expect(response.json).toHaveBeenCalledTimes(1);
    await expectTunnelApplied();
  });

  it.each([
    ["success without publicUrl", 200, "{}"],
    ["success with empty publicUrl", 200, '{"publicUrl":""}'],
    ["rejection without publicUrl", 401, '{"error":"Unauthorized"}'],
    ["malformed success body", 200, "<html>"],
    ["malformed rejection body", 502, "<html>"],
    ["JSON null success body", 200, "null"],
    ["JSON null rejection body", 500, "null"],
    ["empty 204 body", 204, ""],
    ["empty 205 body", 205, ""],
  ])("keeps the local endpoint for a %s", async (_name, status, text) => {
    const response = reply(status, text);
    fetchMock.mockResolvedValueOnce(response);
    await render();
    expect(response.json).toHaveBeenCalledTimes(1);
    expectLocalOnly();
  });

  it.each([
    ["network failure", new TypeError("Failed to fetch")],
    ["abort", new DOMException("The operation was aborted.", "AbortError")],
  ])("keeps the local endpoint after a %s", async (_name, rejection) => {
    fetchMock.mockRejectedValueOnce(rejection);
    await render();
    expectLocalOnly();
  });

  it("shows the local endpoint while pending, then applies the late reply", async () => {
    let settle;
    fetchMock.mockReturnValueOnce(new Promise((resolve) => { settle = resolve; }));
    await render();
    expectLocalOnly();
    await act(async () => settle(reply(200, BODY)));
    await expectTunnelApplied();
  });
});
