// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import MediaProviderDetailPage from "@/app/(dashboard)/dashboard/media-providers/[kind]/[id]/page.js";

const nav = vi.hoisted(() => ({ params: {}, push: null }));

// Only the page's own JSON flows are under test; child surfaces own their requests.
vi.mock("next/navigation", () => ({
  useParams: () => nav.params,
  useRouter: () => ({ push: nav.push }),
  notFound: () => "page-not-found",
}));
vi.mock("next/link", () => ({ default: ({ children }) => children }));
vi.mock("@/shared/ui/components/Button.jsx", () => ({ default: ({ children, onClick, disabled }) => React.createElement("button", { type: "button", onClick, disabled }, children) }));
vi.mock("@/shared/ui/components/Badge.jsx", () => ({ Badge: ({ children }) => React.createElement("span", null, children) }));
vi.mock("@/shared/ui/components/ConfirmDialog.jsx", () => ({
  default: ({ open, onConfirm, pending }) => (open ? React.createElement("button", { type: "button", "data-testid": "confirm", disabled: pending, onClick: onConfirm }, "Confirm delete") : null),
}));
vi.mock("@/shared/ui/components/ProviderLogo.jsx", () => ({ ProviderLogo: () => null }));
const editor = vi.hoisted(() => ({}));
vi.mock("@/shared/components", () => {
  function Editor({ isOpen, node, onSaved }) {
    return isOpen ? React.createElement("button", { onClick: () => onSaved(editor.result) }, "Save " + node.name) : null;
  }
  return { AddCustomEmbeddingModal: Editor, AddSystemoneCompatibleModal: Editor, NoAuthProxyCard: () => null, ProviderInfoCard: () => null };
});
vi.mock("@/app/(dashboard)/dashboard/providers/components/ConnectionsCard", () => ({ default: () => null }));
vi.mock("@/app/(dashboard)/dashboard/providers/components/ModelsCard", () => ({ default: () => null }));
vi.mock("@/app/(dashboard)/dashboard/media-providers/[kind]/[id]/components/exampleShared", () => ({ KIND_EXAMPLE_CONFIG: {} }));
vi.mock("@/app/(dashboard)/dashboard/media-providers/[kind]/[id]/components/EmbeddingExampleCard", () => ({ EmbeddingExampleCard: () => null }));
vi.mock("@/app/(dashboard)/dashboard/media-providers/[kind]/[id]/components/TtsExampleCard", () => ({ TtsExampleCard: () => null }));
vi.mock("@/app/(dashboard)/dashboard/media-providers/[kind]/[id]/components/GenericExampleCard", () => ({ GenericExampleCard: () => null }));
vi.mock("@/app/(dashboard)/dashboard/media-providers/[kind]/[id]/components/SttExampleCard", () => ({ SttExampleCard: () => null }));

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const ID = "custom-embedding-one";
const FALLBACK = "Failed to delete custom embedding node";
const NODES = { nodes: [{ id: ID, name: "My Embedder", prefix: "mine" }] };

/** The part of a Response the page may consume; `text` is parsed like a real body. */
const reply = (status, text, statusText = "Server Said No") => ({
  ok: status >= 200 && status < 300,
  status,
  statusText,
  json: vi.fn(() => Promise.resolve().then(() => JSON.parse(text))),
});
const json = (status, body) => reply(status, JSON.stringify(body));

let host;
let root;
let fetchMock;

beforeEach(() => {
  nav.params = { kind: "embedding", id: ID };
  nav.push = vi.fn();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const render = () => act(async () => root.render(React.createElement(MediaProviderDetailPage)));
const title = () => host.querySelector("h1")?.textContent;
const button = (label) => [...host.querySelectorAll("button")].find((node) => node.textContent === label);
const confirm = () => host.querySelector('[data-testid="confirm"]');
const alertText = () => host.querySelector('[role="alert"]')?.textContent;
const click = (node) => act(async () => node.click());

describe("media provider detail custom node read", () => {
  const load = async (response) => {
    fetchMock.mockResolvedValueOnce(response);
    await render();
  };

  it("sends the original no-store read and shows the matching node", async () => {
    await load(json(200, NODES));
    expect(fetchMock.mock.calls).toEqual([["/api/provider-nodes", { cache: "no-store" }]]);
    expect(title()).toBe("My Embedder");
  });

  it("applies a parsed rejection body the same way as a success", async () => {
    await load(json(500, NODES));
    expect(title()).toBe("My Embedder");
  });

  it.each([
    ["success without nodes", json(200, {})],
    ["rejection without nodes", json(401, { error: "Unauthorized" })],
    ["malformed success body", reply(200, "<html>")],
    ["malformed rejection body", reply(502, "<html>")],
    ["JSON null success body", reply(200, "null")],
    ["JSON null rejection body", reply(500, "null")],
    ["empty 204 body", reply(204, "")],
    ["empty 205 body", reply(205, "")],
  ])("ends loading on not-found for a %s", async (_name, response) => {
    await load(response);
    expect(response.json).toHaveBeenCalledTimes(1);
    expect(host.textContent).toBe("page-not-found");
  });

  it.each([
    ["network failure", new TypeError("Failed to fetch")],
    ["abort", new DOMException("The operation was aborted.", "AbortError")],
  ])("ends loading on not-found after a %s", async (_name, rejection) => {
    fetchMock.mockRejectedValueOnce(rejection);
    await render();
    expect(host.textContent).toBe("page-not-found");
  });

  it("stays loading until the read settles and ignores a stale reply", async () => {
    const pending = [];
    fetchMock.mockImplementation(() => new Promise((resolve) => pending.push(resolve)));
    await render();
    expect(host.textContent).toBe("Loading...");

    nav.params = { kind: "embedding", id: "custom-embedding-two" };
    await render();
    await act(async () => pending[0](json(200, NODES)));
    expect(host.textContent).toBe("Loading...");

    await act(async () => pending[1](json(200, { nodes: [{ id: "custom-embedding-two", name: "Second", prefix: "two" }] })));
    expect(title()).toBe("Second");
  });
});

describe("media provider detail custom node edit", () => {
  const original = { id: "systemone-compatible-one", name: "Original", prefix: "old" };
  const updated = { ...original, name: "Updated", prefix: "new" };
  const read = ["/api/provider-nodes", { cache: "no-store" }];

  async function edit(result) {
    nav.params = { kind: "systemone", id: original.id };
    fetchMock.mockResolvedValueOnce(json(200, { nodes: [original] }));
    await render();
    await click(button("Edit"));
    editor.result = result;
  }

  it("uses matching saved metadata immediately without another request", async () => {
    await edit(updated);
    await click(button("Save Original"));
    expect(title()).toBe("Updated");
    expect(host.textContent).toContain("Custom · new");
    expect(fetchMock.mock.calls).toEqual([read]);
  });

  it("keeps the confirmed node after a 204 and reopens with the refreshed details", async () => {
    await edit(undefined);
    let resolve;
    fetchMock.mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
    await click(button("Save Original"));
    expect(title()).toBe("Original");
    expect(button("Save Original")).toBeUndefined();
    expect(button("Edit").disabled).toBe(true);
    expect(button("Delete").disabled).toBe(true);
    await act(async () => resolve(json(200, { nodes: [updated] })));
    expect(title()).toBe("Updated");
    expect(button("Delete").disabled).toBe(false);
    await click(button("Edit"));
    expect(button("Save Updated")).toBeTruthy();
    expect(fetchMock.mock.calls).toEqual([read, read]);
  });

  it.each([
    ["missing node", json(200, { nodes: [NODES.nodes[0]] })],
    ["malformed body", reply(200, "<html>")],
    ["HTTP refusal", json(500, { nodes: [updated] })],
  ])("retries only the catalog after mismatched save metadata and a %s", async (_label, response) => {
    await edit(NODES.nodes[0]);
    fetchMock.mockResolvedValueOnce(response);
    await click(button("Save Original"));
    expect(title()).toBe("Original");
    expect(alertText()).toContain("Saved");
    expect(button("Edit").disabled).toBe(true);
    expect(button("Delete").disabled).toBe(true);
    fetchMock.mockResolvedValueOnce(json(200, { nodes: [updated] }));
    await click(button("Retry"));
    expect(alertText()).toBeUndefined();
    expect(title()).toBe("Updated");
    expect(fetchMock.mock.calls).toEqual([read, read, read]);
  });

  it("ignores a refresh that completes on another provider", async () => {
    await edit({ id: original.id });
    let resolve;
    fetchMock.mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
    await click(button("Save Original"));
    nav.params = { kind: "embedding", id: ID };
    fetchMock.mockResolvedValueOnce(json(200, NODES));
    await render();
    await act(async () => resolve(json(200, { nodes: [updated] })));
    expect(title()).toBe("My Embedder");
    expect(fetchMock.mock.calls).toEqual([read, read, read]);
  });
});

describe("media provider detail custom node delete", () => {
  const openConfirm = async () => {
    fetchMock.mockResolvedValueOnce(json(200, NODES));
    await render();
    await click(button("Delete"));
  };

  it("locks confirmation immediately and ignores duplicate deletes until navigation", async () => {
    await openConfirm();
    let resolve;
    fetchMock.mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
    await act(async () => {
      confirm().click();
      confirm().click();
    });
    expect(confirm().disabled).toBe(true);
    expect(button("Edit").disabled).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(nav.push).not.toHaveBeenCalled();
    await act(async () => resolve(reply(204, "")));
    expect(nav.push).toHaveBeenCalledTimes(1);
    expect(confirm()).toBeNull();
    expect(button("Delete").disabled).toBe(true);
  });

  it("sends a bare DELETE and navigates back to the kind list", async () => {
    await openConfirm();
    fetchMock.mockResolvedValueOnce(json(200, { success: true }));
    await click(confirm());
    expect(fetchMock.mock.calls[1]).toEqual([`/api/provider-nodes/${ID}`, { method: "DELETE" }]);
    expect(nav.push.mock.calls).toEqual([["/dashboard/media-providers/embedding"]]);
    expect(alertText()).toBeUndefined();
    expect(confirm()).toBeNull();
  });

  it("navigates at the accepted response headers without reading a success body that never arrives", async () => {
    await openConfirm();
    const hanging = { ok: true, status: 200, statusText: "OK", json: vi.fn(() => new Promise(() => {})), text: vi.fn(() => new Promise(() => {})) };
    fetchMock.mockResolvedValueOnce(hanging);
    await click(confirm());
    expect(nav.push.mock.calls).toEqual([["/dashboard/media-providers/embedding"]]);
    expect(hanging.json).not.toHaveBeenCalled();
    expect(hanging.text).not.toHaveBeenCalled();
    expect(alertText()).toBeUndefined();
    expect(confirm()).toBeNull();
  });

  it.each([
    ["malformed", reply(200, "<html>")],
    ["empty 204", reply(204, "")],
  ])("treats an accepted delete with a %s body as deleted", async (_name, response) => {
    await openConfirm();
    fetchMock.mockResolvedValueOnce(response);
    await click(confirm());
    expect(nav.push).toHaveBeenCalledTimes(1);
    expect(alertText()).toBeUndefined();
  });

  it.each([
    ["server message", json(409, { error: "node in use" }), "node in use"],
    ["body without a message", json(500, {}), FALLBACK],
    ["JSON null body", reply(500, "null"), FALLBACK],
    ["malformed body", reply(502, "<html>"), FALLBACK],
  ])("keeps the page and reports a rejection with a %s, then clears it on retry", async (_name, response, message) => {
    await openConfirm();
    fetchMock.mockResolvedValueOnce(response);
    await click(confirm());
    expect(alertText()).toBe(message);
    expect(nav.push).not.toHaveBeenCalled();
    expect(confirm()).toBeNull();
    expect(title()).toBe("My Embedder");

    await click(button("Delete"));
    fetchMock.mockResolvedValueOnce(json(200, { success: true }));
    await click(confirm());
    expect(alertText()).toBeUndefined();
    expect(nav.push).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["network failure", new TypeError("Failed to fetch"), "Failed to fetch"],
    ["abort", new DOMException("The operation was aborted.", "AbortError"), "The operation was aborted."],
    ["failure without a message", new TypeError(""), FALLBACK],
  ])("reports a %s without navigating", async (_name, rejection, message) => {
    await openConfirm();
    fetchMock.mockRejectedValueOnce(rejection);
    await click(confirm());
    expect(alertText()).toBe(message);
    expect(nav.push).not.toHaveBeenCalled();
    expect(confirm()).toBeNull();
  });
});
