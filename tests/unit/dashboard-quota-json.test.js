// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useQuotaData } from "../../src/app/(dashboard)/dashboard/usage/components/ProviderLimits/useQuotaData.js";
import { QUOTA_CACHE_KEY } from "../../src/app/(dashboard)/dashboard/usage/components/ProviderLimits/utils.js";

// The production hook and the real shared JSON client run; only fetch is inert.
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let root, container, fetchMock, hook;

const reply = (body, status = 200, statusText = "") => new Response(body, { status, statusText });
const json = (body, status, statusText) => reply(JSON.stringify(body), status, statusText);
const cache = () => JSON.parse(window.localStorage.getItem(QUOTA_CACHE_KEY) || "{}");
const rows = { quotas: { session: { used: 3, total: 10, resetAt: null } }, plan: "pro" };

function Harness({ uiV5 }) { hook = useQuotaData(uiV5); return null; }
async function load(response, options, provider = "github") {
  if (response) fetchMock.mockResolvedValueOnce(response);
  await act(async () => { await hook.fetchQuota("c1", provider, options); });
}

beforeEach(async () => {
  window.localStorage.clear();
  for (const level of ["log", "warn", "error"]) vi.spyOn(console, level).mockImplementation(() => {});
  fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock);
  container = document.createElement("div"); document.body.append(container);
  root = createRoot(container);
  await act(async () => { root.render(React.createElement(Harness, { uiV5: false })); });
});
afterEach(async () => {
  await act(() => root.unmount()); container.remove();
  vi.restoreAllMocks(); vi.unstubAllGlobals();
});

describe("useQuotaData transport", () => {
  it("parses, stores and caches a successful bare GET", async () => {
    await load(json({ ...rows, notice: "n", message: "m" }));
    expect(fetchMock.mock.calls[0]).toEqual(["/api/usage/c1"]);
    expect(hook.quotaData.c1).toMatchObject({ plan: "pro", notice: "n", message: "m", staleReason: null });
    expect(hook.quotaData.c1.quotas).toEqual([{ name: "session", used: 3, total: 10, resetAt: null }]);
    expect(hook.quotaData.c1.raw.plan).toBe("pro");
    expect(cache().c1.quotas).toEqual(hook.quotaData.c1.quotas);
    expect(hook.errors.c1).toBeNull();
    expect(hook.loading.c1).toBe(false);
  });

  it("keeps the force and refresh URLs and stamps lastUpdated on manual refresh", async () => {
    await load(json(rows), { force: true });
    await load(json(rows), { refresh: true });
    expect(hook.lastUpdated).toBeNull();
    fetchMock.mockResolvedValueOnce(json(rows));
    await act(async () => { await hook.refreshProvider("c1", "github"); });
    expect(fetchMock.mock.calls).toEqual([["/api/usage/c1?force=1"], ["/api/usage/c1?refresh=1"], ["/api/usage/c1?refresh=1"]]);
    expect(hook.lastUpdated).toBeInstanceOf(Date);
  });

  it("falls back to cached rows when a rate-limited response has none", async () => {
    await load(json(rows));
    const saved = hook.quotaData.c1.quotas;
    await load(json({ message: "Rate limited" }));
    expect(hook.quotaData.c1).toMatchObject({ quotas: saved, message: null, staleReason: "Rate limited" });
  });

  it.each([
    ["a JSON error", () => json({ error: "gone" }, 404)],
    ["a malformed body", () => reply("<html>", 404)],
  ])("skips 404 with %s silently", async (_label, response) => {
    await load(json(rows));
    const before = hook.quotaData.c1;
    const cached = cache();
    await load(response());
    expect(hook.quotaData.c1).toBe(before);
    expect(cache()).toEqual(cached);
    expect(hook.errors.c1).toBeNull();
    expect(hook.loading.c1).toBe(false);
  });

  it.each([
    ["the body error", () => json({ error: "Token expired" }, 401, "Unauthorized"), "Token expired"],
    ["statusText for a malformed body", () => reply("nope", 401, "Unauthorized"), "Unauthorized"],
    ["statusText for an empty body", () => reply("", 401, "Unauthorized"), "Unauthorized"],
  ])("shows and caches a 401 notice using %s", async (_label, response, message) => {
    await load(response());
    expect(hook.quotaData.c1).toEqual({ quotas: [], message });
    expect(cache().c1).toMatchObject({ quotas: [], message });
    expect(hook.errors.c1).toBeNull();
    expect(hook.loading.c1).toBe(false);
  });

  it.each([
    [() => json({ error: "boom" }, 500, "Server Error"), "HTTP 500: boom"],
    [() => reply("<html>", 502, "Bad Gateway"), "HTTP 502: Bad Gateway"],
    [() => json({}, 429, "Too Many Requests"), "HTTP 429: Too Many Requests"],
    [() => reply("", 503), "HTTP 503: "],
  ])("formats other HTTP errors and keeps earlier rows", async (response, message) => {
    await load(json(rows));
    const before = hook.quotaData.c1;
    await load(response());
    expect(hook.errors.c1).toBe(message);
    expect(hook.quotaData.c1).toBe(before);
    expect(hook.loading.c1).toBe(false);
  });

  it.each([404, 401, 500])("treats a literal null %i error body as a property access failure", async (status) => {
    await load(reply("null", status));
    expect(hook.errors.c1).toMatch(/null.*error|error.*null/);
    expect(hook.quotaData.c1).toBeUndefined();
    expect(cache()).toEqual({});
    expect(console.warn).not.toHaveBeenCalled();
    expect(hook.loading.c1).toBe(false);
  });

  it.each([
    ["non-JSON 200", () => reply("<html>")],
    ["empty 200", () => reply("")],
    ["204", () => reply(null, 204)],
    ["205", () => reply(null, 205)],
  ])("rejects the %s response with the original parse error", async (_label, response) => {
    await load(response());
    const [, error] = console.error.mock.calls[0];
    expect(error.name).toBe("SyntaxError");
    expect(hook.errors.c1).toBe(error.message);
    expect(hook.quotaData.c1).toBeUndefined();
    expect(cache()).toEqual({});
    expect(hook.loading.c1).toBe(false);
  });

  it("does not coalesce a successful JSON null body", async () => {
    await load(reply("null"));
    expect(hook.errors.c1).toMatch(/null.*message|message.*null/);
    expect(hook.quotaData.c1).toBeUndefined();
  });

  it("preserves network failure messages, the default label and the v5 log suppression", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to connect"));
    await load();
    expect(hook.errors.c1).toBe("Failed to connect");
    expect(console.error).toHaveBeenCalledOnce();

    await act(async () => { root.render(React.createElement(Harness, { uiV5: true })); });
    fetchMock.mockRejectedValueOnce(new Error(""));
    await load();
    expect(hook.errors.c1).toBe("Failed to fetch quota");
    expect(console.error).toHaveBeenCalledOnce();
    expect(hook.loading.c1).toBe(false);
  });
});
