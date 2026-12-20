// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import AddCompatibleModal from "@/app/(dashboard)/dashboard/providers/components/AddCompatibleModal.js";

let root;
let host;
const originalShowModal = HTMLDialogElement.prototype.showModal;
const originalClose = HTMLDialogElement.prototype.close;
const button = (dialog, label) => [...dialog.querySelectorAll("button")]
  .find((node) => node.textContent.trim() === label);

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  // happy-dom supplies DOM assertions; this shim does not prove native dialog behavior.
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  HTMLDialogElement.prototype.showModal = originalShowModal;
  HTMLDialogElement.prototype.close = originalClose;
  vi.unstubAllGlobals();
});

describe.each(["openai", "anthropic"])("%s compatible Check key normalization", (variant) => {
  it.each([
    ["   ", undefined, "Reachable"],
    ["  fixture-key \t", "fixture-key", "Valid"],
  ])("sends %j as %j and labels the pass %s", async (typed, sent, label) => {
    const fetch = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ valid: true }) }));
    vi.stubGlobal("fetch", fetch);
    await act(async () => root.render(React.createElement(AddCompatibleModal, {
      variant, isOpen: true, onClose: vi.fn(), onCreated: vi.fn(),
    })));
    const dialog = document.body.querySelector("dialog");
    const key = dialog.querySelector('input[type="password"]');
    await act(async () => {
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(key, typed);
      key.dispatchEvent(new Event("input", { bubbles: true }));
      key.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await act(async () => button(dialog, "Check").click());
    expect(JSON.parse(fetch.mock.calls[0][1].body).apiKey).toBe(sent);
    expect(dialog.textContent).toContain(label);
    expect(dialog.textContent.includes("No API key was sent")).toBe(!sent);
  });
});

describe.each(["openai", "anthropic"])("%s compatible Check announcement", (variant) => {
  it.each(["network", "rejected", "valid"])("renders the %s result in the production dialog", async (outcome) => {
    let resolveCheck;
    let rejectCheck;
    const fetch = vi.fn(() => new Promise((resolve, reject) => {
      resolveCheck = resolve;
      rejectCheck = reject;
    }));
    vi.stubGlobal("fetch", fetch);
    const onClose = vi.fn();
    const onCreated = vi.fn();
    await act(async () => root.render(React.createElement(AddCompatibleModal, {
      variant, isOpen: true, onClose, onCreated,
    })));
    const dialog = document.body.querySelector("dialog");
    expect(dialog.open).toBe(true);
    // The API key is optional, so the prefilled base URL alone is enough to Check.
    expect(button(dialog, "Check").disabled).toBe(false);
    expect(button(dialog, "Create").disabled).toBe(true);
    expect(dialog.querySelector('[role="alert"]')).toBeNull();
    const key = [...dialog.querySelectorAll("input")].find((input) => input.type === "password");
    await act(async () => {
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(key, "fixture-key");
      key.dispatchEvent(new Event("input", { bubbles: true }));
      key.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(button(dialog, "Check").disabled).toBe(false);
    await act(async () => button(dialog, "Check").click());
    const pending = button(dialog, "Checking...");
    expect(pending.disabled).toBe(true);
    await act(async () => pending.click());
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0][0]).toBe("/api/provider-nodes/validate");
    expect(dialog.querySelector('[role="alert"]')).toBeNull();
    await act(async () => {
      if (outcome === "network") rejectCheck(new Error("offline"));
      else resolveCheck({ ok: true, status: 200, json: async () => outcome === "valid"
        ? { valid: true } : { valid: false, error: "Fixture rejected" } });
    });
    expect(document.body.querySelector("dialog")).toBe(dialog);
    expect(dialog.open).toBe(true);
    expect(onClose).not.toHaveBeenCalled();
    expect(onCreated).not.toHaveBeenCalled();
    expect(button(dialog, "Check").disabled).toBe(false);
    if (outcome === "valid") {
      expect(dialog.textContent).toContain("Valid");
      expect(dialog.textContent).not.toContain("Invalid");
      expect(dialog.querySelector('[role="alert"]')).toBeNull();
    } else {
      const message = outcome === "network" ? "Network error" : "Fixture rejected";
      // Keep visible literals ahead of the announcement assertion for a diagnostic first red.
      expect(dialog.textContent).toContain("Invalid");
      expect(dialog.textContent).toContain(message);
      const alert = dialog.querySelector('[role="alert"]');
      expect(alert, "Check failure must request an announcement").not.toBeNull();
      expect(alert.textContent).toBe(`Invalid${message}`);
    }
  });
});

describe.each(["openai", "anthropic"])("%s compatible Check without an API key", (variant) => {
  it("labels the key optional and posts no key", async () => {
    const fetch = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ valid: true }) }));
    vi.stubGlobal("fetch", fetch);
    await act(async () => root.render(React.createElement(AddCompatibleModal, {
      variant, isOpen: true, onClose: vi.fn(), onCreated: vi.fn(),
    })));
    const dialog = document.body.querySelector("dialog");
    expect(dialog.textContent).toContain("API key (optional)");
    expect(button(dialog, "Check").disabled).toBe(false);
    await act(async () => button(dialog, "Check").click());
    expect(fetch).toHaveBeenCalledTimes(1);
    const body = JSON.parse(fetch.mock.calls[0][1].body);
    expect(body).not.toHaveProperty("apiKey");
    expect(body.baseUrl).toBeTruthy();
    expect(dialog.textContent).toContain("Reachable");
    expect(dialog.textContent).toContain("No API key was sent, so no credential was verified.");
    expect(dialog.textContent).not.toContain("Valid");
  });
});

it("suggests a prefix, keeps operator edits and drops stale checks and keys when the endpoint changes", async () => {
  let resolve;
  vi.stubGlobal("fetch", vi.fn(() => new Promise((done) => { resolve = done; })));
  await act(async () => root.render(React.createElement(AddCompatibleModal, {
    variant: "openai", isOpen: true, onClose: vi.fn(), onCreated: vi.fn(),
  })));
  const dialog = document.querySelector("dialog");
  const type = async (input, value) => act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const name = dialog.querySelector('input[placeholder="OpenAI Compatible (Prod)"]');
  const prefix = dialog.querySelector('input[placeholder="oc-prod"]');
  const url = dialog.querySelector('input[placeholder="https://api.openai.com/v1"]');
  await type(name, "North Lab 2");
  expect(prefix.value).toBe("north-lab-2");
  await type(prefix, "private");
  await type(name, "South Lab 2");
  expect(prefix.value).toBe("private");

  await type(url, "https://example.test/v1");
  await act(async () => dialog.querySelector('[aria-label="API Type"]').click());
  await act(async () => [...dialog.querySelectorAll('[role="option"]')].find((el) => el.textContent.includes("Responses API")).click());
  expect(url.value).toBe("https://example.test/v1");
  expect(fetch).not.toHaveBeenCalled();
  const details = [...dialog.querySelectorAll("details")].find((item) => item.textContent.includes("Test endpoint"));
  expect(details.open).toBe(false);
  await act(async () => details.querySelector("summary").click());
  await type(dialog.querySelector('[type="password"]'), "fixture-key");
  await act(async () => button(dialog, "Check").click());
  await type(url, "https://other.test/v1");
  await act(async () => resolve({ ok: true, json: async () => ({ valid: true }) }));
  expect(dialog.querySelector('[type="password"]').value).toBe("");
  expect(dialog.textContent).not.toContain("Valid");
  expect(fetch).toHaveBeenCalledTimes(1);
});
