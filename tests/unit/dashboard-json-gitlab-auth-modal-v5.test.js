// @vitest-environment happy-dom
/**
 * Rendered JSON-handling behavior of the GitLab Duo modal's token flow: the
 * request it sends, and what the operator sees when the reply is accepted,
 * rejected, null, empty or unreadable. Only the transport and the OAuth
 * sub-modal are replaced.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";

vi.mock("@/shared/components/OAuthModal", () => ({ default: () => null }));

import GitLabAuthModal from "@/shared/components/GitLabAuthModal.js";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const TOKEN = "glpat-fixture";

let container;
let root;
let onSuccess;
let onClose;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  onSuccess = vi.fn();
  onClose = vi.fn();
  vi.stubGlobal("fetch", vi.fn());
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** A real Response, so empty and malformed bodies fail the way they do in a browser. */
const reply = (body, status = 200, statusText = "") => new Response(body, { status, statusText });
const json = (value, status, statusText) => reply(JSON.stringify(value), status, statusText);
const parseFailure = async (body, status) => reply(body, status).json().then(
  () => { throw new Error("expected an unreadable body"); },
  (error) => error.message,
);

// Modal renders through createPortal into document.body.
const button = (label) => Array.from(document.querySelectorAll("button"))
  .find((node) => node.textContent.includes(label));
const field = (type) => document.querySelector(`input[type="${type}"]`);
const alertText = () => document.querySelector('[role="alert"]')?.textContent ?? null;

const click = (label) => act(async () => button(label).click());
const type = (node, value) => act(async () => {
  Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(node, value);
  node.dispatchEvent(new Event("input", { bubbles: true }));
});
// A parsed body settles over several macrotasks; wait for the loading state to end.
const settle = () => act(async () => {
  for (let tick = 0; tick < 10; tick += 1) await new Promise((resolve) => setTimeout(resolve, 0));
});

const open = async (props) => {
  await act(async () => root.render(React.createElement(GitLabAuthModal, { isOpen: true, onSuccess, onClose, ...props })));
  await click("Personal access token");
  await type(field("password"), `  ${TOKEN}  `);
};
const connect = async () => {
  await click("Connect");
  await settle();
};

const expectFailure = (message) => {
  expect(alertText()).toBe(message);
  expect(onSuccess).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
  // Loading is over and the typed token is still there for a retry.
  expect(button("Connect").disabled).toBe(false);
  expect(field("password").value).toBe(`  ${TOKEN}  `);
};
const expectConnected = () => {
  expect(onSuccess).toHaveBeenCalledTimes(1);
  expect(onClose).toHaveBeenCalledTimes(1);
  // Closing resets the form, so the token is gone from the document.
  expect(field("password")).toBeNull();
  expect(document.body.innerHTML).not.toContain(TOKEN);
};

describe("GitLabAuthModal token request", () => {
  it("keeps OAuth credentials in view and links optional setup to the selected instance", async () => {
    await act(async () => root.render(React.createElement(GitLabAuthModal, { isOpen: true, onSuccess, onClose })));
    await click("OAuth app");
    const setup = document.querySelector("dialog details");
    expect(setup.open).toBe(false);
    expect(setup.querySelector("input")).toBeNull();
    await type(field("text"), "https://git.example.test");
    await type(document.querySelector('input[placeholder="Your OAuth application client ID"]'), "custom-app");
    expect(button("Authorize").disabled).toBe(false);
    expect(setup.querySelector("a").href).toBe("https://git.example.test/-/profile/applications");
    expect(setup.querySelector("code").textContent).toMatch(/^http:\/\/localhost:\d+\/callback$/);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("posts the trimmed token with the default instance and closes on success", async () => {
    fetch.mockResolvedValue(json({ success: true }));
    await open();
    await connect();

    expect(fetch.mock.calls).toEqual([["/api/oauth/gitlab/pat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ provider: "gitlab", token: TOKEN, baseUrl: "https://gitlab.com" }),
    }]]);
    expectConnected();
  });

  it("keeps the provider ID and the self-hosted base URL in the body", async () => {
    fetch.mockResolvedValue(json({ success: true }));
    await open({ provider: "gitlab-duo" });
    await type(document.querySelector('input[type="text"]'), "  https://git.example.test  ");
    await connect();

    expect(JSON.parse(fetch.mock.calls[0][1].body))
      .toEqual({ provider: "gitlab-duo", token: TOKEN, baseUrl: "https://git.example.test" });
  });

  it("stays busy until the reply arrives and sends only once", async () => {
    let respond;
    fetch.mockReturnValue(new Promise((resolve) => { respond = resolve; }));
    await open();
    await click("Connect");

    expect(button("Connect").disabled).toBe(true);
    await click("Connect");
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(onSuccess).not.toHaveBeenCalled();

    await act(async () => respond(json({ success: true })));
    await settle();
    expectConnected();
  });

  it("shows the server's rejection, then lets a retry succeed", async () => {
    fetch.mockResolvedValueOnce(json({ error: "GitLab token verification failed" }, 401, "Unauthorized"));
    await open();
    await connect();
    expectFailure("GitLab token verification failed");

    fetch.mockResolvedValueOnce(json({ success: true }));
    await connect();
    expect(alertText()).toBeNull();
    expectConnected();
  });

  it.each([
    ["no error field", {}],
    ["an empty error", { error: "" }],
    ["a bare string", "nope"],
  ])("uses the fixed label, not the status text, for a rejection with %s", async (_name, body) => {
    fetch.mockResolvedValue(json(body, 502, "Bad Gateway"));
    await open();
    await connect();
    expectFailure("Authentication failed");
  });

  it.each([
    ["a malformed 200", "<html>", 200],
    ["a malformed 500", "<html>", 500],
    ["an empty 200", "", 200],
    ["an empty 401", "", 401],
    ["a 204", null, 204],
    ["a 205", null, 205],
  ])("treats %s as a failure and reports the parse error", async (_name, body, status) => {
    const message = await parseFailure(body, status);
    fetch.mockResolvedValue(reply(body, status));
    await open();
    await connect();
    expectFailure(message);
  });

  it("connects on a successful JSON null body", async () => {
    fetch.mockResolvedValue(json(null));
    await open();
    await connect();
    expectConnected();
  });

  it("still fails on a rejected JSON null body without inventing a label", async () => {
    fetch.mockResolvedValue(json(null, 500, "Internal Server Error"));
    await open();
    await connect();
    expectFailure("Cannot read properties of null (reading 'error')");
  });

  it.each([
    ["a network failure", new TypeError("Failed to fetch")],
    ["an aborted request", new DOMException("The operation was aborted.", "AbortError")],
  ])("reports %s with its own message", async (_name, failure) => {
    fetch.mockRejectedValue(failure);
    await open();
    await connect();
    expectFailure(failure.message);
  });
});
