// @vitest-environment happy-dom
/**
 * Mounts the real CodexProfileControls over a mocked fetch and pins its JSON contract:
 * request shapes, HTTP versus parse versus network errors, empty bodies, retry and cancellation.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { StrictMode, act, createElement as h } from "react";
import { createRoot } from "react-dom/client";

const Controls = (await import("@/app/(dashboard)/dashboard/cli-tools/components/CodexProfileControls.js")).default;

const URL_PATH = "/api/cli-tools/codex-profiles";
const LOAD_FAILED = "Could not load profiles. Retry.";
const SAVE_FAILED = "Could not save profile. Retry.";
const profile = { name: "work", model: "p/main", contextWindow: 256000, command: "codex -p work" };

const json = (body, status = 200) => Response.json(body, { status });
const raw = (body, status = 200) => new Response(body, { status });
const list = () => json({ profiles: [profile] });

let root, host;
const text = () => document.body.textContent;
const alertText = () => document.querySelector('[role="alert"]')?.textContent ?? "";
const button = (label) => Array.from(document.querySelectorAll("button")).find((el) => el.textContent.trim() === label);
const click = async (el) => {
  expect(el).toBeTruthy();
  await act(async () => { el.click(); });
};
const render = async (element = h(Controls)) => {
  await act(async () => root.render(element));
};
const remount = async () => {
  await act(async () => root.unmount());
  root = createRoot(host);
};
const openEdit = () => click(document.querySelector('[aria-label="Edit profile work"]'));
const inputForLabel = (labelText) => {
  const label = Array.from(document.querySelectorAll("label")).find(
    (el) => el.textContent.replace(/\s*\*$/, "").trim() === labelText,
  );
  expect(label).toBeTruthy();
  const id = label.getAttribute("for");
  expect(id).toBeTruthy();
  const control = document.getElementById(id);
  expect(control).toBeInstanceOf(HTMLInputElement);
  return control;
};
const setInputValue = async (input, value) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const submit = async () => {
  await act(async () => {
    document.querySelector("form").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
};
const deferred = () => {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
};

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  vi.stubGlobal("fetch", vi.fn(async () => list()));
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe("profile list read", () => {
  it("sends a bare abortable GET and renders the rows", async () => {
    await render();
    expect(fetch.mock.calls).toHaveLength(1);
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe(URL_PATH);
    expect(Object.keys(init)).toEqual(["signal"]);
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(text()).toContain("codex -p work");
    expect(text()).not.toContain("Loading profiles…");
  });

  it("shows the empty state only for an explicit empty list", async () => {
    fetch.mockImplementationOnce(async () => json({ profiles: [] }));
    await render();
    expect(text()).toContain("No profiles yet");
  });

  it.each([
    ["missing list", () => json({}), LOAD_FAILED],
    ["non-array list", () => json({ profiles: {} }), LOAD_FAILED],
    ["null row", () => json({ profiles: [null] }), LOAD_FAILED],
    ["duplicate row", () => json({ profiles: [profile, profile] }), LOAD_FAILED],
    ["invalid command", () => json({ profiles: [{ ...profile, command: {} }] }), LOAD_FAILED],
    ["invalid context", () => json({ profiles: [{ ...profile, contextWindow: {} }] }), "Context window"],
    ["server error body", () => json({ error: "Read refused" }, 500), "Read refused"],
    ["error body without a message", () => json({}, 500), LOAD_FAILED],
    ["string error body", () => json("nope", 502), LOAD_FAILED],
    ["null error body", () => json(null, 500), "reading 'error'"],
    ["null success body", () => json(null), "reading 'profiles'"],
    ["malformed success body", () => raw("<html>"), "JSON"],
    ["malformed error body", () => raw("<html>", 500), "JSON"],
    ["empty success body", () => raw(""), "JSON"],
    ["204", () => raw(null, 204), "JSON"],
    ["205", () => raw(null, 205), "JSON"],
  ])("reports a %s without faking an empty list, then retries", async (_label, response, message) => {
    fetch.mockImplementationOnce(async () => response());
    await render();
    expect(alertText()).toContain(message);
    expect(text()).not.toContain("No profiles yet");
    expect(text()).not.toContain("Loading profiles…");
    expect(button("Add profile").disabled).toBe(true);
    await click(button("Add profile"));
    expect(document.querySelector("form")).toBeNull();
    await click(button("Retry profiles"));
    expect(button("Add profile").disabled).toBe(false);
    expect(alertText()).toBe("");
    expect(text()).toContain("codex -p work");
  });

  it("shows a network failure as itself, not as the fixed HTTP label", async () => {
    fetch.mockImplementationOnce(async () => { throw new TypeError("Failed to fetch"); });
    await render();
    expect(alertText()).toContain("Failed to fetch");
    expect(text()).not.toContain(LOAD_FAILED);
  });

  it("aborts on unmount and never reads the late response body", async () => {
    const pending = deferred();
    fetch.mockImplementationOnce(() => pending.promise);
    await render();
    const { signal } = fetch.mock.calls[0][1];
    expect(signal.aborted).toBe(false);
    await remount();
    expect(signal.aborted).toBe(true);
    const late = list();
    const read = vi.spyOn(late, "json");
    await act(async () => pending.resolve(late));
    expect(read).not.toHaveBeenCalled();
    expect(text()).not.toContain("codex -p work");
  });

  it("ignores a superseded read that settles after the current one", async () => {
    const stale = deferred();
    fetch.mockImplementationOnce(() => stale.promise);
    await render(h(StrictMode, null, h(Controls)));
    expect(fetch.mock.calls).toHaveLength(2);
    expect(fetch.mock.calls[0][1].signal.aborted).toBe(true);
    await act(async () => stale.resolve(json({ error: "Stale failure" }, 500)));
    expect(alertText()).toBe("");
    expect(text()).toContain("codex -p work");
  });
});

describe("profile mutations", () => {
  it("uses a /v-compatible profile name pattern and submits a valid new profile", async () => {
    await render();
    await click(button("Add profile"));
    const nameInput = inputForLabel("Profile name");
    const modelInput = inputForLabel("Profile model");
    const pattern = nameInput.getAttribute("pattern");
    expect(pattern).toBe("[a-zA-Z0-9_\\-]+");

    let vRegex;
    let uRegex;
    expect(() => {
      vRegex = new RegExp(`^(?:${pattern})$`, "v");
      uRegex = new RegExp(`^(?:${pattern})$`, "u");
    }).not.toThrow();

    for (const regex of [vRegex, uRegex]) {
      expect(regex.test("work-fast_1")).toBe(true);
      expect(regex.test("alpha-09")).toBe(true);
      expect(regex.test("bad space")).toBe(false);
      expect(regex.test("bad/name")).toBe(false);
    }

    await setInputValue(nameInput, "work-fast_1");
    await setInputValue(modelInput, "p/fast");
    fetch.mockImplementationOnce(async () =>
      json({ profile: { name: "work-fast_1", model: "p/fast", contextWindow: null, command: "codex -p work-fast_1" } }),
    );
    await submit();

    expect(fetch.mock.calls.at(-1)).toEqual([URL_PATH, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "work-fast_1", model: "p/fast", contextWindow: null }),
    }]);
    expect(text()).toContain("codex -p work-fast_1");
    expect(text()).toContain("Profile saved.");
    expect(document.querySelector("form")).toBeNull();
  });

  it("keeps the POST and DELETE request shapes", async () => {
    await render();
    await openEdit();
    fetch.mockImplementationOnce(async () => json({ profile: { ...profile, model: "p/next" } }));
    await submit();
    expect(fetch.mock.calls.at(-1)).toEqual([URL_PATH, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "work", model: "p/main", contextWindow: 256000 }),
    }]);
    expect(text()).toContain("p/next");
    expect(text()).toContain("Profile saved.");

    await click(document.querySelector('[aria-label="Delete profile work"]'));
    // A null success body still deletes: DELETE never read a field from it.
    fetch.mockImplementationOnce(async () => json(null));
    await click(button("Delete profile"));
    expect(fetch.mock.calls.at(-1)).toEqual([URL_PATH, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "work" }),
    }]);
    expect(text()).toContain("Profile deleted.");
    expect(text()).toContain("Restart or reopen Codex manually");
    expect(text()).toContain("No profiles yet");
  });

  const failures = [
    ["server error body", () => json({ error: "Write refused" }, 409), "Write refused"],
    ["error body without a message", () => json({}, 500), SAVE_FAILED],
    ["null error body", () => json(null, 500), "reading 'error'"],
    ["malformed success body", () => raw("{"), "JSON"],
    ["malformed error body", () => raw("<html>", 500), "JSON"],
    ["empty success body", () => raw(""), "JSON"],
    ["204", () => raw(null, 204), "JSON"],
    ["network failure", () => { throw new TypeError("Failed to fetch"); }, "Failed to fetch"],
  ];

  it("prevents accidental replacement and validates within the active form", async () => {
    await render();
    await click(button("Add profile"));
    const name = inputForLabel("Profile name");
    const model = inputForLabel("Profile model");
    await setInputValue(name, "WORK");
    await setInputValue(model, "p/new");
    await submit();
    expect(alertText()).toContain("already exists");
    await setInputValue(name, "config");
    await submit();
    expect(alertText()).toContain("reserved");
    await setInputValue(name, "new");
    await setInputValue(model, "   ");
    await submit();
    expect(document.querySelector('form [role="alert"]').textContent).toContain("model ID");
    expect(fetch).toHaveBeenCalledTimes(1);
    await click(document.querySelector('[aria-label="Close"]'));
    expect(alertText()).toBe("");
    await openEdit();
    expect(alertText()).toBe("");
  });

  it.each([
    ...failures,
    ["missing profile", () => json({}), SAVE_FAILED],
    ["null profile", () => json({ profile: null }), SAVE_FAILED],
    ["wrong name", () => json({ profile: { ...profile, name: "other" } }), SAVE_FAILED],
    ["invalid model", () => json({ profile: { ...profile, model: {} } }), SAVE_FAILED],
    ["empty model", () => json({ profile: { ...profile, model: "" } }), SAVE_FAILED],
    ["explicit failure", () => json({ success: false, profile }), SAVE_FAILED],
  ])("keeps the draft on a save %s and allows resubmitting", async (_label, response, message) => {
    await render();
    await openEdit();
    fetch.mockImplementationOnce(async () => response());
    await submit();
    expect(alertText()).toContain(message);
    expect(document.querySelector("form")).toBeTruthy();
    expect(document.querySelectorAll('[role="alert"]')).toHaveLength(1);
    expect(document.querySelector('form [role="alert"]')).toBeTruthy();
    expect(text()).toContain("codex -p work");
    expect(text()).not.toContain("Profile saved.");
    expect(button("Save profile").disabled).toBe(false);
    fetch.mockImplementationOnce(async () => json({ profile }));
    await submit();
    expect(text()).toContain("Profile saved.");
    expect(document.querySelector("form")).toBeNull();
  });

  it.each(failures)("keeps the profile on a delete %s", async (_label, response, message) => {
    await render();
    await click(document.querySelector('[aria-label="Delete profile work"]'));
    fetch.mockImplementationOnce(async () => response());
    await click(button("Delete profile"));
    expect(document.querySelector('[role="document"] [role="alert"]').textContent).toContain(message);
    expect(text()).toContain("codex -p work");
    expect(text()).not.toContain("Profile deleted.");
    expect(button("Delete profile").disabled).toBe(false);
    await click(button("Cancel"));
    expect(alertText()).toBe("");
    expect(button("Retry profiles")).toBeUndefined();
  });
});
