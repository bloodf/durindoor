// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { fireEvent, getAllByRole, getByLabelText, getByRole, queryByLabelText, queryByRole } from "@testing-library/dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import CheckinPage from "../../src/app/(dashboard)/dashboard/checkin/page.js";
import { NAV_SECTIONS, isActivePath } from "../../src/shared/components/SidebarNavIcons.js";
import { NAV_GROUPS } from "../../src/shared/ui/shell/Sidebar.jsx";

// Render the real route, controls, dialog, and API helper. Only HTTP is mocked.
let root, host, config, connections, requests, results, failures, deferred;
const disabled = () => ({ enabled: false, selections: [] });
const enabled = () => ({ enabled: true, selections: [{ provider: "qoder", accountId: "qoder-one" }] });
const response = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
const label = name => name === "IANA timezone" || name === "Filter accounts by provider"
  ? getByLabelText(document.body, name, { exact: true })
  : getByRole(document.body, "checkbox", { name, exact: true });
const button = name => getByRole(document.body, "button", { name, exact: true });
const calls = method => requests.filter(row => row.method === method);
async function click(node) { await act(async () => { fireEvent.click(node); }); }
async function change(name, value) { await act(async () => { fireEvent.change(label(name), { target: { value } }); }); }
async function mount() { await act(async () => root.render(React.createElement(CheckinPage))); }
async function save() { await click(button("Save settings")); }
async function confirmClaim() { await click(button("Claim saved accounts")); await click(button("Confirm claim")); }
async function selectProvider(name) {
  await click(label("Filter accounts by provider"));
  await click(getByRole(document.body, "option", { name, exact: true }));
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  config = disabled(); requests = []; failures = {}; deferred = null;
  results = [{ provider: "qoder", kind: "claimable", message: "Check-in status confirmed." }];
  connections = [
    { id: "qoder-one", provider: "qoder", name: "Qoder personal", isActive: true },
    { id: "cb-cn", provider: "codebuddy-cn", name: "CodeBuddy CN", isActive: true },
    { id: "cb-intl", provider: "codebuddy-intl", name: "CodeBuddy international", isActive: true },
    { id: "q-cn", provider: "qoder-cn", name: "Qoder CN", isActive: true },
    { id: "mm-cn", provider: "minimax-code", name: "MiniMax CN", isActive: true, providerSpecificData: { region: "cn", enableSessionDispatch: true } },
    { id: "mm-global", provider: "minimax-code", name: "MiniMax global", isActive: true, providerSpecificData: { region: "global", enableSessionDispatch: true } },
    { id: "mm-off", provider: "minimax-code", name: "MiniMax session off", isActive: true, providerSpecificData: { region: "cn", enableSessionDispatch: false } },
    { id: "mm-key", provider: "minimax", name: "MiniMax API key", isActive: true },
    { id: "inactive", provider: "qoder", name: "Inactive Qoder", isActive: false },
    { id: "other", provider: "openai", name: "OpenAI", isActive: true },
  ];
  vi.stubGlobal("fetch", vi.fn(async (url, options = {}) => {
    const method = options.method || "GET";
    const key = `${method} ${url}`;
    const body = options.body ? JSON.parse(options.body) : null;
    requests.push({ method, url, body, options });
    if (deferred?.key === key) return new Promise(resolve => { deferred.resolve = resolve; });
    if (failures[key] === "network") throw new Error("private server detail must not render");
    if (failures[key] === "malformed") return response({ unexpected: "private server detail must not render" });
    if (failures[key]) return response({ error: "private server detail must not render" }, failures[key]);
    if (key === "GET /api/checkin") return response({ config: structuredClone(config), lifecycle: "stopped" });
    if (key === "GET /api/providers") return response({ connections });
    if (key === "PATCH /api/checkin") { config = structuredClone(body); return response({ config }); }
    if (key === "POST /api/checkin") return response({ results });
    throw new Error(`Unexpected HTTP request ${key}`);
  }));
});
afterEach(async () => {
  await act(async () => root.unmount()); host.remove();
  vi.unstubAllGlobals();
});

it("loads inert settings using only dashboard GETs, labels controls, and filters eligible choices", async () => {
  await mount();
  expect(requests.map(row => [row.method, row.url])).toEqual([["GET", "/api/checkin"], ["GET", "/api/providers"]]);
  expect(calls("POST")).toEqual([]);
  expect(label("Enable check-in opt-in").checked).toBe(false);
  expect(queryByRole(document.body, "button", { name: "Probe saved accounts" })).toBeNull();
  expect(queryByRole(document.body, "button", { name: "Claim saved accounts" })).toBeNull();
  expect(button("Reload saved settings").title).toBe("Reload saved settings");
  for (const name of ["Qoder personal (qoder)", "CodeBuddy CN (codebuddy-cn)", "CodeBuddy international (codebuddy-intl)", "Qoder CN (qoder-cn)", "MiniMax CN (minimax-code)"]) expect(label(name)).toBeTruthy();
  for (const name of ["MiniMax global (minimax-code)", "MiniMax session off (minimax-code)", "MiniMax API key (minimax)", "Inactive Qoder (qoder)", "OpenAI (openai)"]) expect(queryByLabelText(document.body, name)).toBeNull();
  await selectProvider("qoder-cn");
  expect(label("Qoder CN (qoder-cn)")).toBeTruthy();
  expect(queryByLabelText(document.body, "Qoder personal (qoder)")).toBeNull();
  expect(calls("POST")).toEqual([]);
});

it("shows only relevant controls and clears a vanished provider filter on reload", async () => {
  await mount();
  expect(queryByLabelText(document.body, "IANA timezone")).toBeNull();
  expect(host.querySelector("details").open).toBe(false);
  await selectProvider("qoder-cn");
  connections = [connections[0]];
  await click(button("Reload saved settings"));
  expect(queryByLabelText(document.body, "Filter accounts by provider")).toBeNull();
  expect(label("Qoder personal (qoder)").checked).toBe(false);
  expect(requests.every(row => row.method === "GET")).toBe(true);
});

it("requires a selection, saves the exact config, reloads, and never acts on a toggle or save", async () => {
  await mount(); await click(label("Enable check-in opt-in")); await save();
  expect(getByRole(document.body, "alert").textContent).toContain("Select at least one account");
  expect(calls("PATCH")).toHaveLength(0);
  expect(document.activeElement).toBe(label("Enable check-in opt-in"));
  await click(label("Qoder personal (qoder)")); await save();
  expect(calls("PATCH").map(row => row.body)).toEqual([enabled()]);
  expect(calls("PATCH")[0].options.headers).toEqual({ "Content-Type": "application/json" });
  expect(requests.at(-1).url).toBe("/api/checkin");
  expect(requests.at(-1).method).toBe("GET");
  expect(document.body.textContent).toContain("Settings saved and reloaded");
  expect(document.body.textContent).toContain("Saved opt-in: enabled. Lifecycle: stopped.");
  expect(document.body.textContent).not.toMatch(/\brunning\b/i);
  expect(calls("POST")).toEqual([]);
  await click(label("CodeBuddy CN (codebuddy-cn)"));
  expect(button("Probe saved accounts").disabled).toBe(true);
  await click(button("Probe saved accounts"));
  expect(calls("POST")).toEqual([]);
  await click(button("Reload saved settings"));
  expect(label("CodeBuddy CN (codebuddy-cn)").checked).toBe(true);
  expect(button("Probe saved accounts").disabled).toBe(true);
  expect(button("Claim saved accounts").disabled).toBe(true);
  await click(button("Discard changes"));
  expect(label("CodeBuddy CN (codebuddy-cn)").checked).toBe(false);
  expect(label("Qoder personal (qoder)").checked).toBe(true);
  expect(calls("PATCH")).toHaveLength(1);
  expect(calls("POST")).toEqual([]);
  await click(label("Enable check-in opt-in")); await save();
  expect(calls("PATCH")[1].body).toEqual({ enabled: false, selections: [{ provider: "qoder", accountId: "qoder-one" }] });
  expect(queryByRole(document.body, "button", { name: "Probe saved accounts" })).toBeNull();
});

it("validates MiniMax CN timezone inline, focuses it, and omits an empty optional timezone", async () => {
  await mount(); await click(label("MiniMax CN (minimax-code)")); await save();
  expect(getByRole(document.body, "alert").textContent).toContain("IANA timezone");
  expect(document.activeElement).toBe(label("IANA timezone"));
  await change("IANA timezone", "Mars/Olympus"); await save();
  expect(calls("PATCH")).toHaveLength(0);
  expect(label("IANA timezone").getAttribute("aria-invalid")).toBe("true");
  await change("IANA timezone", "Asia/Shanghai"); await click(label("Enable check-in opt-in")); await save();
  expect(calls("PATCH")[0].body).toEqual({ enabled: true, selections: [{ provider: "minimax-code", accountId: "mm-cn" }], timezoneId: "Asia/Shanghai" });
  await click(label("MiniMax CN (minimax-code)")); await click(label("Enable check-in opt-in")); await change("IANA timezone", ""); await save();
  expect(calls("PATCH")[1].body).toEqual(disabled());
});

it("probes saved accounts separately and confirms or cancels claims without sending selections", async () => {
  config = enabled(); await mount();
  await click(button("Probe saved accounts"));
  expect(calls("POST").map(row => row.body)).toEqual([{ mode: "probe" }]);
  expect(document.body.textContent).toContain("Probe did not claim anything");
  await click(button("Claim saved accounts"));
  expect(calls("POST")).toHaveLength(1);
  expect(getByRole(document.body, "dialog").textContent).toContain("1 saved account(s)");
  await click(button("Cancel"));
  expect(queryByRole(document.body, "dialog")).toBeNull();
  results = [{ provider: "qoder", kind: "claimed", credit: 12, message: "secret must never render", accessToken: "credential must never render" }];
  await confirmClaim();
  expect(calls("POST").map(row => row.body)).toEqual([{ mode: "probe" }, { mode: "claim" }]);
  expect(document.body.textContent).toContain("Claim confirmed. Credit: 12.");
  expect(document.body.textContent).not.toContain("secret must never render");
  expect(document.body.textContent).not.toContain("credential must never render");
});

it.each(["probe", "claim"])("prevents duplicate %s while pending", async mode => {
  config = enabled(); await mount(); deferred = { key: "POST /api/checkin" };
  if (mode === "claim") await click(button("Claim saved accounts"));
  const target = button(mode === "probe" ? "Probe saved accounts" : "Confirm claim");
  await act(async () => { fireEvent.click(target); fireEvent.click(target); });
  expect(calls("POST").map(row => row.body)).toEqual([{ mode }]);
  expect(target.disabled).toBe(true);
  expect(button("Save settings").disabled).toBe(true);
  await act(async () => deferred.resolve(response({ results: [{ provider: "qoder", kind: "already-claimed" }] })));
  expect(document.body.textContent).toContain("Already claimed.");
});

it("prevents duplicate saves while the PATCH is pending", async () => {
  await mount(); deferred = { key: "PATCH /api/checkin" };
  await act(async () => { fireEvent.submit(button("Save settings").closest("form")); fireEvent.submit(button("Save settings").closest("form")); });
  expect(calls("PATCH")).toHaveLength(1);
  await act(async () => deferred.resolve(response({ config: disabled() })));
  expect(calls("POST")).toEqual([]);
});

it.each([
  [{ provider: "qoder", kind: "unknown", credit: 999, message: "secret" }],
  [{ provider: "qoder", kind: "failed", message: "secret" }],
  [{ provider: "secret provider", kind: "new-unrecognized-kind", message: "secret" }],
  [],
])("renders ambiguous results honestly and never automatically replays %j", async outcomes => {
  config = enabled(); results = outcomes; await mount(); await confirmClaim();
  expect(calls("POST")).toHaveLength(1);
  expect(button("Claim saved accounts").disabled).toBe(true);
  expect(document.body.textContent).toContain("No automatic retry occurs");
  expect(document.body.textContent).not.toContain("Credit: 999");
  expect(document.body.textContent).not.toContain("secret");
  expect(document.body.textContent).not.toContain("Claim confirmed.");
  await click(button("Reload saved settings"));
  expect(calls("POST")).toHaveLength(1);
  expect(button("Claim saved accounts").disabled).toBe(true);
});

it.each([401, 503, "network", "malformed"])("handles load failure %s without an action or pretending disabled data loaded", async status => {
  failures["GET /api/checkin"] = status; await mount();
  expect(getByRole(document.body, "alert")).toBeTruthy();
  expect(button("Save settings").disabled).toBe(true);
  expect(queryByRole(document.body, "button", { name: "Probe saved accounts" })).toBeNull();
  expect(document.body.textContent).not.toContain("private server detail");
  expect(document.body.textContent).not.toContain("Lifecycle: stopped.");
  delete failures["GET /api/checkin"]; await click(button("Reload saved settings"));
  expect(button("Save settings").disabled).toBe(false);
  expect(calls("POST")).toEqual([]);
});

it.each([400, 401, 503, "network", "malformed"])("retains draft and requires reload after save failure %s", async status => {
  await mount(); await click(label("Qoder personal (qoder)")); await click(label("Enable check-in opt-in"));
  failures["PATCH /api/checkin"] = status; await save();
  expect(getByRole(document.body, "alert")).toBeTruthy();
  expect(label("Qoder personal (qoder)").checked).toBe(true);
  expect(queryByRole(document.body, "button", { name: "Probe saved accounts" })).toBeNull();
  expect(document.body.textContent).not.toContain("Settings saved and reloaded");
  expect(document.body.textContent).not.toContain("private server detail");
  expect(calls("POST")).toEqual([]);
  expect(button("Discard changes").disabled).toBe(true);
  delete failures["PATCH /api/checkin"];
  await click(button("Reload saved settings"));
  expect(label("Qoder personal (qoder)").checked).toBe(true);
  expect(label("Enable check-in opt-in").checked).toBe(true);
  expect(document.body.textContent).toContain("Your unsaved changes are still here");
  await click(button("Discard changes"));
  expect(label("Qoder personal (qoder)").checked).toBe(false);
  expect(label("Enable check-in opt-in").checked).toBe(false);
  expect(calls("PATCH")).toHaveLength(1);
  expect(calls("POST")).toEqual([]);
});

it("does not report a save as confirmed when its reload fails", async () => {
  await mount(); failures["GET /api/checkin"] = 503; await save();
  expect(calls("PATCH")).toHaveLength(1);
  expect(document.body.textContent).not.toContain("Settings saved and reloaded");
  expect(queryByRole(document.body, "button", { name: "Probe saved accounts" })).toBeNull();
  expect(getByRole(document.body, "alert").textContent).toContain("Check-in unavailable");
});

it("keeps the submitted timezone when another editor changes settings before confirmation", async () => {
  config = { ...enabled(), timezoneId: "UTC" };
  await mount();
  await change("IANA timezone", "Europe/Lisbon");
  deferred = { key: "GET /api/checkin" };
  await save();
  expect(calls("PATCH")[0].body.timezoneId).toBe("Europe/Lisbon");
  config = { ...enabled(), timezoneId: "Asia/Tokyo" };
  await act(async () => deferred.resolve(response({ config, lifecycle: "stopped" })));
  expect(label("IANA timezone").value).toBe("Europe/Lisbon");
  expect(getByRole(document.body, "alert").textContent).toContain("Your draft");
  expect(document.body.textContent).not.toContain("Settings saved and reloaded");
  expect(button("Probe saved accounts").disabled).toBe(true);
  expect(button("Claim saved accounts").disabled).toBe(true);
  await click(button("Discard changes"));
  expect(label("IANA timezone").value).toBe("Asia/Tokyo");
  expect(queryByRole(document.body, "alert")).toBeNull();
  expect(button("Probe saved accounts").disabled).toBe(false);
  expect(calls("PATCH")).toHaveLength(1);
  expect(calls("POST")).toEqual([]);
});

it.each(["PATCH", "GET"])("ignores a late save %s after a remounted route confirms its own write", async method => {
  config = { ...enabled(), timezoneId: "UTC" };
  await mount();
  await change("IANA timezone", "Europe/Paris");
  deferred = { key: `${method} /api/checkin` };
  await save();
  const stale = deferred.resolve;
  const first = calls("PATCH")[0].body;
  const signal = requests.filter(row => row.url === "/api/checkin").at(-1).options.signal;
  expect(button("Save settings").disabled).toBe(true);
  await act(async () => root.unmount());
  expect(signal.aborted).toBe(true);

  deferred = null;
  root = createRoot(host);
  await mount();
  await change("IANA timezone", "Asia/Seoul");
  await save();
  expect(calls("PATCH").map(row => row.body.timezoneId)).toEqual(["Europe/Paris", "Asia/Seoul"]);
  expect(document.body.textContent).toContain("Settings saved and reloaded");
  const confirmedCount = requests.length;

  // The transport delivers the old response despite abort, after the second save.
  await act(async () => stale(response({ config: first, lifecycle: "stopped" })));
  expect(label("IANA timezone").value).toBe("Asia/Seoul");
  expect(document.body.textContent).toContain("Settings saved and reloaded");
  expect(queryByRole(document.body, "alert")).toBeNull();
  expect(button("Claim saved accounts").disabled).toBe(false);
  expect(calls("POST")).toEqual([]);
  expect(requests.slice(confirmedCount).map(row => `${row.method} ${row.url}`)).toEqual([]);
});

it("rejects a valid acknowledgement for a different selection and never replays the save", async () => {
  await mount();
  await click(label("Qoder personal (qoder)"));
  deferred = { key: "PATCH /api/checkin" };
  await save();
  await act(async () => deferred.resolve(response({ config: disabled() })));
  expect(getByRole(document.body, "alert").textContent).toContain("Could not confirm");
  expect(label("Qoder personal (qoder)").checked).toBe(true);
  expect(button("Save settings").disabled).toBe(true);
  expect(calls("PATCH")).toHaveLength(1);
  expect(calls("POST")).toEqual([]);
});

it("reconciles an accepted write with a later reload without a second write", async () => {
  await mount();
  await click(label("Qoder personal (qoder)"));
  await click(label("Enable check-in opt-in"));
  failures["GET /api/checkin"] = 503;
  await save();
  expect(button("Save settings").disabled).toBe(true);
  delete failures["GET /api/checkin"];
  config = { selections: [{ accountId: "qoder-one", provider: "qoder" }], enabled: true };
  await click(button("Reload saved settings"));
  expect(button("Probe saved accounts").disabled).toBe(false);
  expect(queryByRole(document.body, "button", { name: "Discard changes" })).toBeNull();
  expect(calls("PATCH")).toHaveLength(1);
  expect(calls("POST")).toEqual([]);
});

it.each([401, 409, 503, "network", "malformed"])("handles action failure %s without claiming success or replaying", async status => {
  config = enabled(); await mount(); failures["POST /api/checkin"] = status; await confirmClaim();
  expect(document.body.textContent).not.toContain("Claim confirmed.");
  expect(document.body.textContent).not.toContain("private server detail");
  expect(button("Claim saved accounts").disabled).toBe(true);
  expect(calls("POST")).toHaveLength(1);
});

it("shows empty choices and permits removal of stale saved selections", async () => {
  config = enabled(); connections = []; await mount();
  expect(document.body.textContent).toContain("No eligible accounts match");
  await click(label("Unavailable saved account: qoder-one (qoder). Uncheck to remove."));
  await save(); expect(calls("PATCH")).toHaveLength(0);
  expect(getByRole(document.body, "alert").textContent).toContain("Select at least one account");
});

it("ignores stale responses from an unmounted route", async () => {
  deferred = { key: "GET /api/checkin" }; await mount();
  const stale = deferred.resolve;
  const signal = requests.find(row => row.url === "/api/checkin").options.signal;
  await act(async () => root.unmount());
  expect(signal.aborted).toBe(true);
  deferred = null; root = createRoot(host); await mount();
  await act(async () => stale(response({ config: enabled(), lifecycle: "stopped" })));
  expect(label("Enable check-in opt-in").checked).toBe(false);
  expect(document.body.textContent).toContain("Saved opt-in: disabled. Lifecycle: stopped.");
  expect(calls("POST")).toEqual([]);
});

it("adds the same exact check-in destination to actual production and shell nav data", () => {
  expect(NAV_SECTIONS.find(group => group.key === "monitor").entries.filter(row => row.href === "/dashboard/checkin"))
    .toEqual([{ type: "item", href: "/dashboard/checkin", label: "Check-in", icon: "checklist", exact: true }]);
  expect(NAV_GROUPS.find(group => group.label === "MONITOR").items.filter(row => row.href === "/dashboard/checkin"))
    .toEqual([{ href: "/dashboard/checkin", label: "Check-in", icon: "checklist" }]);
  expect(isActivePath("/dashboard/checkin", "/dashboard/checkin", true)).toBe(true);
  expect(isActivePath("/dashboard/checkin-other", "/dashboard/checkin", true)).toBe(false);
  for (const href of ["/dashboard/usage", "/dashboard/timeline", "/dashboard/quota", "/dashboard/health", "/dashboard/console-log"]) {
    expect(NAV_SECTIONS[0].entries.filter(row => row.href === href)).toHaveLength(1);
    expect(NAV_GROUPS[0].items.filter(row => row.href === href)).toHaveLength(1);
  }
});


it("keeps initial loading inert and rejects an incomplete account response", async () => {
  deferred = { key: "GET /api/checkin" }; await mount();
  expect(document.body.textContent).toContain("Loading…");
  expect(button("Save settings").disabled).toBe(true);
  expect(queryByRole(document.body, "button", { name: "Probe saved accounts" })).toBeNull();
  await act(async () => deferred.resolve(response({ config: disabled(), lifecycle: "stopped" })));
  deferred = null;
  failures["GET /api/providers"] = "malformed";
  await click(button("Reload saved settings"));
  expect(getByRole(document.body, "alert").textContent).toContain("Could not load");
  expect(button("Save settings").disabled).toBe(true);
  expect(calls("POST")).toEqual([]);
});

it("rejects more than 100 pairs and deduplicates repeated connection choices", async () => {
  connections = Array.from({ length: 101 }, (_, index) => ({ id: `account-${index}`, provider: "qoder", name: `Account ${index}`, isActive: true }));
  connections.push({ ...connections[0] });
  await mount();
  expect(document.querySelectorAll('input[type="checkbox"]')).toHaveLength(102);
  const accountInputs = getAllByRole(document.body, "checkbox", { name: /^Account / });
  for (const input of accountInputs) await click(input);
  await save();
  expect(calls("PATCH")).toEqual([]);
  expect(getByRole(document.body, "alert").textContent).toBe("Select at most 100 accounts.");
  await click(accountInputs[100]); await save();
  expect(calls("PATCH")[0].body).toEqual({ enabled: false, selections: Array.from({ length: 100 }, (_, index) => ({ provider: "qoder", accountId: `account-${index}` })) });
  expect(calls("POST")).toEqual([]);
});

it("aborts a pending claim on unmount and does not replay on remount", async () => {
  config = enabled(); await mount(); deferred = { key: "POST /api/checkin" };
  await confirmClaim();
  const stale = deferred.resolve;
  const signal = calls("POST")[0].options.signal;
  await act(async () => root.unmount());
  expect(signal.aborted).toBe(true);
  deferred = null; root = createRoot(host); await mount();
  await act(async () => stale(response({ results: [{ provider: "qoder", kind: "claimed", credit: 99 }] })));
  expect(document.body.textContent).not.toContain("Credit: 99");
  expect(calls("POST")).toHaveLength(1);
});

it("exercises the default-off demo through the actual UI with no upstream calls", async () => {
  const { createRouter } = await import("../../website/src/mock/router.js");
  const { registerAll } = await import("../../website/src/mock/handlers/index.js");
  const { store, resetDemoData } = await import("../../website/src/mock/store.js");
  const { toResponse } = await import("../../website/src/mock/http.js");
  resetDemoData();
  const router = createRouter();
  const external = vi.fn();
  registerAll(router, { store, external });
  external.mockClear(); // Other domains register external URL fixtures at setup only.
  requests = [];
  vi.stubGlobal("fetch", vi.fn(async (url, options = {}) => {
    const method = options.method || "GET";
    const body = options.body ? JSON.parse(options.body) : undefined;
    requests.push({ method, url, body });
    const hit = router.match(method, url);
    expect(hit).not.toBeNull();
    return toResponse(await hit.route.handler({ body, params: hit.params, query: {} }));
  }));
  try {
    await mount();
    expect(label("Enable check-in opt-in").checked).toBe(false);
    expect(calls("POST")).toEqual([]);
    expect(queryByRole(document.body, "button", { name: "Probe saved accounts" })).toBeNull();
    await click(label("Demo check-in account (qoder)"));
    await click(label("Enable check-in opt-in"));
    await save();
    expect(calls("PATCH")[0].body).toEqual({ enabled: true, selections: [{ provider: "qoder", accountId: "demo-checkin-qoder" }] });
    expect(calls("POST")).toEqual([]);
    await click(button("Probe saved accounts"));
    expect(document.body.textContent).toContain("Claimable. Probe did not claim anything.");
    await confirmClaim();
    expect(document.body.textContent).toContain("Claim confirmed.");
    await confirmClaim();
    expect(document.body.textContent).toContain("Already claimed.");
    expect(calls("POST").map(row => row.body)).toEqual([{ mode: "probe" }, { mode: "claim" }, { mode: "claim" }]);
    expect(external).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("Lifecycle: stopped.");
  } finally { resetDemoData(); }
});
