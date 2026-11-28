// @vitest-environment happy-dom
/**
 * Offline integration proof for upstream 9router #4769 ("Save quota visibility
 * per account"), ported to DurinDoor.
 *
 * The real dashboard surface is exercised: ProviderLimits -> useQuotaVisibility
 * (write queue + rollback) + useAutoPing (settings hydration) ->
 * ProviderGroupCard -> QuotaTable. The only seam is the transport: an
 * in-memory /api/settings server behind the real settingsStore and the real
 * shared HTTP client. No network, no browser runner.
 *
 * Proven:
 *  1. hiding a row on account A persists a connection-scoped PATCH /api/settings
 *     without hiding account B of the same provider and without clobbering
 *     another provider's visibility;
 *  2. a reload (unmount + remount) rehydrates through GET /api/settings and
 *     keeps account A hidden with its restore control while account B stays
 *     visible;
 *  3. restoring the row persists and survives a second reload;
 *  4. a failed PATCH rolls the visibility state and the write queue back to the
 *     pre-write state, so the row reappears and the next write starts from the
 *     rolled-back state;
 *  5. the legacy provider-keyed quotaVisibility fallback hydrates on load and
 *     stays intact for the sibling account when one account writes its own
 *     connection entry.
 */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { within } from "@testing-library/dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn() }),
  usePathname: () => "/dashboard/usage",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/shared/components", () => ({ EditConnectionModal: () => null }));
vi.mock("@/shared/hooks/useCopyToClipboard", () => ({
  useCopyToClipboard: () => ({ copied: null, copy: () => {} }),
}));

import ProviderLimits from "@/app/(dashboard)/dashboard/usage/components/ProviderLimits/index.js";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const ACCOUNT_A = "account-a@example.com";
const ACCOUNT_B = "account-b@example.com";
const GITHUB_ACCOUNT = "github@example.com";

const CONNECTIONS = [
  { id: "antigravity-a", provider: "antigravity", name: "Account A", email: ACCOUNT_A, authType: "oauth", isActive: true },
  { id: "antigravity-b", provider: "antigravity", name: "Account B", email: ACCOUNT_B, authType: "oauth", isActive: true },
  { id: "github-c", provider: "github", name: "GitHub Account", email: GITHUB_ACCOUNT, authType: "oauth", isActive: true },
];

// Antigravity groups its text models into the "gemini" and "claude" families,
// so each account shows exactly two hideable rows.
const ANTIGRAVITY_QUOTA = {
  quotas: {
    "gemini-3.7-flash-high": {
      displayName: "Gemini 3.7 Flash (High)",
      used: 200,
      total: 1000,
      resetAt: "2030-01-01T00:00:00.000Z",
      remainingPercentage: 80,
    },
    "claude-sonnet-4-6": {
      displayName: "Claude Sonnet 4.6",
      used: 100,
      total: 1000,
      resetAt: "2030-01-01T00:00:00.000Z",
      remainingPercentage: 90,
    },
  },
};

const GITHUB_QUOTA = {
  quotas: {
    core: { used: 40, total: 100, resetAt: "2030-01-01T00:00:00.000Z" },
  },
};

const GEMINI_ROW = "Gemini (Flash / Pro)";
const CLAUDE_ROW = "Claude (Sonnet / Opus)";
const GITHUB_ROW = "core";

const jsonResponse = (body, { ok = true, status = 200 } = {}) => ({
  ok,
  status,
  json: async () => body,
  text: async () => JSON.stringify(body),
});

const clone = (value) => JSON.parse(JSON.stringify(value));

describe("9router #4769 quota visibility per account", () => {
  let container;
  let root;
  let settingsState;
  let patchRequests;
  let settingsReads;
  /** null | { status } for an HTTP failure | "network" for a rejected fetch. */
  let patchFailure;
  let errorSpy;

  beforeEach(() => {
    window.localStorage.clear();
    // Keep the auto-refresh scheduler off so no background timer fires.
    window.localStorage.setItem("quotaAutoRefresh", "false");

    settingsState = {
      quotaTrackerState: {},
      quotaVisibility: {},
      claudeAutoPing: { connections: {} },
      codexAutoPing: { connections: {} },
    };
    patchRequests = [];
    settingsReads = 0;
    patchFailure = null;

    vi.stubGlobal("fetch", vi.fn(async (url, init = {}) => {
      const target = String(url);
      const method = String(init?.method || "GET").toUpperCase();

      if (target.startsWith("/api/settings")) {
        if (method === "PATCH") {
          const body = JSON.parse(init.body);
          // The settings endpoint also carries quotaTrackerState writes from
          // the filter controls; only quota visibility writes matter here.
          if (Object.prototype.hasOwnProperty.call(body, "quotaVisibility")) {
            patchRequests.push(body);
          }
          if (patchFailure === "network") throw new TypeError("Failed to fetch");
          if (patchFailure) {
            return jsonResponse(
              { error: "Settings write failed" },
              { ok: false, status: patchFailure.status },
            );
          }
          // The settings route merges top-level keys, so quotaVisibility is
          // replaced wholesale by the map the client sent.
          settingsState = { ...settingsState, ...body };
          return jsonResponse(clone(settingsState));
        }
        settingsReads++;
        return jsonResponse(clone(settingsState));
      }

      if (target.startsWith("/api/providers/client")) {
        return jsonResponse({
          connections: CONNECTIONS,
          providerOptions: ["antigravity", "github"],
          pagination: { page: 1, pageSize: 20, total: CONNECTIONS.length, totalPages: 1 },
          totals: {
            eligibleConnections: CONNECTIONS.length,
            providerFilteredConnections: CONNECTIONS.length,
          },
        });
      }
      if (target.startsWith("/api/usage/antigravity-a")) return jsonResponse(clone(ANTIGRAVITY_QUOTA));
      if (target.startsWith("/api/usage/antigravity-b")) return jsonResponse(clone(ANTIGRAVITY_QUOTA));
      if (target.startsWith("/api/usage/github-c")) return jsonResponse(clone(GITHUB_QUOTA));
      if (target.startsWith("/api/proxy-pools")) return jsonResponse({ proxyPools: [] });
      if (target.startsWith("/api/provider-nodes")) return jsonResponse({ nodes: [] });
      return jsonResponse({});
    }));

    errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    window.localStorage.clear();
    errorSpy.mockRestore();
    vi.unstubAllGlobals();
  });

  async function flush() {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }

  async function renderApp() {
    await act(async () => {
      root.render(React.createElement(ProviderLimits));
    });
    await flush();
  }

  /** Reload: drop the tree and mount a fresh one against the same settings. */
  async function reload() {
    act(() => root.unmount());
    container.remove();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await renderApp();
  }

  async function clickAndFlush(element) {
    await act(async () => {
      element.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }

  function accountSection(email) {
    const found = container.querySelector(`section[aria-label*="${email}"]`);
    expect(found, `section for ${email}`).not.toBeNull();
    return found;
  }

  function quotaTable(section) {
    return Array.from(section.querySelectorAll("table")).find(
      (candidate) => candidate.querySelector("caption")?.textContent === "Provider quotas",
    ) || null;
  }

  /** Row names still shown in the quota table; an account with every row
   *  hidden renders no table at all. */
  function visibleQuotaNames(section) {
    const table = quotaTable(section);
    if (!table) return [];
    return Array.from(table.querySelectorAll('th[scope="row"]')).map(
      (cell) => cell.textContent.trim(),
    );
  }

  function hideButton(section, quotaName) {
    return within(section).getByRole("button", { name: `Hide quota ${quotaName}` });
  }

  /** The restore control rendered for a hidden row; its name is the row name. */
  function restoreButton(section, quotaName) {
    const matches = within(section).queryAllByRole("button", { name: quotaName });
    return matches.length ? matches[0] : null;
  }

  it("hides a row on one account without hiding the sibling account or another provider", async () => {
    settingsState.quotaVisibility = { "github-c": { hidden: ["core::0"] } };

    await renderApp();

    const accountA = accountSection(ACCOUNT_A);
    const accountB = accountSection(ACCOUNT_B);
    const github = accountSection(GITHUB_ACCOUNT);
    expect(visibleQuotaNames(accountA)).toEqual([GEMINI_ROW, CLAUDE_ROW]);
    expect(visibleQuotaNames(accountB)).toEqual([GEMINI_ROW, CLAUDE_ROW]);
    // The other provider already hides a row before this write happens.
    expect(visibleQuotaNames(github)).toEqual([]);
    expect(restoreButton(github, GITHUB_ROW)).not.toBeNull();

    await clickAndFlush(hideButton(accountA, CLAUDE_ROW));

    expect(patchRequests).toHaveLength(1);
    expect(patchRequests[0].quotaVisibility).toEqual({
      "github-c": { hidden: ["core::0"] },
      "antigravity-a": { hidden: ["claude"] },
    });

    // Account A lost the row; account B kept it.
    expect(visibleQuotaNames(accountSection(ACCOUNT_A))).toEqual([GEMINI_ROW]);
    expect(restoreButton(accountSection(ACCOUNT_A), CLAUDE_ROW)).not.toBeNull();
    expect(visibleQuotaNames(accountSection(ACCOUNT_B))).toEqual([GEMINI_ROW, CLAUDE_ROW]);
    expect(restoreButton(accountSection(ACCOUNT_B), CLAUDE_ROW)).toBeNull();

    // The other provider's visibility survived the write untouched.
    expect(visibleQuotaNames(accountSection(GITHUB_ACCOUNT))).toEqual([]);
    expect(restoreButton(accountSection(GITHUB_ACCOUNT), GITHUB_ROW)).not.toBeNull();
  });

  it("rehydrates the hidden row from GET /api/settings after a reload", async () => {
    await renderApp();
    await clickAndFlush(hideButton(accountSection(ACCOUNT_A), CLAUDE_ROW));
    expect(settingsState.quotaVisibility["antigravity-a"]).toEqual({ hidden: ["claude"] });

    const readsBeforeReload = settingsReads;
    await reload();
    expect(settingsReads).toBeGreaterThan(readsBeforeReload);

    const accountA = accountSection(ACCOUNT_A);
    const accountB = accountSection(ACCOUNT_B);
    expect(visibleQuotaNames(accountA)).toEqual([GEMINI_ROW]);
    expect(restoreButton(accountA, CLAUDE_ROW)).not.toBeNull();
    expect(visibleQuotaNames(accountB)).toEqual([GEMINI_ROW, CLAUDE_ROW]);
    expect(restoreButton(accountB, CLAUDE_ROW)).toBeNull();
  });

  it("restores a hidden row, persists the restore and keeps the row visible after a second reload", async () => {
    await renderApp();
    await clickAndFlush(hideButton(accountSection(ACCOUNT_A), CLAUDE_ROW));
    expect(visibleQuotaNames(accountSection(ACCOUNT_A))).toEqual([GEMINI_ROW]);

    const restore = restoreButton(accountSection(ACCOUNT_A), CLAUDE_ROW);
    expect(restore).not.toBeNull();
    await clickAndFlush(restore);

    expect(patchRequests).toHaveLength(2);
    expect(patchRequests[1].quotaVisibility["antigravity-a"]).toEqual({ hidden: [] });
    expect(visibleQuotaNames(accountSection(ACCOUNT_A))).toEqual([GEMINI_ROW, CLAUDE_ROW]);
    expect(restoreButton(accountSection(ACCOUNT_A), CLAUDE_ROW)).toBeNull();

    await reload();

    expect(visibleQuotaNames(accountSection(ACCOUNT_A))).toEqual([GEMINI_ROW, CLAUDE_ROW]);
    expect(restoreButton(accountSection(ACCOUNT_A), CLAUDE_ROW)).toBeNull();
  });

  it("rolls back the row and the write queue when the save fails with HTTP 500", async () => {
    await renderApp();

    patchFailure = { status: 500 };
    await clickAndFlush(hideButton(accountSection(ACCOUNT_A), CLAUDE_ROW));

    // The optimistic hide was reverted: the row is back and nothing was stored.
    expect(visibleQuotaNames(accountSection(ACCOUNT_A))).toEqual([GEMINI_ROW, CLAUDE_ROW]);
    expect(restoreButton(accountSection(ACCOUNT_A), CLAUDE_ROW)).toBeNull();
    expect(settingsState.quotaVisibility["antigravity-a"]).toBeUndefined();
    expect(errorSpy).toHaveBeenCalledWith(
      "Error updating quota visibility:",
      expect.any(Error),
    );

    // The next write starts from the rolled-back state, so the failed key is
    // not carried into it.
    patchFailure = null;
    await clickAndFlush(hideButton(accountSection(ACCOUNT_A), GEMINI_ROW));

    expect(patchRequests).toHaveLength(2);
    expect(patchRequests[1].quotaVisibility["antigravity-a"]).toEqual({ hidden: ["gemini"] });
    expect(visibleQuotaNames(accountSection(ACCOUNT_A))).toEqual([CLAUDE_ROW]);
  });

  it("rolls back the row when the save fails with a network error", async () => {
    await renderApp();

    patchFailure = "network";
    await clickAndFlush(hideButton(accountSection(ACCOUNT_A), CLAUDE_ROW));

    expect(visibleQuotaNames(accountSection(ACCOUNT_A))).toEqual([GEMINI_ROW, CLAUDE_ROW]);
    expect(restoreButton(accountSection(ACCOUNT_A), CLAUDE_ROW)).toBeNull();
    expect(settingsState.quotaVisibility["antigravity-a"]).toBeUndefined();

    patchFailure = null;
    await clickAndFlush(hideButton(accountSection(ACCOUNT_A), GEMINI_ROW));

    expect(patchRequests).toHaveLength(2);
    expect(patchRequests[1].quotaVisibility["antigravity-a"]).toEqual({ hidden: ["gemini"] });
  });

  it("hydrates the legacy provider-keyed fallback and keeps it intact for the sibling account", async () => {
    settingsState.quotaVisibility = { antigravity: { hidden: ["claude"] } };

    await renderApp();

    // Legacy provider-keyed state applies to both accounts of the provider.
    expect(visibleQuotaNames(accountSection(ACCOUNT_A))).toEqual([GEMINI_ROW]);
    expect(visibleQuotaNames(accountSection(ACCOUNT_B))).toEqual([GEMINI_ROW]);
    expect(restoreButton(accountSection(ACCOUNT_A), CLAUDE_ROW)).not.toBeNull();
    expect(restoreButton(accountSection(ACCOUNT_B), CLAUDE_ROW)).not.toBeNull();

    await clickAndFlush(hideButton(accountSection(ACCOUNT_A), GEMINI_ROW));

    expect(patchRequests).toHaveLength(1);
    const written = patchRequests[0].quotaVisibility;
    // The legacy entry is untouched; the new connection entry inherits it.
    expect(written.antigravity).toEqual({ hidden: ["claude"] });
    expect(written["antigravity-a"].hidden.slice().sort()).toEqual(["claude", "gemini"]);
    expect(written["antigravity-b"]).toBeUndefined();

    // The sibling account still falls back to the legacy entry.
    expect(visibleQuotaNames(accountSection(ACCOUNT_B))).toEqual([GEMINI_ROW]);
    expect(restoreButton(accountSection(ACCOUNT_B), CLAUDE_ROW)).not.toBeNull();
    expect(visibleQuotaNames(accountSection(ACCOUNT_A))).toEqual([]);
    expect(restoreButton(accountSection(ACCOUNT_A), GEMINI_ROW)).not.toBeNull();
  });
});
