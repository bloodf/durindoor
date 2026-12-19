// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import HealthPage from "../../src/app/(dashboard)/dashboard/health/page.js";

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }));

const providers = "/api/health/providers";
const headroom = "/api/headroom/status";
let host;
let root;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const render = () => act(async () => root.render(React.createElement(HealthPage)));
const refresh = () => act(async () => {
  [...host.querySelectorAll("button")].find((button) => button.textContent.includes("Refresh")).click();
});

it.each([
  ["null", "Configuration not yet known", "Unknown"],
  ["{", "Not configured", "Unavailable (fail-open)"],
  ["<html>Unavailable</html>", "Not configured", "Unavailable (fail-open)"],
])("renders the expected empty snapshots for body %s", async (body, configuration, status) => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(body)));
  await render();
  expect(host.textContent).toContain("No active connections");
  expect(host.textContent).toContain(configuration);
  expect(host.textContent).toContain(status);
  expect(host.querySelector('[role="alert"]')).toBeNull();
});

it("preserves server and network error messages", async () => {
  vi.stubGlobal("fetch", vi.fn(async (url) => {
    if (url === providers) return Response.json({ error: "Provider read denied" }, { status: 403 });
    throw new TypeError("Network disconnected");
  }));
  await render();
  expect(host.textContent).toContain("Provider read denied Provider measurements are unknown.");
  expect(host.textContent).toContain("Headroom status: Network disconnected. Status is unknown.");
});

it("preserves the HTTP fallback and the error from a JSON null HTTP failure", async () => {
  vi.stubGlobal("fetch", vi.fn(async (url) => url === providers
    ? new Response("<html>Unavailable</html>", { status: 503, statusText: "Service Unavailable" })
    : Response.json(null, { status: 502 })));
  await render();
  expect(host.textContent).toContain("Health request failed (503) Provider measurements are unknown.");
  expect(host.textContent).toContain("Headroom status: Health request failed (502). Status is unknown.");
});

it("keeps refresh requests and ignores responses that arrive after supersession", async () => {
  const initial = Promise.withResolvers();
  const fetch = vi.fn(async (url, options) => {
    if (options.method === "DELETE") return new Response(null, { status: 204 });
    if (url === providers) return initial.promise;
    return Response.json(url === headroom ? { running: true } : {
      providers: [{ id: "fresh", name: "Fresh connection", provider: "openai", state: "healthy" }],
    });
  });
  vi.stubGlobal("fetch", fetch);
  await render();
  const signal = fetch.mock.calls[0][1].signal;
  expect(signal.aborted).toBe(false);
  expect(fetch.mock.calls[0]).toEqual([providers, expect.objectContaining({ cache: "no-store", signal })]);
  expect(fetch.mock.calls[1]).toEqual([headroom, expect.objectContaining({ cache: "no-store", signal })]);

  await refresh();
  expect(signal.aborted).toBe(true);
  const refreshSignal = fetch.mock.calls[3][1].signal;
  expect(refreshSignal).toBeInstanceOf(AbortSignal);
  expect(refreshSignal.aborted).toBe(false);
  expect(fetch.mock.calls.slice(2)).toEqual([
    [providers, { method: "DELETE" }],
    [providers + "?force=1", expect.objectContaining({ cache: "no-store", signal: refreshSignal })],
    [headroom, expect.objectContaining({ cache: "no-store", signal: refreshSignal })],
  ]);

  await act(async () => initial.resolve(Response.json({ error: "Superseded error" }, { status: 500 })));
  expect(host.textContent).toContain("Fresh connection");
  expect(host.textContent).not.toContain("Superseded error");
});

it("filters the current snapshot and clears empty filters without network calls", async () => {
  const fetch = vi.fn(async url => Response.json(url === headroom ? { running: true } : {
    providers: [
      { id: "1", name: "Working", provider: "openai", state: "healthy" },
      { id: "2", name: "Offline", provider: "openai", state: "down" },
    ],
  }));
  vi.stubGlobal("fetch", fetch);
  await render();
  const click = text => act(async () => [...host.querySelectorAll("button")].find(button => button.textContent.includes(text)).click());
  await click("Down");
  expect(host.textContent).toContain("Offline");
  expect(host.textContent).not.toContain("Working");
  await click("Blocked");
  expect(host.textContent).toContain("No matching connections");
  await click("Show all");
  expect(host.textContent).toContain("Working");
  expect(fetch).toHaveBeenCalledTimes(2);
});

it("keeps manual refresh in control through cache clearing and both reads, then resumes polling", async () => {
  const initial = Promise.withResolvers();
  const clear = Promise.withResolvers();
  const status = Promise.withResolvers();
  const fetch = vi.fn()
    .mockReturnValueOnce(initial.promise)
    .mockResolvedValueOnce(Response.json({ running: true }))
    .mockReturnValueOnce(clear.promise)
    .mockResolvedValueOnce(Response.json({ error: "Forced read failed" }, { status: 503 }))
    .mockReturnValueOnce(status.promise)
    .mockImplementation(async () => Response.json({}));
  vi.stubGlobal("fetch", fetch);
  const poll = () => act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
  await render();
  await refresh();
  expect(fetch.mock.calls[0][1].signal.aborted).toBe(true);
  await act(async () => initial.resolve(Response.json({ error: "Late error" }, { status: 500 })));
  await poll();
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(host.textContent).not.toContain("Late error");
  expect(host.textContent).toContain("Refreshing…");

  await act(async () => clear.resolve(new Response(null, { status: 204 })));
  await poll();
  expect(fetch).toHaveBeenCalledTimes(5);
  expect(fetch.mock.calls[3][0]).toBe(providers + "?force=1");
  expect(fetch.mock.calls[4][1].signal.aborted).toBe(false);
  expect(host.textContent).toContain("Forced read failed");
  expect(host.textContent).toContain("Refreshing…");

  await act(async () => status.resolve(Response.json({ running: true, url: "fresh-status" })));
  expect(host.textContent).toContain("fresh-status");
  expect(host.textContent).not.toContain("Refreshing…");
  await poll();
  expect(fetch.mock.calls.slice(5).map(([url]) => url)).toEqual([providers, headroom]);
});
