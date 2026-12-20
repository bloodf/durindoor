// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { fireEvent, getByLabelText, getByRole, queryByRole } from "@testing-library/dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import CheckinClient from "../../src/app/(dashboard)/dashboard/checkin/CheckinClient.js";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let root;
let host;
let server;
let concurrent;
let requests;

const connections = [
  { id: "qoder-one", provider: "qoder", name: "Qoder personal", isActive: true },
  { id: "qoder-two", provider: "qoder", name: "Qoder team", isActive: true },
];
const response = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
const calls = (method) => requests.filter((row) => row.method === method);
const label = (name) => getByLabelText(document.body, name, { exact: true });
const checkbox = (name) => getByRole(document.body, "checkbox", { name, exact: true });
const button = (name) => getByRole(document.body, "button", { name, exact: true });
const panel = () => document.querySelector('[aria-label="Settings that differ from the saved settings"]');

async function click(node) { await act(async () => { fireEvent.click(node); }); }
async function change(name, value) { await act(async () => { fireEvent.change(label(name), { target: { value } }); }); }
async function mount() {
  await act(async () => { root.render(React.createElement(CheckinClient)); });
  await act(async () => { for (let index = 0; index < 12; index += 1) await Promise.resolve(); });
}

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  requests = [];
  concurrent = null;
  server = { enabled: true, timezoneId: "UTC", selections: [{ provider: "qoder", accountId: "qoder-one" }] };
  vi.stubGlobal("fetch", vi.fn(async (url, options = {}) => {
    const method = options.method || "GET";
    const key = `${method} ${url}`;
    const body = options.body ? JSON.parse(options.body) : null;
    requests.push({ method, url, body });
    if (key === "GET /api/checkin") return response({ config: structuredClone(concurrent || server), lifecycle: "stopped" });
    if (key === "GET /api/providers") return response({ connections });
    if (key === "PATCH /api/checkin") {
      // A second editor saves between this write and the confirming read.
      concurrent = {
        enabled: true,
        timezoneId: "Asia/Tokyo",
        selections: [...body.selections, { provider: "qoder", accountId: "qoder-two" }],
      };
      return response({ config: body });
    }
    throw new Error(`Unexpected HTTP request ${key}`);
  }));
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

it("highlights only the fields that differ after another editor saves, and keeps the draft", async () => {
  await mount();
  await change("IANA timezone", "Europe/Lisbon");
  await click(button("Save settings"));

  expect(calls("PATCH")).toHaveLength(1);
  expect(calls("POST")).toEqual([]);
  expect(label("IANA timezone").value).toBe("Europe/Lisbon");
  expect(getByRole(document.body, "alert").textContent).toContain("Your draft");

  const diff = panel();
  expect(diff).not.toBeNull();
  expect(diff.textContent).toContain("Timezone");
  expect(diff.textContent).toContain("Draft: Europe/Lisbon");
  expect(diff.textContent).toContain("Saved: Asia/Tokyo");
  expect(diff.textContent).toContain("qoder-two");
  // The opt-in matches on both sides, so it must not be listed.
  expect(diff.textContent).not.toContain("Opt-in");
});

it("discards a conflicting draft with zero writes, claims or enrollments", async () => {
  await mount();
  await change("IANA timezone", "Europe/Lisbon");
  await click(button("Save settings"));
  expect(panel()).not.toBeNull();

  await click(button("Discard changes"));
  expect(calls("PATCH")).toHaveLength(1);
  expect(calls("POST")).toEqual([]);
  expect(label("IANA timezone").value).toBe("Asia/Tokyo");
  expect(panel()).toBeNull();
  expect(queryByRole(document.body, "alert")).toBeNull();
});

it("lists only the changed fields when a reload keeps an unsaved draft", async () => {
  server = { enabled: false, selections: [] };
  await mount();
  await click(checkbox("Qoder personal (qoder)"));
  concurrent = { enabled: true, selections: [{ provider: "qoder", accountId: "qoder-two" }] };
  await click(button("Reload saved settings"));

  expect(calls("PATCH")).toEqual([]);
  expect(calls("POST")).toEqual([]);
  expect(checkbox("Qoder personal (qoder)").checked).toBe(true);
  const diff = panel();
  expect(diff).not.toBeNull();
  expect(diff.textContent).toContain("Opt-in");
  expect(diff.textContent).toContain("Draft: disabled");
  expect(diff.textContent).toContain("Saved: enabled");
  expect(diff.textContent).toContain("qoder-one");
  expect(diff.textContent).toContain("qoder-two");
  expect(diff.textContent).not.toContain("Timezone");

  await click(button("Discard changes"));
  expect(calls("PATCH")).toEqual([]);
  expect(calls("POST")).toEqual([]);
  expect(panel()).toBeNull();
});

it("shows no conflict when the reloaded settings match the draft", async () => {
  await mount();
  await click(checkbox("Qoder team (qoder)"));
  await click(button("Reload saved settings"));
  expect(panel()).toBeNull();
  expect(calls("PATCH")).toEqual([]);
  expect(calls("POST")).toEqual([]);
});
