// @vitest-environment happy-dom
/** Mounted production hook with the real shared JSON client; fetch is an inert mock. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { act, useLayoutEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { useConnectionActions } from "@/app/(dashboard)/dashboard/usage/components/ProviderLimits/useConnectionActions.js";
import { QUOTA_CACHE_KEY } from "@/app/(dashboard)/dashboard/usage/components/ProviderLimits/utils.js";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const reply = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
const unreadable = (status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => { throw new SyntaxError("bad JSON"); } });
const json = (method, body) => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const codex = { id: "c", provider: "codex", name: "Codex" };
// The engine's message for reading a property of a JSON null body, as the original raw fetch surfaced it.
const nullRead = (key) => { try { return null[key]; } catch (error) { return error.message; } };

let root, container, fetchMock, props, actions, state, logged;
function Harness() {
  const [quotaData, setQuotaData] = useState({ c: 1, keep: 2 });
  const [loading, setLoading] = useState({ c: false, keep: false });
  const [errors, setErrors] = useState({ c: "old", keep: "kept" });
  const current = useConnectionActions({ ...props, page: 3, setQuotaData, setLoading, setErrors });
  useLayoutEffect(() => {
    state = { quotaData, loading, errors };
    actions = current;
  });
  return null;
}
const run = (action) => act(async () => { await action(); });

beforeEach(async () => {
  window.localStorage.clear();
  window.localStorage.setItem(QUOTA_CACHE_KEY, JSON.stringify({ c: { quotas: [] }, keep: { quotas: [] } }));
  props = {
    fetchConnections: vi.fn(async () => []),
    fetchQuota: vi.fn(async () => {}),
    refreshProvider: vi.fn(async () => {}),
    setLastUpdated: vi.fn(),
    setConnectionsError: vi.fn(),
    setAccountActionError: vi.fn(),
  };
  fetchMock = vi.fn(async () => reply({}));
  vi.stubGlobal("fetch", fetchMock);
  logged = vi.spyOn(console, "error").mockImplementation(() => {});
  container = document.createElement("div");
  root = createRoot(container);
  await act(async () => root.render(React.createElement(Harness)));
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const cachedIds = () => Object.keys(JSON.parse(window.localStorage.getItem(QUOTA_CACHE_KEY)));

describe("limit reset transport", () => {
  it.each([
    ["codex", undefined, "/api/usage/c/codex-reset-credits", { method: "POST" }],
    ["claude", "grant", "/api/usage/c/claude-reset", json("POST", { grantId: "grant" })],
  ])("sends the original %s request and refreshes quota after success", async (provider, grantId, url, init) => {
    fetchMock.mockResolvedValue(unreadable());
    await run(() => actions.handleResetLimit("c", provider, grantId));
    expect(fetchMock.mock.calls).toEqual([[url, init]]);
    expect(props.fetchQuota).toHaveBeenCalledExactlyOnceWith("c", provider, { force: true });
    expect(props.setLastUpdated).toHaveBeenCalledOnce();
    expect(state.errors.c).toBeNull();
  });

  it.each([
    [reply({ message: "m", error: "e", code: "c" }, 409), "m"],
    [reply({ error: "e", code: "c" }, 409), "e"],
    [reply({ code: "c" }, 409), "c"],
    [reply(null, 500), nullRead("message")],
    [unreadable(502), "Failed to reset limit"],
  ])("keeps the message, error, code priority (%#)", async (response, expected) => {
    fetchMock.mockResolvedValue(response);
    await run(() => actions.handleResetLimit("c", "codex"));
    expect(state.errors.c).toBe(expected);
    expect(props.fetchQuota).not.toHaveBeenCalled();
    expect(actions.resettingLimitId).toBeNull();
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it.each([reply(null), unreadable(), unreadable(204), unreadable(205), reply({ error: "text", message: "text" })])("treats a null, unreadable, empty or error-bearing success as done (%#)", async (response) => {
    fetchMock.mockResolvedValue(response);
    await run(() => actions.handleResetLimit("c", "codex"));
    expect(state.errors.c).toBeNull();
    expect(props.fetchQuota).toHaveBeenCalledExactlyOnceWith("c", "codex", { force: true });
    expect(props.setLastUpdated).toHaveBeenCalledOnce();
  });

  it("keeps a JSON null error distinct from an unreadable one for Claude too", async () => {
    fetchMock.mockResolvedValueOnce(reply(null, 400));
    await run(() => actions.handleResetLimit("c", "claude", "g"));
    expect(state.errors.c).toBe(nullRead("message"));
    fetchMock.mockResolvedValueOnce(unreadable(400));
    await run(() => actions.handleResetLimit("c", "claude", "g"));
    expect(state.errors.c).toBe("Failed to reset limit");
    expect(props.fetchQuota).not.toHaveBeenCalled();
  });

  it("reports transport and quota refresh errors by their own message", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("offline"));
    await run(() => actions.handleResetLimit("c", "codex"));
    expect(state.errors.c).toBe("offline");
    props.fetchQuota.mockRejectedValueOnce(Object.assign(new Error("quota failed"), { body: { message: "not this" } }));
    await run(() => actions.handleResetLimit("c", "codex"));
    expect(state.errors.c).toBe("quota failed");
  });

  it.each(["codex", "claude"])("holds the %s lock until the body, then the quota refresh, complete", async (provider) => {
    let finishBody, finishQuota, pending;
    fetchMock.mockResolvedValue({ ok: true, status: 200, json: () => new Promise((resolve) => { finishBody = resolve; }) });
    props.fetchQuota.mockImplementation(() => new Promise((resolve) => { finishQuota = resolve; }));
    await act(async () => { pending = actions.handleResetLimit("c", provider, "g"); });
    expect(props.fetchQuota).not.toHaveBeenCalled();
    expect(actions.resettingLimitId).toBe("c");
    await act(async () => { await actions.handleResetLimit("keep", provider, "g"); });
    expect(fetchMock).toHaveBeenCalledOnce();
    await act(async () => finishBody({}));
    expect(props.fetchQuota).toHaveBeenCalledExactlyOnceWith("c", provider, { force: true });
    expect(props.setLastUpdated).not.toHaveBeenCalled();
    expect(actions.resettingLimitId).toBe("c");
    await act(async () => { finishQuota(); await pending; });
    expect(props.setLastUpdated).toHaveBeenCalledOnce();
    expect(actions.resettingLimitId).toBeNull();
    expect(state.errors.c).toBeNull();
  });

  const aborted = () => new DOMException("reset aborted", "AbortError");
  const abortedBody = (status) => ({ ok: status < 300, status, json: async () => { throw aborted(); } });

  it.each([
    ["success body", () => Promise.resolve(abortedBody(200)), null, 1],
    ["error body", () => Promise.resolve(abortedBody(500)), "Failed to reset limit", 0],
    ["transport", () => Promise.reject(aborted()), "reset aborted", 0],
  ])("keeps a %s abort on its own path without a caller signal", async (_label, respond, expected, refreshes) => {
    fetchMock.mockImplementation(respond);
    await run(() => actions.handleResetLimit("c", "codex"));
    expect(state.errors.c).toBe(expected);
    expect(props.fetchQuota).toHaveBeenCalledTimes(refreshes);
    expect(props.setLastUpdated).toHaveBeenCalledTimes(refreshes);
    expect(actions.resettingLimitId).toBeNull();
  });

  it.each([null, {}, { message: "not this", error: "nor this" }])("does not read an HTTP-looking body off a transport or quota refresh rejection (%#)", async (body) => {
    fetchMock.mockRejectedValueOnce(Object.assign(new TypeError("offline"), { body }));
    await run(() => actions.handleResetLimit("c", "codex"));
    expect(state.errors.c).toBe("offline");
    expect(props.fetchQuota).not.toHaveBeenCalled();
    props.fetchQuota.mockRejectedValueOnce(Object.assign(new Error("quota failed"), { status: 500, body }));
    await run(() => actions.handleResetLimit("c", "claude", "g"));
    expect(state.errors.c).toBe("quota failed");
    expect(props.setLastUpdated).not.toHaveBeenCalled();
    expect(actions.resettingLimitId).toBeNull();
  });

  it.each([
    [reply(false, 400), "Failed to reset limit"],
    [reply("text", 400), "Failed to reset limit"],
    [reply({ message: "", error: 0, code: 7 }, 400), "7"],
  ])("keeps scalar and truthiness semantics for an error body (%#)", async (response, expected) => {
    fetchMock.mockResolvedValue(response);
    await run(() => actions.handleResetLimit("c", "codex"));
    expect(state.errors.c).toBe(expected);
  });
});

describe("Codex reset credit details", () => {
  const load = () => run(() => actions.handleViewCodexResetCredits(codex));

  it("reads without caching or headers and sorts credits by expiry", async () => {
    fetchMock.mockResolvedValue(reply({ availableCount: 2, credits: [{ id: "never" }, { id: "late", expiresAt: "2099-02-01" }, { id: "soon", expiresAt: "2099-01-01" }] }));
    await load();
    expect(fetchMock.mock.calls).toEqual([["/api/usage/c/codex-reset-credits", { cache: "no-store" }]]);
    expect(actions.resetCreditsState.data.kind).toBe("codex");
    expect(actions.resetCreditsState.data.availableCount).toBe(2);
    expect(actions.resetCreditsState.data.credits.map((credit) => credit.id)).toEqual(["soon", "late", "never"]);
  });

  // Real Response.json() rejects on an empty 204/205 body, so those are modelled as unreadable.
  it.each([unreadable(), unreadable(204), unreadable(205)])("treats an empty or unreadable success as no credits (%#)", async (response) => {
    fetchMock.mockResolvedValue(response);
    await load();
    expect(fetchMock.mock.calls).toEqual([["/api/usage/c/codex-reset-credits", { cache: "no-store" }]]);
    expect(actions.resetCreditsState).toMatchObject({ error: null, data: { kind: "codex", credits: [] } });
  });

  it("shows an error, not empty credits, for a JSON null success", async () => {
    fetchMock.mockResolvedValue(reply(null));
    await load();
    expect(actions.resetCreditsState).toMatchObject({ loading: false, error: nullRead("credits"), data: null });
  });

  it.each([
    [reply({ error: "e", message: "m" }, 403), "e"],
    [reply({ message: "m" }, 403), "m"],
    [reply({ code: "ignored" }, 403), "Failed to load Codex reset credits"],
    [unreadable(500), "Failed to load Codex reset credits"],
    [reply(null, 500), nullRead("error")],
  ])("keeps the error, message priority (%#)", async (response, expected) => {
    fetchMock.mockResolvedValue(response);
    await load();
    expect(actions.resetCreditsState).toMatchObject({ loading: false, error: expected, data: null });
  });

  it("shows the transport error message", async () => {
    fetchMock.mockRejectedValue(new TypeError("offline"));
    await load();
    expect(actions.resetCreditsState.error).toBe("offline");
  });

  it.each([reply({ credits: [] }), reply({ error: "stale" }, 500)])("drops a completion after the modal closed (%#)", async (response) => {
    let finish, pending;
    fetchMock.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    await act(async () => { pending = actions.handleViewCodexResetCredits(codex); });
    await act(async () => actions.setResetCreditsState(null));
    await act(async () => { finish(response); await pending; });
    expect(actions.resetCreditsState).toBeNull();
  });
});

describe.each([
  ["delete", () => actions.handleDeleteConnection("c"), "Could not delete the account."],
  ["enable", () => actions.handleToggleConnectionActive("c", true), "Could not enable the account."],
  ["disable", () => actions.handleToggleConnectionActive("c", false), "Could not disable the account."],
])("%s account feedback", (command, perform, message) => {
  it.each([
    ["403", () => Promise.resolve(reply({ error: "private detail" }, 403))],
    ["500", () => Promise.resolve(unreadable(500))],
    ["transport", () => Promise.reject(new TypeError("private detail"))],
  ])("shows a safe message on %s and clears it before a manual retry", async (_, respond) => {
    const before = state;
    const cache = window.localStorage.getItem(QUOTA_CACHE_KEY);
    fetchMock.mockImplementationOnce(respond);
    await run(perform);
    expect(props.setAccountActionError.mock.calls).toEqual([[""], [message]]);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(props.fetchConnections).not.toHaveBeenCalled();
    expect(state).toEqual(before);
    expect(window.localStorage.getItem(QUOTA_CACHE_KEY)).toBe(cache);
    expect(actions.deletingId).toBeNull();
    expect(actions.togglingId).toBeNull();

    await run(perform);
    expect(props.setAccountActionError.mock.calls).toEqual([[""], [message], [""]]);
    expect(props.setAccountActionError.mock.invocationCallOrder[2]).toBeLessThan(fetchMock.mock.invocationCallOrder[1]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(props.fetchConnections).toHaveBeenCalledExactlyOnceWith(3);
  });

  it("reports a failed reload separately after confirmation", async () => {
    props.fetchConnections.mockRejectedValueOnce(new Error("private detail"));
    await run(perform);
    expect(props.setAccountActionError.mock.calls).toEqual([[""], ["Change saved. Could not reload accounts."]]);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(props.fetchConnections).toHaveBeenCalledExactlyOnceWith(3);
    expect(cachedIds()).toEqual(command === "delete" ? ["keep"] : ["c", "keep"]);
    expect(state.errors.keep).toBe("kept");
  });
});

describe("connection delete", () => {
  it.each([reply({}), unreadable(), reply(undefined, 204)])("clears state and cache, then reconciles the page (%#)", async (response) => {
    fetchMock.mockResolvedValue(response);
    await run(() => actions.handleDeleteConnection("c"));
    expect(fetchMock.mock.calls).toEqual([["/api/providers/c", { method: "DELETE" }]]);
    expect(state).toEqual({ quotaData: { keep: 2 }, loading: { keep: false }, errors: { keep: "kept" } });
    expect(cachedIds()).toEqual(["keep"]);
    expect(props.fetchConnections).toHaveBeenCalledExactlyOnceWith(3);
    expect(actions.deletingId).toBeNull();
  });

  it("leaves state and cache untouched on an HTTP refusal, without logging", async () => {
    fetchMock.mockResolvedValue(reply({ error: "no" }, 403));
    await run(() => actions.handleDeleteConnection("c"));
    expect(state.quotaData).toEqual({ c: 1, keep: 2 });
    expect(cachedIds()).toEqual(["c", "keep"]);
    expect(props.fetchConnections).not.toHaveBeenCalled();
    expect(logged).not.toHaveBeenCalled();
    expect(actions.deletingId).toBeNull();
  });

  it("keeps the cache and logs a transport failure", async () => {
    const failure = new TypeError("offline");
    fetchMock.mockRejectedValue(failure);
    await run(() => actions.handleDeleteConnection("c"));
    expect(cachedIds()).toEqual(["c", "keep"]);
    expect(logged).toHaveBeenCalledWith("Error deleting connection:", failure);
  });

  it("still logs a reconciliation failure that carries an HTTP body", async () => {
    const failure = Object.assign(new Error("list failed"), { body: null });
    props.fetchConnections.mockRejectedValue(failure);
    await run(() => actions.handleDeleteConnection("c"));
    expect(logged).toHaveBeenCalledWith("Error deleting connection:", failure);
  });
});

describe("enable/disable", () => {
  it("puts the flag and reconciles only on success", async () => {
    await run(() => actions.handleToggleConnectionActive("c", false));
    expect(fetchMock.mock.calls).toEqual([["/api/providers/c", json("PUT", { isActive: false })]]);
    expect(props.fetchConnections).toHaveBeenCalledExactlyOnceWith(3);
    fetchMock.mockResolvedValue(unreadable(500));
    await run(() => actions.handleToggleConnectionActive("c", true));
    expect(props.fetchConnections).toHaveBeenCalledOnce();
    expect(logged).not.toHaveBeenCalled();
    expect(actions.togglingId).toBeNull();
  });

  it("logs a transport failure", async () => {
    const failure = new TypeError("offline");
    fetchMock.mockRejectedValue(failure);
    await run(() => actions.handleToggleConnectionActive("c", true));
    expect(logged).toHaveBeenCalledWith("Error updating connection status:", failure);
    expect(props.fetchConnections).not.toHaveBeenCalled();
  });
});

describe("credential refresh", () => {
  const conn = { id: "a/b", provider: "codex" };

  it("sends a bare POST to the encoded id, then refreshes the provider", async () => {
    fetchMock.mockResolvedValue(unreadable());
    await run(() => actions.handleRefreshToken(conn));
    expect(fetchMock.mock.calls).toEqual([["/api/providers/a%2Fb/refresh-token", { method: "POST" }]]);
    expect(props.refreshProvider).toHaveBeenCalledExactlyOnceWith("a/b", "codex");
    expect(state.errors["a/b"]).toBeNull();
  });

  it.each([
    [() => Promise.resolve(reply({ error: "private detail" }, 401)), "Could not refresh the Codex credential."],
    [() => Promise.reject(new TypeError("offline")), "offline"],
  ])("keeps the failure label (%#)", async (respond, expected) => {
    fetchMock.mockImplementation(respond);
    await run(() => actions.handleRefreshToken(conn));
    expect(state.errors["a/b"]).toBe(expected);
    expect(props.refreshProvider).not.toHaveBeenCalled();
    expect(actions.refreshingTokenId).toBeNull();
  });
});

describe("Ultrafast", () => {
  it.each([[undefined, true], [true, false]])("toggles from %s and reconciles", async (current, next) => {
    await run(() => actions.handleUltrafast({ id: "c", providerSpecificData: { codexUltrafastMode: current } }));
    expect(fetchMock.mock.calls).toEqual([["/api/providers/c", json("PUT", { providerSpecificData: { codexUltrafastMode: next } })]]);
    expect(props.fetchConnections).toHaveBeenCalledExactlyOnceWith(3);
    expect(props.setConnectionsError).not.toHaveBeenCalled();
  });

  it.each([
    [() => Promise.resolve(reply({ error: "private detail" }, 400)), "Could not save Ultrafast setting"],
    [() => Promise.reject(new TypeError("offline")), "offline"],
  ])("reports a save failure without reconciling (%#)", async (respond, expected) => {
    fetchMock.mockImplementation(respond);
    await run(() => actions.handleUltrafast({ id: "c" }));
    expect(props.setConnectionsError).toHaveBeenCalledExactlyOnceWith(expected);
    expect(props.fetchConnections).not.toHaveBeenCalled();
    expect(actions.togglingId).toBeNull();
  });
});
