// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AutoConfigureClient from "@/app/(dashboard)/dashboard/auto-configure/AutoConfigureClient.js";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const ENDPOINT = "/api/settings/auto-configure";
const STATUS_FALLBACK = "Configuration status could not be loaded.";
const STATUS = { services: { headroom: { running: true, installed: true } } };
const REPORT = { dryRun: false, changed: true, services: { pxpipe: { running: true, installed: true } }, actions: [] };

/** The part of a Response both flows may consume; `text` is parsed like a real body. */
const reply = (status, text, statusText = "Server Said No") => ({
  ok: status >= 200 && status < 300,
  status,
  statusText,
  json: () => Promise.resolve().then(() => JSON.parse(text)),
});
const json = (status, body) => reply(status, JSON.stringify(body));
const thrownBy = (fn) => {
  try { fn(); } catch (caught) { return caught.message; }
  throw new Error("expected a throw");
};
const parseError = (text) => thrownBy(() => JSON.parse(text));

let host;
let root;
let fetchMock;

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const mount = (props) => act(async () => root.render(React.createElement(AutoConfigureClient, props)));
const button = (label) => [...host.querySelectorAll("button")].find((node) => node.textContent.includes(label));
const click = (node) => act(async () => node.click());
const alerts = () => [...host.querySelectorAll('[role="alert"]')];
const alertText = () => alerts().map((node) => node.querySelector("p, span:not([aria-hidden])").textContent);
/** Result cards on screen. Service names also appear in the page subtitle, so they prove nothing. */
const summaries = () => [...host.querySelectorAll('[role="status"] h2')].map((node) => node.textContent);

describe("auto-configure status retry", () => {
  const retry = async (response) => {
    fetchMock.mockResolvedValueOnce(response);
    await click(button("Retry status"));
  };

  it("sends a bare read and replaces the failure with the loaded status", async () => {
    await mount({ status: null, initialError: "Status unavailable" });
    await retry(json(200, STATUS));
    expect(fetchMock.mock.calls).toEqual([[ENDPOINT]]);
    expect(alerts()).toHaveLength(0);
    expect(summaries()).toEqual(["Status"]);
  });

  it.each([
    ["HTTP error with its own message", json(500, { error: "backend down" }), "backend down"],
    ["HTTP error without a message", json(500, {}), STATUS_FALLBACK],
    ["HTTP error that still carries services", json(503, STATUS), STATUS_FALLBACK],
    ["success without services", json(200, {}), STATUS_FALLBACK],
    ["success carrying an error", json(200, { error: "not ready" }), "not ready"],
    ["malformed success body", reply(200, "<html>"), parseError("<html>")],
    ["malformed error body", reply(502, "<html>"), parseError("<html>")],
    ["empty 204 body", reply(204, ""), parseError("")],
    ["empty 205 body", reply(205, ""), parseError("")],
    ["JSON null success body", reply(200, "null"), STATUS_FALLBACK],
    ["JSON null error body", reply(500, "null"), STATUS_FALLBACK],
  ])("rejects a %s and recovers on the next retry", async (_name, response, message) => {
    await mount({ status: null, initialError: "Status unavailable" });
    await retry(response);
    expect(alertText()).toEqual([message]);
    expect(summaries()).toEqual([]);
    expect(button("Retry status").disabled).toBe(false);

    await retry(json(200, STATUS));
    expect(alerts()).toHaveLength(0);
    expect(summaries()).toEqual(["Status"]);
  });

  it.each([
    ["network failure", new TypeError("Failed to fetch")],
    ["abort", new DOMException("The operation was aborted.", "AbortError")],
  ])("reports a %s without inventing a status", async (_name, rejection) => {
    await mount({ status: null, initialError: "Status unavailable" });
    fetchMock.mockRejectedValueOnce(rejection);
    await click(button("Retry status"));
    expect(alertText()).toEqual([rejection.message]);
    expect(summaries()).toEqual([]);
    expect(button("Retry status").disabled).toBe(false);
  });

  it("keeps the retry button busy until the read settles", async () => {
    await mount({ status: null, initialError: "Status unavailable" });
    let settle;
    fetchMock.mockReturnValueOnce(new Promise((resolve) => { settle = resolve; }));
    const control = button("Retry status");
    await click(control);
    expect(control.disabled).toBe(true);
    expect(button("Run auto-configure").disabled).toBe(true);
    await act(async () => settle(json(200, STATUS)));
    expect(alerts()).toHaveLength(0);
    expect(summaries()).toEqual(["Status"]);
  });
});

describe("auto-configure run", () => {
  const run = async (response) => {
    fetchMock.mockResolvedValueOnce(response);
    await click(button("Run auto-configure"));
  };

  it("keeps a preview on incomplete replies and retires a stale status failure after success", async () => {
    await mount({ status: STATUS });
    await run(json(200, { report: {} }));
    expect(alertText()[0]).toContain("No configuration report");
    expect(summaries()).toEqual(["Previous status"]);

    await act(async () => root.render(React.createElement(AutoConfigureClient, { key: "retry", initialError: "Status unavailable" })));
    await run(json(200, { report: REPORT }));
    expect(alerts()).toHaveLength(0);
    expect(summaries()).toEqual(["Result"]);
  });

  it("keeps path mentions as text and copies commands without their shell prompt", async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    await mount({ status: { services: { headroom: { running: false, installed: true, actions: [
      "See /var/log/headroom for details", "$ npm install example",
    ] } } } });
    expect(host.querySelectorAll('[aria-label="Configuration command"]')).toHaveLength(1);
    await click(button("Copy"));
    expect(writeText).toHaveBeenCalledWith("npm install example");
  });

  it("opens the matching log entry and copies the entire unbroken argument without a prompt", async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    const command = `headroomUrl=https://example.test/${"a".repeat(180)} pip install pxpipe`;
    const actions = ["See /var/log/headroom for details", `$ ${command}`];
    await mount({ status: {
      services: { pxpipe: { running: false, installed: true, actions } },
      actions: ["npm install example", ...actions],
    } });
    const log = host.querySelector("details");
    expect(log.open).toBe(false);
    expect(host.textContent).toContain("Not running");
    expect(host.querySelectorAll("code")).toHaveLength(2);
    await click(button("View command"));
    expect(log.open).toBe(true);
    const target = log.querySelectorAll("code")[1];
    expect(document.activeElement).toBe(target);
    expect(target.textContent).toBe(command);
    expect(target.classList.contains("[overflow-wrap:anywhere]")).toBe(true);
    await click(target.closest("li").querySelector("button"));
    expect(writeText).toHaveBeenCalledExactlyOnceWith(command);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("marks a dry run as previous while applying, after failure and until recovery", async () => {
    await mount({ status: STATUS });
    const checkbox = host.querySelector('input[type="checkbox"]');
    expect(checkbox.checked).toBe(false);
    expect(host.textContent).toContain("may install or start services");
    await click(checkbox);
    expect(button("Run auto-configure preview")).toBeDefined();
    await run(json(200, { report: { ...REPORT, dryRun: true, wouldChange: true } }));
    expect(summaries()).toEqual(["Dry run result"]);
    await click(checkbox);
    let settle;
    fetchMock.mockReturnValueOnce(new Promise((resolve) => { settle = resolve; }));
    await click(button("Run auto-configure and apply"));
    expect(summaries()).toEqual(["Previous dry run result"]);
    await act(async () => settle(json(500, { error: "Apply failed" })));
    expect(alertText()).toEqual(["Apply failed"]);
    expect(summaries()).toEqual(["Previous dry run result"]);
    await run(json(200, { report: REPORT }));
    expect(summaries()).toEqual(["Result"]);
    expect(alerts()).toHaveLength(0);
  });

  it.each([false, true])("posts dryRun=%s with the original request shape", async (dryRun) => {
    await mount({ status: null });
    if (dryRun) await click(host.querySelector('input[type="checkbox"]'));
    await run(json(200, { report: REPORT }));
    expect(fetchMock.mock.calls).toEqual([[ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ dryRun }),
    }]]);
    expect(alerts()).toHaveLength(0);
    expect(summaries()).toEqual(["Result"]);
  });

  it.each([
    ["HTTP error with its own message", json(409, { error: "already running", report: REPORT }), "already running"],
    ["HTTP error without a message", json(503, {}), "HTTP 503"],
    ["malformed success body", reply(200, "<html>"), parseError("<html>")],
    ["malformed error body", reply(500, "<html>"), parseError("<html>")],
    ["empty 204 body", reply(204, ""), parseError("")],
    ["empty 205 body", reply(205, ""), parseError("")],
    ["JSON null success body", reply(200, "null"), "No configuration report was returned. Check the service status before trying again."],
    ["JSON null error body", reply(500, "null"), "HTTP 500"],
  ])("rejects a %s, releases the lock and clears the error on retry", async (_name, response, message) => {
    await mount({ status: null });
    await run(response);
    expect(alertText()).toEqual([message]);
    expect(summaries()).toEqual([]);
    expect(button("Run auto-configure").disabled).toBe(false);

    await run(json(200, { report: REPORT }));
    expect(alerts()).toHaveLength(0);
    expect(summaries()).toEqual(["Result"]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["network failure", new TypeError("Failed to fetch")],
    ["abort", new DOMException("The operation was aborted.", "AbortError")],
  ])("reports a %s and keeps the previous report", async (_name, rejection) => {
    await mount({ status: null });
    await run(json(200, { report: REPORT }));
    fetchMock.mockRejectedValueOnce(rejection);
    await click(button("Run auto-configure"));
    expect(alertText()).toEqual([rejection.message]);
    expect(summaries()).toEqual(["Previous result"]);
    expect(button("Run auto-configure").disabled).toBe(false);
  });

  it("sends one request while a run is in flight", async () => {
    await mount({ status: null });
    let settle;
    fetchMock.mockReturnValueOnce(new Promise((resolve) => { settle = resolve; }));
    const control = button("Run auto-configure");
    await act(async () => { control.click(); control.click(); });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(control.disabled).toBe(true);
    expect(control.textContent).toContain("Running…");
    await act(async () => settle(json(200, { report: REPORT })));
    expect(control.disabled).toBe(false);
    expect(summaries()).toEqual(["Result"]);
  });
});
