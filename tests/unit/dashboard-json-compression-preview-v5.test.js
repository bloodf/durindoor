// @vitest-environment happy-dom
/** Test Savers preview: the mounted page over a mocked transport (#2305). */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import CompressionStudioPage from "../../src/app/(dashboard)/dashboard/compression-studio/page.js";

const PREVIEW = "/api/compression/preview";
const success = { engines: ["rtk"], results: { rtk: { compressed: true, savingsPercent: 45.25, raw: "short" } } };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
const text = (body, status) => new Response(body, { status });

let host, root, replies;
const flush = () => new Promise((resolve) => setTimeout(resolve, 20));
const settle = (action = () => {}) => act(async () => { action(); await flush(); });
const button = (name) => [...host.querySelectorAll("button")].find((node) => node.textContent.includes(name));
const type = (node, value) => settle(() => {
  const prototype = node.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, "value").set.call(node, value);
  node.dispatchEvent(new Event("input", { bubbles: true }));
});
const run = () => settle(() => button("Run preview").click());
const previewCalls = () => fetch.mock.calls.filter(([url]) => url === PREVIEW);
const alertText = () => host.querySelector('[role="alert"]')?.textContent ?? null;

async function mount() {
  await settle(() => root.render(React.createElement(CompressionStudioPage)));
  await type(host.querySelector("textarea"), "hello");
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  replies = [];
  vi.stubGlobal("fetch", vi.fn(async (url) => {
    if (url === "/api/providers") return json({ connections: [] });
    const reply = replies.shift();
    if (!reply) throw new Error(`unexpected request: ${url}`);
    return reply();
  }));
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe("compression preview request", () => {
  it("sends one JSON POST with only the original fetch options and renders the results", async () => {
    replies.push(() => json(success));
    await mount();
    await run();
    expect(previewCalls()).toEqual([[PREVIEW, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: "openai/gpt-4o", messages: [{ role: "user", content: "hello" }] }),
    }]]);
    expect(host.textContent).toContain("45.25%");
    expect(alertText()).toBeNull();
  });

  it("strips a caller-supplied engine key from an advanced payload", async () => {
    replies.push(() => json(success));
    await mount();
    await settle(() => host.querySelector('[role="switch"]').click());
    await type(host.querySelector("textarea"), '{"engine":"smuggled","model":"m","messages":[]}');
    await run();
    expect(previewCalls()[0][1].body).toBe('{"model":"m","messages":[]}');
  });

  it("keeps the empty-result state for a successful body without engines", async () => {
    replies.push(() => json({}));
    await mount();
    await run();
    expect(host.textContent).toContain("No engines reported");
    expect(alertText()).toBeNull();
  });
});

describe("compression preview failures", () => {
  it.each([
    ["the route's error message", () => json({ error: { message: "Unsupported request" } }, 400), "Unsupported request"],
    ["the status label for a string error", () => json({ error: "Unauthorized" }, 401), "Preview failed (401)"],
    ["the status label for a body without an error", () => json({}, 500), "Preview failed (500)"],
    ["the status label for a malformed body", () => text("<html>bad gateway</html>", 502), "Preview failed (502)"],
    ["the status label for an empty body", () => text("", 503), "Preview failed (503)"],
  ])("shows %s on an HTTP failure", async (_label, reply, message) => {
    replies.push(reply);
    await mount();
    await run();
    expect(alertText()).toBe(message);
    expect(host.textContent).toContain("No preview yet");
    expect(button("Run preview").disabled).toBe(false);
  });

  it("surfaces the runtime error for a JSON null body on an HTTP failure, unlike a malformed one", async () => {
    // A parsed null is not unreadable: reading its error throws, as it did before the shared client.
    const expected = await json(null, 500).json().then((data) => {
      try { return data.error?.message; } catch (error) { return error.message; }
    });
    replies.push(() => json(null, 500));
    await mount();
    await run();
    expect(expected).toEqual(expect.any(String));
    expect(expected).not.toBe("Preview failed (500)");
    expect(alertText()).toBe(expected);
    expect(host.textContent).toContain("No preview yet");
    expect(button("Run preview").disabled).toBe(false);
  });

  it.each([
    ["a malformed body", () => text("not json", 200)],
    ["an empty body", () => text("", 200)],
    ["a 204", () => new Response(null, { status: 204 })],
    ["a 205", () => new Response(null, { status: 205 })],
    ["a JSON null body", () => json(null)],
  ])("errors instead of fabricating results for %s on success", async (_label, reply) => {
    // The page must surface whatever reading that same response throws.
    const probe = reply();
    const expected = await probe.json().then((data) => {
      try { return data.engines; } catch (error) { return error.message; }
    }, (error) => error.message);
    replies.push(reply);
    await mount();
    await run();
    expect(expected).toEqual(expect.any(String));
    expect(alertText()).toBe(expected);
    expect(host.textContent).toContain("No preview yet");
    expect(button("Run preview").disabled).toBe(false);
  });

  it.each([
    ["a network error", new TypeError("Failed to fetch")],
    ["an abort", new DOMException("The operation was aborted.", "AbortError")],
  ])("surfaces %s with its own message", async (_label, failure) => {
    replies.push(() => { throw failure; });
    await mount();
    await run();
    expect(alertText()).toBe(failure.message);
    expect(host.textContent).toContain("No preview yet");
    expect(button("Run preview").disabled).toBe(false);
  });
});

describe("compression preview loading and retry", () => {
  it("clears old results while running, then clears loading and recovers on retry", async () => {
    let release;
    replies.push(
      () => json(success),
      () => new Promise((resolve) => { release = resolve; }),
      () => json(success),
    );
    await mount();
    await run();
    expect(host.textContent).toContain("45.25%");

    await run();
    expect(button("Running…").disabled).toBe(true);
    expect(host.textContent).not.toContain("45.25%");

    await settle(() => release(json({ error: { message: "Try again" } }, 429)));
    expect(alertText()).toBe("Try again");
    expect(button("Run preview").disabled).toBe(false);

    await run();
    expect(alertText()).toBeNull();
    expect(host.textContent).toContain("45.25%");
    expect(previewCalls()).toHaveLength(3);
  });
});
