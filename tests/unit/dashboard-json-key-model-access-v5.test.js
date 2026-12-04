// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { fireEvent, within } from "@testing-library/dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ApiKeyModelAccessModal from "../../src/app/(dashboard)/dashboard/endpoint/ApiKeyModelAccessModal.js";

vi.mock("@/store/settingsStore", () => {
  const store = (selector) => selector({ settings: { requireApiKey: true } });
  store.getState = () => ({ fetchSettings: async () => ({ requireApiKey: true }) });
  return { default: store };
});
vi.mock("@/shared/ui/v5/production/uiVersion.js", () => ({ useUiV5: () => true }));

const FIXED = "Failed to save model access rules.";
const INCOMPLETE = "The saved key response was incomplete. Retry.";
const apiKey = { id: "key-1", name: "Build harness", policy: { modelAccess: { mode: "deny", patterns: ["openai/*"] } } };
const savedKey = { id: "key-1", name: "Build harness", policy: apiKey.policy };
const respond = (status, body) => new Response(body, { status });
const respondJson = (status, value) => respond(status, JSON.stringify(value));

/**
 * The former reader did `data.error` on a parsed JSON `null`, which raised a TypeError whose text
 * reached the user. Derive that runtime message instead of hardcoding an engine-specific string.
 */
const nullBodyTypeError = (() => {
  try {
    const body = null;
    return body.error;
  } catch (error) {
    return error;
  }
})();

let root, container, onSave, onClose;
const button = (name) => within(document.body).getByRole("button", { name, exact: true });
// The rule field and the form line both show the failure, so every alert must carry one message.
const alertTexts = () => within(document.body).queryAllByRole("alert").map((node) => node.textContent);
const expectAlert = (message) => {
  const texts = alertTexts();
  expect(texts.length).toBeGreaterThan(0);
  for (const text of texts) expect(text).toBe(message);
};
const clickSave = () => act(async () => { fireEvent.click(button("Save")); });

beforeEach(async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal("fetch", vi.fn());
  onSave = vi.fn();
  onClose = vi.fn();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(React.createElement(ApiKeyModelAccessModal, { apiKey, onSave, onClose })));
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("key model access save through the shared JSON client", () => {
  it("sends the same PUT and hands the saved key back", async () => {
    fetch.mockResolvedValue(respondJson(200, { key: savedKey }));
    await clickSave();
    expect(fetch.mock.calls).toEqual([["/api/keys/key-1", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ modelAccess: { mode: "deny", patterns: ["openai/*"] } }),
    }]]);
    expect(onSave.mock.calls).toEqual([[savedKey]]);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(alertTexts()).toEqual([]);
  });

  it.each([
    ["malformed", () => respond(200, "not json")],
    ["empty", () => respond(200, "")],
    ["null", () => respond(200, "null")],
    ["204", () => respond(204, null)],
    ["205", () => respond(205, null)],
    ["keyless", () => respondJson(200, {})],
    ["another key's", () => respondJson(200, { key: { id: "key-2" } })],
  ])("rejects a %s success response as incomplete", async (_label, response) => {
    fetch.mockResolvedValue(response());
    await clickSave();
    expectAlert(INCOMPLETE);
    expect(onSave).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it.each([
    ["the route error", () => respondJson(403, { error: "Updating an API key requires an operator session" }), "Updating an API key requires an operator session"],
    ["an error object without a message", () => respondJson(500, {}), FIXED],
    ["a blank error", () => respondJson(500, { error: "" }), FIXED],
    ["a malformed body", () => respond(502, "<html>bad gateway</html>"), FIXED],
    ["an empty body", () => respond(503, ""), FIXED],
    ["a null body", () => respond(500, "null"), nullBodyTypeError.message],
  ])("reports %s on an HTTP failure", async (_label, response, message) => {
    fetch.mockResolvedValue(response());
    await clickSave();
    expectAlert(message);
    // A literal null body keeps the runtime TypeError the old reader raised, never the fixed label.
    if (message === nullBodyTypeError.message) {
      expect(nullBodyTypeError).toBeInstanceOf(TypeError);
      expect(alertTexts()).not.toContain(FIXED);
    }
    expect(onSave).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it.each([
    ["a network failure", new TypeError("Failed to fetch"), "Failed to fetch"],
    ["an abort", new DOMException("The operation was aborted.", "AbortError"), "The operation was aborted."],
    ["a failure without a message", new Error(""), FIXED],
  ])("keeps the transport message for %s", async (_label, failure, message) => {
    fetch.mockRejectedValue(failure);
    await clickSave();
    expectAlert(message);
    expect(onSave).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("sends one request while pending, then clears the error and saves on retry", async () => {
    let release;
    fetch.mockReturnValueOnce(new Promise((resolve) => { release = resolve; }));
    await clickSave();
    expect(button("Save").disabled).toBe(true);
    expect(button("Cancel").disabled).toBe(true);
    await clickSave();
    expect(fetch).toHaveBeenCalledTimes(1);
    await act(async () => release(respondJson(500, { error: "Failed to update key" })));
    expectAlert("Failed to update key");
    expect(button("Save").disabled).toBe(false);
    expect(button("Cancel").disabled).toBe(false);
    fetch.mockResolvedValueOnce(respondJson(200, { key: savedKey }));
    await clickSave();
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(alertTexts()).toEqual([]);
    expect(onSave.mock.calls).toEqual([[savedKey]]);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
