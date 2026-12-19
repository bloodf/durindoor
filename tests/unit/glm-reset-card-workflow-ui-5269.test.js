// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { fireEvent, getByRole, queryByRole, getByText } from "@testing-library/dom";
import ProviderGroupCard from "@/app/(dashboard)/dashboard/usage/components/ProviderLimits/ProviderGroupCard.js";
import ResetCreditsModal from "@/app/(dashboard)/dashboard/usage/components/ProviderLimits/ResetCreditsModal.js";
import { useConnectionActions } from "@/app/(dashboard)/dashboard/usage/components/ProviderLimits/useConnectionActions.js";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const a = { id: "a", provider: "glm", name: "GLM account A" };
const b = { id: "b", provider: "glm", name: "GLM account B" };
const card = { recordId: 7, type: "FIVE_HOUR", expiresAt: "2099-01-01T00:00:00Z" };
const inventory = { availableCount: 1, cards: [card] };
const reply = (data, ok = true) => ({ ok, json: async () => data });
let root, container, fetchMock, refresh, actions;
function Harness() {
  actions = useConnectionActions({ fetchQuota: refresh, setLastUpdated: vi.fn(), setErrors: vi.fn() });
  return React.createElement(React.Fragment, null,
    React.createElement("button", { onClick: () => actions.handleViewGlmResetCards(a) }, "Open A"),
    React.createElement("button", { onClick: () => actions.handleViewGlmResetCards(b) }, "Open B"),
    React.createElement(ResetCreditsModal, { resetCreditsState: actions.resetCreditsState, setResetCreditsState: actions.setResetCreditsState, onGlmRefresh: actions.handleGlmResetRefresh }));
}
const button = (name) => getByRole(document.body, "button", { name });
const click = async (node) => act(async () => { fireEvent.click(node); });
const open = async () => click(button("Open A"));
const select = async () => click(getByRole(document.body, "radio", { name: "Select 5-hour window card 7" }));
const confirm = async () => { await select(); await click(button("Use selected card")); };
beforeEach(async () => {
  window.localStorage.clear(); refresh = vi.fn().mockResolvedValue(true);
  fetchMock = vi.fn().mockImplementation(async (_url, options) => reply(options?.method === "POST" ? { reset: true, uncertain: false } : inventory));
  vi.stubGlobal("fetch", fetchMock);
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
  await act(async () => root.render(React.createElement(Harness)));
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });

describe("released ResetCreditsModal and real connection action hook", () => {
  it("loads → selects → confirms → posts → refreshes inventory and quota, never on startup", async () => {
    expect(fetchMock).not.toHaveBeenCalled(); await open(); expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]).toEqual(["/api/usage/a/glm-reset-cards", { cache: "no-store" }]);
    expect(button("Use selected card").disabled).toBe(true); await confirm();
    expect(fetchMock).toHaveBeenCalledTimes(1); expect(getByRole(document.body, "dialog", { name: "Reset GLM limits?" }).textContent).toContain("cannot be undone");
    await click(button("Reset limit"));
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[1]).toEqual(["/api/usage/a/glm-reset-cards/redeem", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ recordId: 7, type: "FIVE_HOUR" }) }]);
    expect(refresh).toHaveBeenCalledExactlyOnceWith("a", "glm", { force: true });
    expect(getByRole(document.body, "status").textContent).toContain("successfully");
    expect(button("Use selected card").disabled).toBe(true);
  });
  it("shows a storage-write failure without sending the consuming request", async () => {
    await open(); await confirm();
    const save = vi.spyOn(window.localStorage, "setItem").mockImplementation(() => { throw new Error("storage unavailable"); });
    try {
      await click(button("Reset limit"));
      expect(getByRole(document.body, "alert").textContent).toContain("The card was not used");
      expect(fetchMock.mock.calls.filter(([, opts]) => opts?.method === "POST")).toHaveLength(0);
    } finally { save.mockRestore(); }
  });
  it("blocks same-turn double clicks while the consuming request is pending", async () => {
    let finish;
    fetchMock.mockImplementation(async (_url, options) => options?.method === "POST" ? new Promise((resolve) => { finish = resolve; }) : reply(inventory));
    await open(); await confirm();
    await act(async () => { const node = button("Reset limit"); fireEvent.click(node); fireEvent.click(node); });
    expect(fetchMock.mock.calls.filter(([, opts]) => opts?.method === "POST")).toHaveLength(1);
    expect(button("Resetting…").disabled).toBe(true);
    await act(async () => finish(reply({ reset: true, uncertain: false })));
  });
  it.each(["network", "provider", "malformed"])("refreshes unknown %s outcomes without replay, including after reopen", async (mode) => {
    fetchMock.mockImplementation(async (_url, options) => {
      if (options?.method !== "POST") return reply(inventory);
      if (mode === "network") throw new Error("private transport error");
      if (mode === "malformed") return { ok: true, json: async () => { throw new Error("private body"); } };
      return reply({ reset: false, uncertain: true }, false);
    });
    await open(); await confirm(); await click(button("Reset limit"));
    expect(getByRole(document.body, "alert").textContent).toContain("unknown");
    expect(button("Use selected card").disabled).toBe(true);
    expect(refresh).not.toHaveBeenCalled();
    await click(button("Close")); await open(); await click(button("Refresh inventory"));
    expect(button("Use selected card").disabled).toBe(true);
    expect(fetchMock.mock.calls.filter(([, opts]) => opts?.method === "POST")).toHaveLength(1);
    await click(getByRole(document.body, "checkbox")); await click(button("Resolve checked attempt"));
    expect(fetchMock.mock.calls.filter(([, opts]) => opts?.method === "POST")).toHaveLength(1);
  });
  it.each([
    [400, "invalid_card", "Select a valid GLM reset card."],
    [403, "unauthorized", "Operator authorization required."],
    [404, "not_found", "Connection not found."],
    [409, "unavailable_card", "Selected card is unavailable or expired. Refresh inventory."],
  ])("clears the consumption fence for a definite pre-send %s denial without replay", async (status, code, error) => {
    fetchMock.mockImplementation(async (_url, options) => options?.method === "POST"
      ? { ...reply({ reset: false, uncertain: false, code, error }, false), status }
      : reply(inventory));
    await open(); await confirm(); await click(button("Reset limit"));
    expect(getByRole(document.body, "alert").textContent).toBe(error);
    expect(window.localStorage.getItem("durindoor:glm-reset-pending:a")).toBeNull();
    expect(queryByRole(document.body, "checkbox")).toBeNull();
    await select(); expect(button("Use selected card").disabled).toBe(false);
    // A new selection and confirmation must still precede any second POST.
    await click(button("Use selected card"));
    expect(fetchMock.mock.calls.filter(([, opts]) => opts?.method === "POST")).toHaveLength(1);
    await click(button("Cancel"));
    await click(button("Close")); await open();
    expect(queryByRole(document.body, "checkbox")).toBeNull();
    expect(fetchMock.mock.calls.filter(([, opts]) => opts?.method === "POST")).toHaveLength(1);
    expect(refresh).not.toHaveBeenCalled();
  });
  it.each([
    { status: 403, body: { reset: false, error: "denied" } },
    { status: 403, body: { reset: false, uncertain: true, code: "unknown_outcome", error: "unknown" } },
    { status: 403, body: { reset: false, uncertain: false } },
    { status: 403, body: null },
    { status: 403, body: { reset: false, uncertain: "false", code: "unauthorized", error: "Operator authorization required." } },
    { status: 403, body: { reset: false, uncertain: false, code: "unauthorized", error: "unrecognized private text" } },
    { status: 500, body: { reset: false, uncertain: false, code: "internal_error", error: "failed" } },
  ])("retains the fence for an ambiguous denial %j", async ({ status, body }) => {
    fetchMock.mockImplementation(async (_url, options) => options?.method === "POST"
      ? { ...reply(body, false), status } : reply(inventory));
    await open(); await confirm(); await click(button("Reset limit"));
    expect(getByRole(document.body, "alert").textContent).toContain("unknown");
    expect(window.localStorage.getItem("durindoor:glm-reset-pending:a")).not.toBeNull();
    expect(button("Use selected card").disabled).toBe(true);
    expect(fetchMock.mock.calls.filter(([, opts]) => opts?.method === "POST")).toHaveLength(1);
  });
  it.each([
    ["unreadable success", { ok: true, status: 200, json: async () => { throw new SyntaxError("bad JSON"); } }],
    ["bodiless success", { ok: true, status: 204, json: async () => ({ reset: true, uncertain: false }) }],
    ["unreadable refusal", { ok: false, status: 403, json: async () => { throw new SyntaxError("bad JSON"); } }],
    ["refusal envelope on success status", { ok: true, status: 200, json: async () => ({ reset: false, uncertain: false, code: "unauthorized", error: "Operator authorization required." }) }],
    ["refusal envelope on another status", { ok: false, status: 500, json: async () => ({ reset: false, uncertain: false, code: "unauthorized", error: "Operator authorization required." }) }],
    ["reset claim on failed status", { ok: false, status: 502, json: async () => ({ reset: true, uncertain: false }) }],
  ])("treats an %s as uncertain and never retries", async (_name, response) => {
    fetchMock.mockImplementation(async (_url, options) => options?.method === "POST" ? response : reply(inventory));
    await open(); await confirm(); await click(button("Reset limit"));
    expect(getByRole(document.body, "alert").textContent).toContain("unknown");
    expect(window.localStorage.getItem("durindoor:glm-reset-pending:a")).not.toBeNull();
    expect(fetchMock.mock.calls.filter(([, opts]) => opts?.method === "POST")).toHaveLength(1);
    expect(refresh).not.toHaveBeenCalled();
  });
  it("rejects a failed inventory status without reading its body", async () => {
    const read = vi.fn(async () => inventory);
    fetchMock.mockResolvedValueOnce({ ok: false, status: 503, json: read });
    await open();
    expect(getByRole(document.body, "alert").textContent).toContain("Could not load");
    expect(queryByRole(document.body, "radio")).toBeNull();
    expect(read).not.toHaveBeenCalled();
  });
  it("reads once on Strict Mode replay and allows an explicit refresh", async () => {
    await act(async () => root.render(React.createElement(React.StrictMode, null, React.createElement(Harness))));
    await open();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(getByRole(document.body, "radio").disabled).toBe(false);
    await click(button("Refresh inventory"));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it.each([
    ["null row", [null]],
    ["mixed rows", [card, null]],
    ["duplicate selection", [card, card]],
    ["blank identity", [{ ...card, recordId: " " }]],
    ["oversized identity", [{ ...card, recordId: "x".repeat(513) }]],
    ["unsafe identity", [{ ...card, recordId: Number.MAX_SAFE_INTEGER + 1 }]],
    ["unknown type", [{ ...card, type: "OTHER" }]],
    ["invalid expiry", [{ ...card, expiresAt: "invalid" }]],
    ["coercible expiry", [{ ...card, expiresAt: [card.expiresAt] }]],
  ])("clears selection on a malformed inventory (%s) and permits a fresh read", async (_name, cards) => {
    await open(); await select();
    fetchMock.mockResolvedValueOnce(reply({ availableCount: cards.length, cards }));
    await click(button("Refresh inventory"));
    expect(getByRole(document.body, "alert").textContent).toContain("Could not load");
    expect(queryByRole(document.body, "radio")).toBeNull();
    expect(button("Use selected card").disabled).toBe(true);
    expect(button("Refresh inventory").disabled).toBe(false);
    await click(button("Refresh inventory"));
    expect(queryByRole(document.body, "alert")).toBeNull();
    expect(getByRole(document.body, "radio").checked).toBe(false);
    expect(button("Use selected card").disabled).toBe(true);
    expect(fetchMock.mock.calls.filter(([, opts]) => opts?.method === "POST")).toHaveLength(0);
  });
  it("renders loading, empty, failed load and explicit retry", async () => {
    let finish; fetchMock.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    await open(); expect(getByRole(document.body, "status").textContent).toContain("Loading");
    await act(async () => finish(reply({ availableCount: 0, cards: [] })));
    expect(getByText(document.body, "No reset cards available for this account.")).toBeTruthy();
    fetchMock.mockRejectedValueOnce(new Error("secret")); await click(button("Refresh inventory"));
    expect(getByRole(document.body, "alert").textContent).toContain("Could not load");
    await click(button("Refresh inventory")); expect(getByRole(document.body, "radio")).toBeTruthy();
  });
  it("renders expired cards disabled", async () => {
    fetchMock.mockResolvedValueOnce(reply({ availableCount: 1, cards: [{ ...card, expiresAt: "2000-01-01T00:00:00Z" }] }));
    await open(); expect(getByRole(document.body, "radio").disabled).toBe(true);
    expect(button("Use selected card").disabled).toBe(true);
  });
  it("does not let stale Codex details replace the selected GLM account", async () => {
    let finish, oldRead;
    fetchMock.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    await act(async () => { oldRead = actions.handleViewCodexResetCredits({ id: "c", provider: "codex" }); });
    await open();
    await act(async () => { finish(reply({ credits: [] })); await oldRead; });
    expect(getByRole(document.body, "dialog", { name: "GLM Reset Cards" }).textContent).toContain("GLM account A");
    expect(getByRole(document.body, "radio")).toBeTruthy();
  });
  it("ignores stale inventory completions when switching connections", async () => {
    let finish; fetchMock.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    await open(); await click(button("Open B"));
    await act(async () => finish(reply({ availableCount: 1, cards: [{ ...card, recordId: "old-a" }] })));
    expect(queryByRole(document.body, "radio", { name: /old-a/ })).toBeNull();
    await confirm(); await click(button("Reset limit"));
    expect(fetchMock.mock.calls.find(([, opts]) => opts?.method === "POST")[0]).toBe("/api/usage/b/glm-reset-cards/redeem");
  });
  it("retains known success when quota refresh fails, and still refreshes inventory", async () => {
    refresh.mockRejectedValue(new Error("quota unavailable")); await open(); await confirm(); await click(button("Reset limit"));
    expect(getByRole(document.body, "status").textContent).toContain("successfully");
    expect(getByRole(document.body, "alert").textContent).toContain("Reset succeeded");
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
  it("refuses a card that expires after confirmation opens", async () => {
    await open(); await confirm();
    const now = vi.spyOn(Date, "now").mockReturnValue(Date.parse("2100-01-01T00:00:00Z"));
    try {
      await click(button("Reset limit"));
      expect(getByRole(document.body, "alert").textContent).toContain("expired");
      expect(fetchMock.mock.calls.filter(([, opts]) => opts?.method === "POST")).toHaveLength(0);
    } finally { now.mockRestore(); }
  });
  it("ignores a completed POST from a previously opened account", async () => {
    let finish;
    fetchMock.mockImplementation(async (_url, options) => options?.method === "POST" ? new Promise((resolve) => { finish = resolve; }) : reply(inventory));
    await open(); await confirm(); await click(button("Reset limit"));
    await click(button("Open B"));
    await act(async () => finish(reply({ reset: true, uncertain: false })));
    expect(queryByRole(document.body, "status")).toBeNull();
    expect(refresh).toHaveBeenCalledExactlyOnceWith("a", "glm", { force: true });
    expect(getByRole(document.body, "dialog").textContent).toContain("GLM account B");
    expect(window.localStorage.getItem("durindoor:glm-reset-pending:a")).toBeNull();
  });
  it("refreshes the original redeemed connection after its modal is replaced, preserving the replacement selection", async () => {
    let finish;
    fetchMock.mockImplementation(async (_url, options) => options?.method === "POST"
      ? new Promise((resolve) => { finish = resolve; }) : reply(inventory));
    await open(); await confirm(); await click(button("Reset limit"));
    await click(button("Open B")); await select();
    await act(async () => finish(reply({ reset: true, uncertain: false })));
    expect(refresh).toHaveBeenCalledExactlyOnceWith("a", "glm", { force: true });
    expect(getByRole(document.body, "dialog").textContent).toContain("GLM account B");
    expect(getByRole(document.body, "radio").checked).toBe(true);
    expect(queryByRole(document.body, "status")).toBeNull();
    expect(fetchMock.mock.calls.filter(([, opts]) => opts?.method === "POST")).toHaveLength(1);
  });
  it.each(["glm", "codex", "claude"])("renders the released %s row controls with their existing callbacks", async (provider) => {
    const connection = { id: "row", provider, name: "Row account" };
    const viewGlm = vi.fn(), viewCodex = vi.fn(), viewClaude = vi.fn(), confirmReset = vi.fn();
    const grants = { availableCount: 1, nextGrantId: "grant" };
    await act(async () => root.render(React.createElement(ProviderGroupCard, {
      group: { provider, connections: [connection] }, quotaData: { row: { raw: { resetCredits: grants } } },
      loading: {}, errors: {}, connectionQuotaRows: {}, mergedProviders: {}, nodeLabels: {}, providerOrder: [provider],
      draggedProvider: { current: null }, autoPingMaps: {},
      handleViewGlmResetCards: viewGlm, handleViewCodexResetCredits: viewCodex, handleViewClaudeResets: viewClaude,
      setResetConfirmState: confirmReset,
    })));
    const toggle = button("More account actions");
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    await click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(confirmReset).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
    if (provider === "glm") {
      await click(button("View GLM reset cards")); expect(viewGlm).toHaveBeenCalledExactlyOnceWith(connection);
    } else {
      await click(button(provider === "codex" ? "View Codex reset credit expiry" : "View Claude Code reset expiry"));
      if (provider === "codex") expect(viewCodex).toHaveBeenCalledExactlyOnceWith(connection);
      else expect(viewClaude).toHaveBeenCalledExactlyOnceWith(connection, grants);
      await click(button(provider === "codex" ? "Use one Codex reset credit. 1 available." : "Use one Claude limit reset. 1 available."));
      expect(confirmReset).toHaveBeenCalledWith({ connection, resetCreditCount: 1, grantId: provider === "claude" ? "grant" : undefined });
    }
  });
  it("preserves Codex and Claude details and consuming action payloads", async () => {
    fetchMock.mockResolvedValueOnce(reply({ availableCount: 1, credits: [{ status: "available", expiresAt: card.expiresAt }] }));
    await act(async () => actions.handleViewCodexResetCredits({ id: "c", provider: "codex", name: "Codex" }));
    expect(getByRole(document.body, "table", { name: "Codex reset credit expiry" })).toBeTruthy();
    await act(async () => actions.handleViewClaudeResets({ id: "d", provider: "claude" }, { availableCount: 1, grants: [{ id: "grant", label: "Session", resetsLeft: 1, resetsTotal: 1 }] }));
    expect(getByRole(document.body, "table", { name: "Claude Code limit resets" })).toBeTruthy();
    // Exercise the real hook behind the unchanged confirmation controls.
    await act(async () => actions.handleResetLimit("c", "codex"));
    await act(async () => actions.handleResetLimit("d", "claude", "grant"));
    expect(fetchMock).toHaveBeenCalledWith("/api/usage/c/codex-reset-credits", { method: "POST" });
    expect(fetchMock).toHaveBeenCalledWith("/api/usage/d/claude-reset", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ grantId: "grant" }) });
  });
});
