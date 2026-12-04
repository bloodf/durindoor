// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ReviewAutoSyncCard from "@/shared/ui/v5/providers/ReviewAutoSyncCard.jsx";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const PROVIDER_ID = "openai";
const STATUS_URL = `/api/models/auto-sync?provider=${PROVIDER_ID}`;
const SYNC_URL = "/api/models/auto-sync";
const SETTINGS_URL = "/api/settings";

const statusPayload = {
  intervalHours: 24,
  providers: {
    [PROVIDER_ID]: {
      eligible: true,
      enabled: true,
      syncedAt: "2026-10-08T12:00:00Z",
      models: [{ id: "gpt-4o", name: "GPT-4o" }],
      newModelIds: ["gpt-4o"],
      removedModelIds: ["retired-model"],
      error: null,
    },
  },
};
const settingsPayload = { modelAutoSyncProviders: { openai: true, google: false }, requireApiKey: true };

let host, root, queue;
const json = (body, init = {}) => new Response(body, init);
const reply = (body, init = {}) => () => json(body, init);

beforeEach(() => {
  queue = [];
  vi.stubGlobal("fetch", vi.fn((url, init) => {
    const next = queue.shift();
    if (!next) return Promise.reject(new Error(`unexpected request: ${url}`));
    return Promise.resolve(next(url, init));
  }));
});

afterEach(async () => {
  await unmount();
  vi.unstubAllGlobals();
});

async function unmount() {
  if (root) await act(async () => root.unmount());
  root = null;
  host?.remove();
  host = null;
}

async function mount(props = {}) {
  await unmount();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(React.createElement(ReviewAutoSyncCard, {
    providerId: PROVIDER_ID, hasConnection: true, onModelsChange: () => {}, ...props,
  })));
}

const button = (label) => [...host.querySelectorAll("button")].find((item) => item.textContent.includes(label));
const alert = () => host.querySelector('[role="alert"]');
const message = () => host.querySelector('[role="alert"], [role="status"]');
const toggle = () => host.querySelector('[role="switch"]');
async function click(element) { await act(async () => element.click()); }

describe("model auto-sync card JSON flows", () => {
  it("reads the provider status with the original request options and renders it", async () => {
    const models = [];
    queue.push(reply(JSON.stringify(statusPayload)));
    await mount({ onModelsChange: (value) => models.push(value) });

    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe(STATUS_URL);
    // The status read stays a bare GET: no method, no body and no default JSON header.
    expect(Object.keys(init).sort()).toEqual(["cache", "signal"]);
    expect(init.cache).toBe("no-store");
    expect(init.signal.aborted).toBe(false);
    expect(host.textContent).toContain("Every 24 hours");
    expect(host.textContent).toContain("Enabled");
    expect(models).toEqual([[{ id: "gpt-4o", name: "GPT-4o" }]]);
  });

  it("keeps the fixed label for a failed status request and retries on demand", async () => {
    queue.push(reply(JSON.stringify({ error: "Status unavailable" }), { status: 503 }));
    await mount();

    expect(alert().textContent).toBe("Model sync status is unavailable.");
    expect(host.textContent).not.toContain("Status unavailable");
    expect(host.textContent).not.toContain("Loading model sync status");

    queue.push(reply(JSON.stringify(statusPayload)));
    await click(button("Retry status"));
    expect(host.textContent).toContain("Every 24 hours");
    expect(alert()).toBeNull();
  });

  it("separates a malformed body, an empty body and a JSON null body", async () => {
    queue.push(reply("broken"));
    await mount();
    expect(alert().textContent).toMatch(/JSON/i);
    expect(alert().textContent).not.toContain("Model sync status is unavailable.");
    expect(host.textContent).not.toContain("Loading model sync status");

    await unmount();
    queue.push(reply("null"));
    await mount();
    expect(alert().textContent).toBe("Model sync status is unavailable.");

    await unmount();
    queue.push(reply(null, { status: 204 }));
    await mount();
    expect(alert().textContent).toMatch(/JSON/i);
    expect(alert().textContent).not.toContain("Model sync status is unavailable.");

    await unmount();
    queue.push(reply(JSON.stringify({ intervalHours: 24, providers: {} })));
    await mount();
    expect(alert().textContent).toBe("Model sync status is unavailable.");
  });

  it("reports an ineligible provider without offering the toggle", async () => {
    queue.push(reply(JSON.stringify({
      intervalHours: 24,
      providers: { [PROVIDER_ID]: { eligible: false, enabled: false, models: null } },
    })));
    await mount();

    expect(host.textContent).toContain("This provider has no model-list API.");
    expect(toggle()).toBeNull();
  });

  it("runs the sync request with the original body and reports the synced count", async () => {
    queue.push(reply(JSON.stringify(statusPayload)));
    queue.push(reply(JSON.stringify({ results: [{ status: "synced", modelCount: 3 }] })));
    queue.push(reply(JSON.stringify(statusPayload)));
    await mount();

    await click(button("Sync now"));
    const [url, init] = fetch.mock.calls[1];
    expect(url).toBe(SYNC_URL);
    expect(init.method).toBe("POST");
    expect(init.body).toBe('{"provider":"openai"}');
    expect(init.headers).toEqual({ "Content-Type": "application/json" });
    expect(host.textContent).toContain("Synced 3 models.");
  });

  it("shows the provider's own message from a failed sync response", async () => {
    queue.push(reply(JSON.stringify(statusPayload)));
    queue.push(reply(JSON.stringify({ error: "Provider unavailable" }), { status: 503 }));
    await mount();

    await click(button("Sync now"));
    expect(alert().textContent).toContain("Provider unavailable");
    expect(alert().textContent).toContain("The previous model list is kept.");
    // A failed sync never reloads the status.
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("treats a malformed sync body as nothing to sync and a JSON null body as a failure", async () => {
    queue.push(reply(JSON.stringify(statusPayload)));
    queue.push(reply("broken"));
    queue.push(reply(JSON.stringify(statusPayload)));
    await mount();

    await click(button("Sync now"));
    expect(host.textContent).toContain("Nothing to sync.");

    queue.push(reply("null"));
    await click(button("Sync now"));
    expect(alert().textContent).toContain("The previous model list is kept.");
    expect(host.textContent).not.toContain("Nothing to sync.");
  });

  it("saves the toggle through the settings store and keeps the other providers", async () => {
    queue.push(reply(JSON.stringify(statusPayload)));
    queue.push(reply(JSON.stringify(settingsPayload)));
    queue.push(reply(JSON.stringify({ ...settingsPayload, modelAutoSyncProviders: { openai: false, google: false } })));
    queue.push(reply(JSON.stringify(statusPayload)));
    await mount();

    await click(toggle());
    expect(host.textContent).toContain("Automatic updates paused.");
    const patch = fetch.mock.calls.find(([, init]) => init?.method === "PATCH");
    expect(patch[0]).toBe(SETTINGS_URL);
    expect(JSON.parse(patch[1].body)).toEqual({ modelAutoSyncProviders: { openai: false, google: false } });
  });

  it("keeps the fixed labels when the settings read or the settings write fails", async () => {
    queue.push(reply(JSON.stringify(statusPayload)));
    queue.push(reply(JSON.stringify({ error: "nope" }), { status: 500 }));
    await mount();

    await click(toggle());
    expect(alert().textContent).toBe("Could not read settings. Your setting was not changed.");

    await unmount();
    queue.push(reply(JSON.stringify(statusPayload)));
    queue.push(reply(JSON.stringify(settingsPayload)));
    queue.push(reply(JSON.stringify({ error: "Save failed" }), { status: 503 }));
    await mount();

    await click(toggle());
    expect(alert().textContent).toBe("Could not save the auto-update setting.");
  });

  it("aborts the pending status request on unmount and ignores the late response", async () => {
    let release;
    queue.push(() => new Promise((resolve) => { release = resolve; }));
    await mount();

    const init = fetch.mock.calls[0][1];
    expect(init.signal.aborted).toBe(false);
    await act(async () => { root.unmount(); root = null; });
    expect(init.signal.aborted).toBe(true);

    await act(async () => { release(json(JSON.stringify(statusPayload))); });
    expect(host.textContent).not.toContain("Every 24 hours");
    expect(host.textContent).not.toContain("Model sync status is unavailable.");
  });

  it("keeps the newest provider status when an older response arrives late", async () => {
    const releases = [];
    queue.push(() => new Promise((resolve) => releases.push(resolve)));
    queue.push(() => new Promise((resolve) => releases.push(resolve)));
    await mount();

    await act(async () => root.render(React.createElement(ReviewAutoSyncCard, {
      providerId: "google", hasConnection: true, onModelsChange: () => {},
    })));
    await act(async () => releases[1](json(JSON.stringify({
      intervalHours: 6, providers: { google: { eligible: true, enabled: false, models: [] } },
    }))));
    expect(host.textContent).toContain("Every 6 hours");

    await act(async () => releases[0](json(JSON.stringify(statusPayload))));
    expect(host.textContent).toContain("Every 6 hours");
    expect(host.textContent).not.toContain("Every 24 hours");
  });

  it("keeps a pending sync from blocking the card", async () => {
    let release;
    queue.push(reply(JSON.stringify(statusPayload)));
    queue.push(() => new Promise((resolve) => { release = resolve; }));
    queue.push(reply(JSON.stringify(statusPayload)));
    await mount();

    await click(button("Sync now"));
    expect(message().textContent).toBe("Syncing models…");
    expect(button("Syncing…").disabled).toBe(true);
    expect(toggle().disabled).toBe(true);

    await act(async () => release(json(JSON.stringify({ results: [{ status: "synced", modelCount: 1 }] }))));
    expect(host.textContent).toContain("Synced 1 models.");
  });});
