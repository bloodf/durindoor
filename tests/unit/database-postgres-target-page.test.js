// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { within } from "@testing-library/dom";
import DatabaseSettingsPage from "../../src/app/(dashboard)/dashboard/settings/database/page.js";

let host;
let root;
let requests;
let probeOk;
let currentStatus;
let persistRefresh = false;
const savedEffective = { engine: "sqlite", host: "saved.example.com", port: "6543", database: "migrated", user: "saved-operator", sslmode: "require" };
const status = { activeEngine: "sqlite", databaseEngine: "sqlite", snapshots: [], startupEnv: { exists: false, keys: {}, effective: { engine: "sqlite", host: "db.example.com", port: "5432", database: "target", user: "operator", sslmode: "require" } } };
beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  requests = [];
  probeOk = true;
  currentStatus = structuredClone(status);
  persistRefresh = false;
  vi.stubGlobal("fetch", vi.fn(async (url, options) => {
    requests.push({ url, options });
    if (url === "/api/settings/database/engine") return { ok: true, status: 200, json: async () => currentStatus };
    if (url === "/api/settings/database/test") {
      const body = JSON.parse(options.body);
      const accepted = probeOk && ["disable", "require", "verify-full"].includes(body.sslmode);
      if (accepted && persistRefresh) {
        currentStatus = { ...currentStatus, startupEnv: { ...currentStatus.startupEnv, effective: { ...savedEffective, engine: currentStatus.startupEnv.effective.engine } } };
      }
      return { ok: accepted, status: accepted ? 200 : 400, json: async () => accepted ? { ok: true, latencyMs: 2, serverVersion: "PostgreSQL 17" } : { ok: false, error: "PostgreSQL connection probe failed" } };
    }
    if (url === "/api/settings/database/cutover") {
      currentStatus = { ...currentStatus, activeEngine: "postgres", databaseEngine: "postgres", startupEnv: { ...currentStatus.startupEnv, effective: { ...currentStatus.startupEnv.effective, engine: "postgres" } } };
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    }
    throw new Error("Unexpected request");
  }));
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});
const button = (text) => within(host).getByRole("button", { name: text, exact: true });
const input = (label) => {
  const labels = [...host.querySelectorAll("label")].filter((node) => node.textContent.trim() === label);
  expect(labels).toHaveLength(1);
  const element = document.getElementById(labels[0].htmlFor);
  expect(element).not.toBeNull();
  expect(host.contains(element)).toBe(true);
  expect(element.tagName).toBe("INPUT");
  return element;
};
async function toggleTarget() {
  const summary = within(host).getByText("PostgreSQL connection").closest("summary");
  await act(async () => summary.click());
  return summary.parentElement;
}

async function type(label, value) {
  await act(async () => {
    const element = input(label);
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(element, value);
    element.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

it("pairs each engine value with one label and omits redundant cutover hints", async () => {
  await act(async () => root.render(React.createElement(DatabaseSettingsPage, { initialPassword: "dashboard" })));
  const summary = host.querySelector('dl[aria-label="Engine status"]');
  expect([...summary.querySelectorAll("dt")].map((node) => node.textContent)).toEqual([
    "Active engine", "Cluster version (operator cap)", "Last cutover",
  ]);
  expect([...summary.querySelectorAll("dd")].map((node) => node.textContent)).toEqual(["sqlite", "Unknown", "never"]);
  expect(summary.textContent).not.toContain("no cutover yet");
});

it("shows the operator cap and full localized cutover time with its schema version", async () => {
  currentStatus.databasePgVersion = 18;
  currentStatus.databaseCutoverAt = "2026-11-28T23:59:58Z";
  currentStatus.databaseCutoverSchemaVersion = 42;
  await act(async () => root.render(React.createElement(DatabaseSettingsPage, { initialPassword: "dashboard" })));
  const summary = host.querySelector('dl[aria-label="Engine status"]');
  expect([...summary.querySelectorAll("dd")].map((node) => node.textContent)).toEqual([
    "sqlite", "18", `${new Date(currentStatus.databaseCutoverAt).toLocaleString()} · schema v42`,
  ]);
});

it("starts folded and keeps the private target draft through collapse and polling", async () => {
  vi.useFakeTimers();
  try {
    await act(async () => root.render(React.createElement(DatabaseSettingsPage, { initialPassword: "dashboard" })));
    const summary = within(host).getByText("PostgreSQL connection").closest("summary");
    const target = summary.closest("details");
    expect(target.open).toBe(false);
    expect(summary.textContent).toContain("without changing startup settings");
    expect(target.contains(input("Target password"))).toBe(true);
    await toggleTarget();
    expect(target.open).toBe(true);
    await type("Target host", "draft.example.com");
    await type("Target password", "draft-secret");
    await toggleTarget();
    currentStatus = { ...currentStatus, postgresHost: "polled.example.com" };
    await act(async () => vi.advanceTimersByTime(5000));
    expect(requests.map(({ url }) => url)).toEqual(Array(2).fill("/api/settings/database/engine"));
    expect(target.open).toBe(false);
    expect(summary.textContent).not.toMatch(/draft|operator|example.com|dashboard/);
    await toggleTarget();
    expect(input("Target host").value).toBe("draft.example.com");
    expect(input("Target password").value).toBe("draft-secret");
  } finally { vi.useRealTimers(); }
});

it("opens a fresh target quietly and flags only edited blank fields", async () => {
  currentStatus.startupEnv.effective = { engine: "sqlite" };
  await act(async () => root.render(React.createElement(DatabaseSettingsPage, { initialPassword: "dashboard" })));
  const target = await toggleTarget();
  const save = button("Test connection and save target");
  expect(save.disabled).toBe(true);
  expect(target.querySelector('input[aria-invalid="true"]')).toBeNull();
  expect(input("Target port").value).toBe("5432");
  for (const [label, value] of [["Target host", "db.example.com"], ["Target database", " target "], ["Target user", " operator "]]) {
    await type(label, "   ");
    expect(save.disabled).toBe(true);
    await act(async () => save.click());
    expect(target.querySelectorAll('input[aria-invalid="true"]')).toHaveLength(1);
    expect(within(target).getByRole("textbox", { name: label, description: /required/i })).toBe(input(label));
    await type(label, value);
    expect(input(label).hasAttribute("aria-invalid")).toBe(false);
  }
  expect(requests.some(({ url }) => url.endsWith("/test"))).toBe(false);
  expect(save.disabled).toBe(false);
  await act(async () => save.click());
  expect(JSON.parse(requests.find(({ url }) => url.endsWith("/test")).options.body)).toMatchObject({
    port: "5432", database: " target ", user: " operator ",
  });
});

it("blocks non-decimal and out-of-range ports and preserves valid port strings", async () => {
  await act(async () => root.render(React.createElement(DatabaseSettingsPage, { initialPassword: "dashboard" })));
  const target = await toggleTarget();
  const save = button("Test connection and save target");
  await type("Target password", "draft-secret");
  for (const port of ["", "0", "65536", "-1", "1.5", "1e3", " 5432", "5432x"]) {
    await type("Target port", port);
    expect(save.disabled, port).toBe(true);
    await act(async () => save.click());
    expect(within(target).getByRole("textbox", { name: "Target port", description: /1.*65535/ })).toBe(input("Target port"));
  }
  expect(requests.some(({ url }) => url.endsWith("/test"))).toBe(false);
  expect(input("Target password").value).toBe("draft-secret");
  for (const port of ["1", "65535", "005432"]) {
    await type("Target port", port);
    expect(input("Target port").hasAttribute("aria-invalid")).toBe(false);
    expect(save.disabled).toBe(false);
    await act(async () => save.click());
    expect(JSON.parse(requests.filter(({ url }) => url.endsWith("/test")).at(-1).options.body).port).toBe(port);
  }
});

it("restores a configurable cutover target below startup settings without exposing stored credentials or changing the engine radio", async () => {
  await act(async () => root.render(React.createElement(DatabaseSettingsPage, { initialPassword: "dashboard" })));
  expect(host.textContent).toContain("Startup configuration");
  expect(host.textContent).toContain("PostgreSQL connection");
  expect(host.textContent.indexOf("Startup configuration")).toBeLessThan(host.textContent.indexOf("PostgreSQL connection"));
  await toggleTarget();
  expect(input("Target host").value).toBe("db.example.com");
  expect(input("Target password").type).toBe("password");
  expect(input("Target password").value).toBe("");
  await type("Target password", "private-target-password");
  await act(async () => button("Test connection and save target").click());
  const sent = JSON.parse(requests.find((item) => item.url === "/api/settings/database/test").options.body);
  expect(sent).toMatchObject({ host: "db.example.com", password: "private-target-password", persist: true });
  expect(input("Target password").value).toBe("");
  await toggleTarget();
  expect(within(host).getByText(/Ready for cutover without restarting/).closest("details")).toBeNull();
  expect(host.querySelector('input[name="startup-engine"][value="sqlite"]').checked).toBe(true);
  expect(button("Cut over to Postgres").disabled).toBe(false);
  expect(requests.some((item) => item.url.startsWith("/api/settings/database/startup-env"))).toBe(false);
  expect(host.textContent).not.toContain("private-target-password");
  expect(host.textContent).not.toContain("postgresql://");
});

it("keeps the target editable after a failed probe and does not report success or restart changes", async () => {
  probeOk = false;
  const original = fetch.getMockImplementation();
  let finishProbe;
  fetch.mockImplementation((url, options) => url === "/api/settings/database/test"
    ? new Promise((resolve) => { finishProbe = () => resolve(original(url, options)); })
    : original(url, options));
  await act(async () => root.render(React.createElement(DatabaseSettingsPage, { initialPassword: "dashboard" })));
  await toggleTarget();
  await type("Target password", "private-target-password");
  await act(async () => button("Test connection and save target").click());
  const target = await toggleTarget();
  expect(target.open).toBe(false);
  expect(within(host).getByText("Testing PostgreSQL connection…").closest("details")).toBeNull();
  await act(async () => finishProbe());
  expect(host.querySelector('[role="alert"]').textContent).toContain("probe failed");
  expect(host.querySelector('[role="alert"]').closest("details")).toBeNull();
  await toggleTarget();
  expect(input("Target password").value).toBe("private-target-password");
  expect(button("Test connection and save target").disabled).toBe(false);
  expect(host.textContent).not.toContain("Target saved");
  expect(host.textContent).not.toContain("Restart DurinDoor");
});

async function cutover() {
  await act(async () => button("Cut over to Postgres").click());
  const dialog = within(document.body).getByRole("dialog", { name: "Cut over to Postgres" });
  await act(async () => within(dialog).getByRole("button", { name: "Cut over", exact: true }).click());
}

it.each(["prefer", "allow", "verify-ca"])("normalizes inherited %s SSL before the first target save", async (mode) => {
  currentStatus.postgresSslmode = mode;
  await act(async () => root.render(React.createElement(DatabaseSettingsPage, { initialPassword: "dashboard" })));
  await toggleTarget();
  expect(within(host).getByRole("combobox", { name: "Target SSL mode" }).textContent).toContain("require");
  await type("Target password", "private-target-password");
  await act(async () => button("Test connection and save target").click());
  expect(host.textContent).toContain("Ready for cutover without restarting");
  expect(host.querySelector('[role="alert"]')).toBeNull();
  expect(JSON.parse(requests.find((item) => item.url === "/api/settings/database/test").options.body).sslmode).toBe("require");
});

it("refreshes untouched startup fields and engine through target persistence and confirmed cutover", async () => {
  persistRefresh = true;
  await act(async () => root.render(React.createElement(DatabaseSettingsPage, { initialPassword: "dashboard" })));
  await toggleTarget();
  await type("Target host", savedEffective.host);
  await type("Target port", savedEffective.port);
  await type("Target database", savedEffective.database);
  await type("Target user", savedEffective.user);
  await type("Target password", "private-target-password");
  await act(async () => button("Test connection and save target").click());
  expect(host.querySelector('input[name="startup-engine"][value="sqlite"]').checked).toBe(true);
  await cutover();
  expect(host.querySelector('input[name="startup-engine"][value="postgres"]').checked).toBe(true);
  expect(input("Host").value).toBe(savedEffective.host);
  expect(input("Port").value).toBe(savedEffective.port);
  expect(input("Database").value).toBe(savedEffective.database);
  expect(input("User").value).toBe(savedEffective.user);
  expect(input("Password").value).toBe("");
  expect(input("Target password").value).toBe("");
  expect(host.textContent).not.toContain("private-target-password");
});

it("preserves unsaved engine, connection and write-only password edits while refreshing untouched fields", async () => {
  persistRefresh = true;
  currentStatus.startupEnv = { ...currentStatus.startupEnv, exists: true, effective: { ...currentStatus.startupEnv.effective, engine: "postgres" } };
  await act(async () => root.render(React.createElement(DatabaseSettingsPage, { initialPassword: "dashboard" })));
  await type("Host", "unsaved.example.com");
  await type("Database", "unsaved-database");
  await type("Password", "unsaved-startup-password");
  await act(async () => within(host).getByRole("radio", { name: "SQLite", exact: true }).click());
  await toggleTarget();
  await type("Target password", "private-target-password");
  await act(async () => button("Test connection and save target").click());
  expect(host.querySelector('input[name="startup-engine"][value="sqlite"]').checked).toBe(true);
  await cutover();
  expect(host.querySelector('input[name="startup-engine"][value="sqlite"]').checked).toBe(true);
  await act(async () => within(host).getByRole("radio", { name: "PostgreSQL", exact: true }).click());
  expect(input("Host").value).toBe("unsaved.example.com");
  expect(input("Database").value).toBe("unsaved-database");
  expect(input("Port").value).toBe(savedEffective.port);
  expect(input("User").value).toBe(savedEffective.user);
  expect(input("Password").type).toBe("password");
  expect(input("Password").value).toBe("unsaved-startup-password");
  expect(input("Target password").value).toBe("");
  expect(host.textContent).not.toContain("unsaved-startup-password");
  expect(host.textContent).not.toContain("private-target-password");
});

it("shows unknown status after a rejected read, and stamps only a successful retry", async () => {
  const original = fetch.getMockImplementation();
  let unavailable = true;
  fetch.mockImplementation((url, options) => url === "/api/settings/database/engine" && unavailable
    ? Promise.resolve({ ok: false, status: 503 }) : original(url, options));
  await act(async () => root.render(React.createElement(DatabaseSettingsPage, { initialPassword: "dashboard" })));
  expect(host.querySelector('[role="alert"]').textContent).toContain("Database status is unknown");
  expect(host.textContent).toContain("Last successful refresh: Not loaded");
  expect(host.querySelector('[aria-label="Engine status"]')).toBeNull();
  unavailable = false;
  await act(async () => button("Retry status").click());
  expect(host.querySelector('[role="alert"]')).toBeNull();
  expect(host.textContent).not.toContain("Last successful refresh: Not loaded");
  expect(host.querySelector('[aria-label="Engine status"]')).not.toBeNull();
});

it("forces fresh mutation read-back and rejects the older pending poll snapshot", async () => {
  vi.useFakeTimers();
  const original = fetch.getMockImplementation();
  let reads = 0;
  let finishOldPoll;
  fetch.mockImplementation((url, options) => {
    if (url === "/api/settings/database/engine" && ++reads === 2) {
      const oldSnapshot = structuredClone(currentStatus);
      return new Promise((resolve) => { finishOldPoll = () => resolve({ ok: true, json: async () => oldSnapshot }); });
    }
    return original(url, options);
  });
  try {
    await act(async () => root.render(React.createElement(DatabaseSettingsPage, { initialPassword: "dashboard" })));
    await act(async () => vi.advanceTimersByTime(5000));
    expect(finishOldPoll).toBeTypeOf("function");
    await act(async () => button("Cut over to Postgres").click());
    await act(async () => within(document.body).getByRole("button", { name: "Cut over", exact: true }).click());
    expect(reads).toBe(3);
    expect(within(host.querySelector('[aria-label="Engine status"]')).getByText("postgres")).not.toBeNull();
    await act(async () => finishOldPoll());
    expect(within(host.querySelector('[aria-label="Engine status"]')).queryByText("sqlite")).toBeNull();
  } finally { vi.useRealTimers(); }
});

it("summarizes capabilities, locks rollback while pending and retains a failed rollback across polls", async () => {
  vi.useFakeTimers();
  currentStatus = {
    ...currentStatus,
    activeEngine: "postgres",
    snapshots: ["backup"],
    databasePgFeatures: { indexes: { enabled: true }, vectors: { enabled: true } },
    effectiveCapabilities: { indexes: { enabled: true } },
  };
  const read = fetch.getMockImplementation();
  let finish;
  fetch.mockImplementation((url, options) => url === "/api/settings/database/rollback"
    ? new Promise((resolve) => { finish = () => resolve({ ok: true, json: async () => ({ ok: false, error: "Snapshot unavailable" }) }); })
    : read(url, options));
  try {
    await act(async () => root.render(React.createElement(DatabaseSettingsPage, { initialPassword: "dashboard" })));
    const matrix = within(host).getByText("Feature matrix").closest("details");
    expect(matrix.open).toBe(false);
    expect(matrix.querySelector("summary").textContent).toContain("1 of 2 active");
    await act(async () => button("Switch back to SQLite").click());
    const dialog = within(document.body).getByRole("dialog", { name: "Switch back to SQLite" });
    expect(dialog.textContent).toContain("are not copied back");
    const confirm = within(dialog).getByRole("button", { name: "Rollback" });
    await act(async () => confirm.click());
    expect(confirm.disabled).toBe(true);
    expect(within(dialog).getByRole("button", { name: "Cancel" }).disabled).toBe(true);
    await act(async () => confirm.click());
    expect(fetch.mock.calls.filter(([url]) => url.endsWith("/rollback"))).toHaveLength(1);
    await act(async () => finish());
    await act(async () => vi.advanceTimersByTime(5000));
    expect(within(host).getByRole("alert").textContent).toContain("Snapshot unavailable");
    await act(async () => button("Retry status").click());
    expect(fetch.mock.calls.at(-1)[0]).toBe("/api/settings/database/engine");
    expect(fetch.mock.calls.filter(([url]) => url.endsWith("/rollback"))).toHaveLength(1);
    expect(within(host).getByRole("alert").textContent).toContain("Snapshot unavailable");
  } finally { vi.useRealTimers(); }
});

it("drops the session and asks for a fresh unlock when the server rejects cutover credentials", async () => {
  const read = fetch.getMockImplementation();
  fetch.mockImplementation((url, options) => url === "/api/settings/database/cutover"
    ? Promise.resolve({ ok: false, status: 401, json: async () => ({ error: "Unauthorized" }) })
    : read(url, options));
  await act(async () => root.render(React.createElement(DatabaseSettingsPage, { initialPassword: "dashboard" })));
  await cutover();
  expect(host.querySelector('[aria-label="Engine status"]')).toBeNull();
  expect(within(document.body).getByRole("dialog", { name: "Dashboard password required" }).textContent).toContain("Password rejected");
  expect(within(document.body).queryByRole("button", { name: "Cut over" })).toBeNull();
});
