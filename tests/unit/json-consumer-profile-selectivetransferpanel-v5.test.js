// @vitest-environment happy-dom
/**
 * #2305: the profile selective-transfer panel routes every action through the shared JSON
 * client. These tests drive the real panel over a mocked transport: one POST per action with
 * the unchanged body and Content-Type, an HTTP failure keeps the endpoint's structured error
 * body (and the panel's own label when that body carries no `error`), a malformed or empty
 * body never passes as a successful transfer, a JSON `null` body stays null instead of being
 * masked by an empty default, and the prompt still closes so the operator can retry.
 */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import SelectiveTransferPanel from "@/app/(dashboard)/dashboard/profile/SelectiveTransferPanel.jsx";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const PATH = "/api/settings/database/selective";
const CATALOG = {
  providers: [{ id: "prov-1", name: "OpenAI" }],
  combos: [{ id: "combo-1", name: "Fast + Cheap" }],
};
const BUNDLE = {
  providerConnections: [{ id: "prov-1", currentName: "OpenAI", action: "update" }],
  combos: [{ id: "combo-1", finalName: "Fast + Cheap", action: "update" }],
};

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

let host, root, transport, respond;
beforeEach(() => {
  respond = vi.fn(async () => json(CATALOG));
  transport = vi.fn((path, init) => respond(path, init));
  vi.stubGlobal("fetch", transport);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  document.querySelectorAll("dialog").forEach((node) => node.remove());
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const render = () => act(async () => root.render(React.createElement(SelectiveTransferPanel)));
const button = (name) => [...document.querySelectorAll("button")].find((node) => node.textContent.trim() === name);
const click = (name) => act(async () => button(name)?.click());
const passwordField = () => [...document.querySelectorAll("input")].find((node) => node.type === "password");
const statusText = () => host.querySelector("[role=status]")?.textContent || "";
const type = (input, value) => act(async () => {
  Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(input, value);
  input.dispatchEvent(new window.Event("input", { bubbles: true }));
});
/** Fills the dashboard-password prompt and submits it, exactly like the operator does. */
const confirmPassword = async (value = "hunter2") => {
  const input = passwordField();
  expect(input).not.toBeNull();
  await type(input, value);
  const submit = button("Continue");
  expect(submit).toBeTruthy();
  expect(submit.disabled).toBe(false);
  await act(async () => { submit.click(); });
  if (!transport.mock.calls.length) {
    // happy-dom does not always run the form's submit default action.
    await act(async () => {
      document.querySelector("form").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
    });
  }
};
const requestOf = (index = 0) => {
  const [path, init] = transport.mock.calls[index];
  return { path, init, body: JSON.parse(init.body) };
};
const rowInput = (name) => {
  const label = [...document.querySelectorAll("label")].find((node) => node.textContent.trim().startsWith(name));
  return label ? document.getElementById(label.htmlFor) : null;
};

it("posts the catalog action with the panel's unchanged JSON contract", async () => {
  await render();
  await click("Load transfer catalog");
  await confirmPassword("hunter2");
  await vi.waitFor(() => expect(host.textContent).toContain("OpenAI"));

  expect(transport).toHaveBeenCalledTimes(1);
  const { path, init, body } = requestOf();
  expect(path).toBe(PATH);
  expect(init.method).toBe("POST");
  expect(init.headers).toEqual({ "Content-Type": "application/json" });
  expect(body).toEqual({ action: "catalog", password: "hunter2", selection: { providers: [], combos: [] } });
  expect(host.textContent).toContain("Fast + Cheap");
});

it("closes the password prompt while the request is in flight", async () => {
  let release;
  respond = vi.fn(() => new Promise((resolve) => { release = resolve; }));
  await render();
  await click("Load transfer catalog");
  await confirmPassword("hunter2");
  expect(passwordField()).toBeUndefined();

  await act(async () => release(json(CATALOG)));
  await vi.waitFor(() => expect(host.textContent).toContain("OpenAI"));
});

it("shows the endpoint's structured error and lets the operator retry", async () => {
  respond = vi.fn()
    .mockImplementationOnce(async () => json({ error: "Unauthorized: CLI token + password or JWT session + password required" }, 401))
    .mockImplementation(async () => json(CATALOG));
  await render();
  await click("Load transfer catalog");
  await confirmPassword("hunter2");
  await vi.waitFor(() => expect(statusText()).toContain("Unauthorized: CLI token + password"));
  expect(host.textContent).not.toContain("OpenAI");
  expect(button("Load transfer catalog")).toBeTruthy();

  await click("Load transfer catalog");
  await confirmPassword("hunter2");
  await vi.waitFor(() => expect(host.textContent).toContain("OpenAI"));
  expect(transport).toHaveBeenCalledTimes(2);
  expect(requestOf(1).body).toEqual({
    action: "catalog", password: "hunter2", selection: { providers: [], combos: [] },
  });
});

it.each([
  ["a JSON body without an error field", async () => json({ detail: "boom" }, 500)],
  ["a non-JSON failure body", async () => new Response("<html>bad gateway</html>", { status: 502 })],
])("keeps the panel's fixed label for %s", async (_label, reply) => {
  respond = vi.fn(reply);
  await render();
  await click("Load transfer catalog");
  await confirmPassword("hunter2");
  await vi.waitFor(() => expect(statusText()).toBe("Selective transfer failed"));
  expect(host.textContent).not.toContain("OpenAI");
});

it.each([
  ["malformed", async () => new Response("{not json", { status: 200 })],
  ["empty", async () => new Response("", { status: 200 })],
  ["204", async () => new Response(null, { status: 204 })],
  ["205", async () => new Response(null, { status: 205 })],
])("never reports a %s body as a successful transfer", async (_label, reply) => {
  respond = vi.fn(reply);
  await render();
  await click("Load transfer catalog");
  await confirmPassword("hunter2");
  await vi.waitFor(() => expect(statusText()).toContain("JSON"));
  expect(host.textContent).not.toContain("OpenAI");
  expect(button("Load transfer catalog")).toBeTruthy();
});

it("keeps a JSON null body distinct from a malformed body", async () => {
  respond = vi.fn(async () => json(null));
  await render();
  await click("Load transfer catalog");
  await confirmPassword("hunter2");
  await vi.waitFor(() => expect(transport).toHaveBeenCalledTimes(1));
  expect(statusText()).toBe("");
  expect(host.textContent).not.toContain("OpenAI");
  expect(button("Load transfer catalog")).toBeTruthy();
});

it("cancels the password prompt without sending a request", async () => {
  await render();
  await click("Load transfer catalog");
  expect(passwordField()).toBeTruthy();
  await click("Cancel");
  expect(passwordField()).toBeUndefined();
  expect(transport).not.toHaveBeenCalled();
  expect(statusText()).toBe("");
});

it("previews the selected rows through the same JSON action", async () => {
  respond = vi.fn(async (_path, init) => {
    const { action } = JSON.parse(init.body);
    if (action === "catalog") return json(CATALOG);
    return json({ ...BUNDLE, secretsIncluded: false });
  });
  await render();
  await click("Load transfer catalog");
  await confirmPassword("hunter2");
  await vi.waitFor(() => expect(host.textContent).toContain("OpenAI"));

  await act(async () => rowInput("OpenAI").click());
  await click("Preview");
  await confirmPassword("hunter2");
  await vi.waitFor(() => expect(statusText()).toContain("Preview: 1 providers, 1 combos. Credentials excluded."));

  expect(transport).toHaveBeenCalledTimes(2);
  expect(requestOf(1).body).toEqual({
    action: "preview", password: "hunter2", includeSecrets: true, selection: { providers: ["prov-1"], combos: [] },
  });
});

it("keeps the credential export behind its confirmation and acknowledgment", async () => {
  const blobs = [];
  const downloads = [];
  const createObjectURL = vi.fn((blob) => { blobs.push(blob); return "blob:durindoor"; });
  const revokeObjectURL = vi.fn();
  Object.assign(URL, { createObjectURL, revokeObjectURL });
  vi.spyOn(window.HTMLAnchorElement.prototype, "click").mockImplementation(function () {
    downloads.push({ name: this.download, href: this.href });
  });
  respond = vi.fn(async (_path, init) => {
    const { action } = JSON.parse(init.body);
    if (action === "catalog") return json(CATALOG);
    return json(BUNDLE);
  });
  await render();
  await click("Load transfer catalog");
  await confirmPassword("hunter2");
  await vi.waitFor(() => expect(host.textContent).toContain("OpenAI"));

  await act(async () => rowInput("Include credentials").click());
  await click("Export selected");
  expect(button("Include credentials")).toBeTruthy();
  await click("Include credentials");
  await confirmPassword("hunter2");
  await vi.waitFor(() => expect(downloads).toHaveLength(1));

  expect(requestOf(1).body).toEqual({
    action: "export", password: "hunter2", includeSecrets: true, acknowledgeSecretExport: true,
    selection: { providers: [], combos: [] },
  });
  expect(downloads[0].name).toMatch(/^durindoor-selective-transfer-.*\.json$/);
  expect(createObjectURL).toHaveBeenCalledTimes(1);
  expect(revokeObjectURL).toHaveBeenCalledWith("blob:durindoor");
  await expect(blobs[0].text()).resolves.toBe(JSON.stringify(BUNDLE, null, 2));
});
