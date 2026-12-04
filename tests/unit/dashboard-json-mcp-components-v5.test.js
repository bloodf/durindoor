// @vitest-environment happy-dom
/**
 * MCP Gateway — the grants picker behind the keys page.
 *
 * The modal loads one key's grants before the operator can tick anything, and
 * the ways that read can fail are different facts. A refusal means the server
 * answered; a dropped connection means we never found out; an unreadable body
 * means the server answered with something we cannot read. Collapsing them
 * would either hide a real refusal or dress a network fault up as an answer.
 *
 * The failure that matters most is the one that must NOT look like success: a
 * failed read leaves the checkbox set empty, which reads exactly like "this key
 * grants nothing", and saving that would PUT an empty list and revoke every
 * instance the key could reach. So the modal blocks saving until the read
 * settles, and it keeps the original wording for each failure.
 *
 * The read is a bare request: the endpoint takes no JSON body, so it must not
 * claim to send one.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { within } from "@testing-library/dom";

import { GrantsModal } from "@/app/(dashboard)/dashboard/mcp-gateway/McpGatewayComponents.jsx";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const INSTANCES = [
  { id: "i1", slug: "jira-acme", kind: "http", transport: "http", url: "https://jira.example/mcp", enabled: true },
  { id: "i2", slug: "notion-main", kind: "http", transport: "http", url: "https://notion.example/mcp", enabled: true }
];
const GRANTS_URL = "/api/mcp-gateway/keys/k1";

function jsonResponse(body, { status = 200, statusText = "" } = {}) {
  return { ok: status >= 200 && status < 300, status, statusText, json: async () => body };
}

/** A body the server could not deliver as JSON: an HTML error page or an empty 204. */
function unreadableResponse({ status = 200, statusText = "" } = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText,
    json: async () => { throw new SyntaxError("Unexpected token < in JSON at position 0"); }
  };
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

let host;
let root;

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => { root.unmount(); });
  host.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function renderModal(props = {}) {
  await act(async () => {
    root.render(React.createElement(GrantsModal, {
      keyId: "k1",
      allInstances: INSTANCES,
      onClose: () => {},
      onSave: async () => true,
      ...props
    }));
  });
}

async function flush(ms = 5) {
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });
}

function modalText() {
  return document.body.textContent ?? "";
}

function checkboxes() {
  return [...document.body.querySelectorAll('input[type="checkbox"]')];
}

function saveButton() {
  return within(document.body).getByRole("button", { name: "Save grants" });
}

function retryButton() {
  return within(document.body).queryByRole("button", { name: "Retry" });
}

describe("MCP gateway grants modal JSON read (dashboard-json-mcp-components-v5)", () => {
  it("fills the picker from the key's grants and keeps the read a bare request", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ grants: ["i2"] }));
    vi.stubGlobal("fetch", fetchMock);

    await renderModal();
    await flush();

    expect(modalText()).toContain("Manage instance grants");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(GRANTS_URL);
    // The endpoint takes no JSON body, so the read must not claim to send one.
    const init = fetchMock.mock.calls[0][1];
    expect(init?.body).toBeUndefined();
    expect(new Headers(init?.headers).has("content-type")).toBe(false);

    const boxes = checkboxes();
    expect(boxes).toHaveLength(2);
    expect(boxes[0].checked).toBe(false);
    expect(boxes[1].checked).toBe(true);
    expect(modalText()).toContain("jira-acme");
    expect(modalText()).toContain("notion-main");
    expect(saveButton().disabled).toBe(false);
  });

  it("shows the server's own message when the gateway refuses the read", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(
      jsonResponse({ error: "key not found" }, { status: 404, statusText: "Not Found" })
    ));

    await renderModal();
    await flush();

    expect(modalText()).toContain("Current grants could not be loaded");
    expect(modalText()).toContain("key not found");
    // The picker must not stand in for the real grant set.
    expect(modalText()).not.toContain("jira-acme");
    // Saving here would PUT an empty grant list and revoke every grant.
    expect(saveButton().disabled).toBe(true);
    // A grants failure is not retryable from here; the operator reopens the modal.
    expect(retryButton()).toBeNull();
  });

  it("falls back to the fixed status label when a refusal carries no message", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(unreadableResponse({ status: 403, statusText: "Forbidden" })));

    await renderModal();
    await flush();

    expect(modalText()).toContain("Current grants could not be loaded");
    expect(modalText()).toContain("Failed to load grants (403)");
    expect(saveButton().disabled).toBe(true);
  });

  it("reports a dropped connection as a network fault, not an HTTP status", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));

    await renderModal();
    await flush();

    expect(modalText()).toContain("Failed to fetch");
    expect(modalText()).not.toContain("Failed to load grants (");
    expect(saveButton().disabled).toBe(true);
  });

  it("keeps the original tolerant parse: an unreadable success body yields an empty picker", async () => {
    // The raw fetch this replaced swallowed parse failures into {}, so an
    // unreadable body is an empty grant list — not an error, and not a stale
    // grant set either.
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(unreadableResponse({ status: 200 })));

    await renderModal();
    await flush();

    expect(modalText()).not.toContain("could not be loaded");
    expect(modalText()).toContain("jira-acme");
    expect(checkboxes().every((box) => !box.checked)).toBe(true);
  });

  it("treats a valid JSON null body as the failure the original read was", async () => {
    // A JSON null is a body, not a parse failure. The original read read
    // `body.grants` on it and failed, so it must not become an empty picker
    // that invites an empty save.
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse(null)));

    await renderModal();
    await flush();

    expect(modalText()).toContain("Current grants could not be loaded");
    expect(modalText()).not.toContain("jira-acme");
    expect(saveButton().disabled).toBe(true);
  });

  it("reports a refusal with a JSON null body the way the original read failed on it", async () => {
    // The original read did `body.error ?? ...` on the refusal body with no
    // guard, so a literal null body threw that property read's own TypeError
    // and the modal showed its message — neither a server message nor the
    // fixed status label. The expected text comes from performing the same
    // read here, so it tracks the engine's wording rather than a copy of it.
    let nullReadMessage;
    try { JSON.parse("null").error; } catch (readFailure) { nullReadMessage = readFailure.message; }
    expect(nullReadMessage).toEqual(expect.any(String));

    const onSave = vi.fn(async () => true);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(
      jsonResponse(null, { status: 500, statusText: "Internal Server Error" })
    ));

    await renderModal({ onSave });
    await flush();

    // The failure settles into the error state instead of escaping the read.
    expect(modalText()).not.toContain("Loading grants…");
    expect(modalText()).toContain("Current grants could not be loaded");
    expect(modalText()).toContain(`${nullReadMessage}. Grants cannot be changed until they load`);
    expect(modalText()).not.toContain("Failed to load grants (500)");
    expect(modalText()).not.toContain("Internal Server Error");
    // No picker stands in for the real grants, and nothing can be saved.
    expect(modalText()).not.toContain("jira-acme");
    expect(checkboxes()).toHaveLength(0);
    expect(saveButton().disabled).toBe(true);
    await act(async () => { saveButton().click(); });
    expect(onSave).not.toHaveBeenCalled();
    expect(retryButton()).toBeNull();
  });

  it("shows the loading state until the read settles and blocks saving meanwhile", async () => {
    const pending = deferred();
    vi.stubGlobal("fetch", vi.fn(() => pending.promise));

    await renderModal();
    await flush();
    expect(modalText()).toContain("Loading grants…");
    expect(saveButton().disabled).toBe(true);

    await act(async () => {
      pending.resolve(jsonResponse({ grants: ["i1"] }));
      await pending.promise;
    });
    await flush();

    expect(modalText()).not.toContain("Loading grants…");
    expect(checkboxes()[0].checked).toBe(true);
    expect(saveButton().disabled).toBe(false);
  });

  it("ignores a late answer from the key it stopped showing", async () => {
    const pending = new Map();
    vi.stubGlobal("fetch", vi.fn((url) => {
      const entry = deferred();
      pending.set(url, entry);
      return entry.promise;
    }));

    await renderModal({ keyId: "k1" });
    await flush();
    await renderModal({ keyId: "k2" });
    await flush();

    await act(async () => {
      pending.get("/api/mcp-gateway/keys/k2").resolve(jsonResponse({ grants: ["i2"] }));
      await pending.get("/api/mcp-gateway/keys/k2").promise;
    });
    await flush();
    expect(checkboxes()[1].checked).toBe(true);

    // The first key's read finally answers. It must not repaint the picker
    // with grants that belong to a key the operator is no longer editing.
    await act(async () => {
      pending.get("/api/mcp-gateway/keys/k1").resolve(jsonResponse({ grants: ["i1"] }));
      await pending.get("/api/mcp-gateway/keys/k1").promise;
    });
    await flush();
    expect(checkboxes()[1].checked).toBe(true);
    expect(checkboxes()[0].checked).toBe(false);
  });

  it("offers the instances retry when only the instance list failed", async () => {
    const onRetryInstances = vi.fn();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({ grants: ["i1"] })));

    await renderModal({ instancesError: "upstream down", onRetryInstances });
    await flush();

    expect(modalText()).toContain("Instances could not be loaded");
    expect(modalText()).not.toContain("Current grants could not be loaded");
    const retry = retryButton();
    expect(retry).not.toBeNull();
    await act(async () => { retry.click(); });
    expect(onRetryInstances).toHaveBeenCalledTimes(1);
  });
});
