// @vitest-environment happy-dom
// The custom-node delete runs through the shared JSON client, so one request contract
// covers the accepted delete, the refusal and the transport failure.
//
// The api module is deliberately NOT mocked: the synthetic fetch below is the only seam,
// so every assertion here describes what the real shared client puts on the wire and in
// the error it throws.
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import MediaProviderDetailPage from "@/app/(dashboard)/dashboard/media-providers/[kind]/[id]/page.js";
import api from "@/shared/utils/api.js";

const nav = vi.hoisted(() => ({ params: {}, push: null }));
const dialog = vi.hoisted(() => ({ props: null }));

// Only the page's own JSON flows are under test; child surfaces own their requests.
vi.mock("next/navigation", () => ({
  useParams: () => nav.params,
  useRouter: () => ({ push: nav.push }),
  notFound: () => "page-not-found",
}));
vi.mock("next/link", () => ({ default: ({ children }) => children }));
vi.mock("@/shared/ui/v5/production/uiVersion.js", () => ({ useUiV5: () => false }));
vi.mock("@/shared/ui/components/Button.jsx", () => ({
  default: ({ children, onClick }) => React.createElement("button", { type: "button", onClick }, children),
}));
vi.mock("@/shared/ui/components/Badge.jsx", () => ({ Badge: ({ children }) => React.createElement("span", null, children) }));
// The confirmation keeps its labels in the tree so the test can assert they survive a delete.
vi.mock("@/shared/ui/components/ConfirmDialog.jsx", () => ({
  default: (props) => {
    dialog.props = props;
    if (!props.open) return null;
    return React.createElement(
      "div",
      { "data-testid": "confirm" },
      React.createElement("p", null, props.title),
      React.createElement("p", null, props.message),
      React.createElement("button", { type: "button", onClick: props.onCancel }, props.cancelLabel),
      React.createElement("button", { type: "button", "data-testid": "confirm-accept", onClick: props.onConfirm }, props.confirmLabel),
    );
  },
}));
vi.mock("@/shared/ui/components/ProviderLogo.jsx", () => ({ ProviderLogo: () => null }));
vi.mock("@/shared/components", () => ({ AddCustomEmbeddingModal: () => null, AddSystemoneCompatibleModal: () => null, NoAuthProxyCard: () => null, ProviderInfoCard: () => null }));
vi.mock("@/app/(dashboard)/dashboard/providers/components/ConnectionsCard", () => ({ default: () => null }));
vi.mock("@/app/(dashboard)/dashboard/providers/components/ModelsCard", () => ({ default: () => null }));
vi.mock("@/app/(dashboard)/dashboard/media-providers/[kind]/[id]/components/exampleShared", () => ({ KIND_EXAMPLE_CONFIG: {} }));
vi.mock("@/app/(dashboard)/dashboard/media-providers/[kind]/[id]/components/EmbeddingExampleCard", () => ({ EmbeddingExampleCard: () => null }));
vi.mock("@/app/(dashboard)/dashboard/media-providers/[kind]/[id]/components/TtsExampleCard", () => ({ TtsExampleCard: () => null }));
vi.mock("@/app/(dashboard)/dashboard/media-providers/[kind]/[id]/components/GenericExampleCard", () => ({ GenericExampleCard: () => null }));
vi.mock("@/app/(dashboard)/dashboard/media-providers/[kind]/[id]/components/SttExampleCard", () => ({ SttExampleCard: () => null }));

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const ID = "custom-embedding-one";
const SYSTEMONE_ID = "systemone-compatible-one";
const FALLBACK = "Failed to delete custom embedding node";
// The client's own HTTP fallback message, which the page must not surface for a refusal.
const CLIENT_FALLBACK = "Server Said No";
// The delete options the page hands to the shared client.
const DELETE_OPTIONS = { defaultHeaders: false, skipSuccessBody: true, parseEmptyJson: true, jsonParseFallback: {} };

/** The part of a Response the client may consume; `text` is parsed like a real body. */
const reply = (status, text, statusText = CLIENT_FALLBACK) => ({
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
  dialog.props = null;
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
const alertText = () => host.querySelector('[role="alert"]')?.textContent;
const accept = () => host.querySelector('[data-testid="confirm-accept"]');
const click = (node) => act(async () => node.click());
/** The header action, never the confirmation's own button. */
const deleteButton = () => [...host.querySelectorAll("button")]
  .find((node) => node.textContent === "Delete" && !node.closest('[data-testid="confirm"]'));

/** Render the detail page for a custom node and open its delete confirmation. */
const openConfirm = async ({ kind = "embedding", id = ID } = {}) => {
  nav.params = { kind, id };
  fetchMock.mockResolvedValueOnce(json(200, { nodes: [{ id, name: "My Embedder", prefix: "mine" }] }));
  await render();
  await click(deleteButton());
};

describe("custom node delete through the shared JSON client", () => {
  it("sends the bare DELETE the shared client builds and navigates to the kind list", async () => {
    await openConfirm();
    fetchMock.mockResolvedValueOnce(json(200, { success: true }));
    await click(accept());

    expect(fetchMock.mock.calls[1]).toEqual([`/api/provider-nodes/${ID}`, { method: "DELETE" }]);
    // defaultHeaders:false — the request carries no JSON Content-Type.
    expect(fetchMock.mock.calls[1][1].headers).toBeUndefined();
    expect(nav.push.mock.calls).toEqual([["/dashboard/media-providers/embedding"]]);
    expect(alertText()).toBeUndefined();
    expect(dialog.props.open).toBe(false);
  });

  it("matches the wire shape the shared client produces for the same options", async () => {
    await openConfirm();
    fetchMock.mockResolvedValueOnce(json(200, { success: true }));
    await click(accept());
    const pageCall = fetchMock.mock.calls.at(-1);

    // A direct call through the same shared client must put the identical request on the wire.
    fetchMock.mockResolvedValueOnce(json(200, { success: true }));
    await api.del(`/api/provider-nodes/${ID}`, DELETE_OPTIONS);

    expect(pageCall).toEqual(fetchMock.mock.calls.at(-1));
  });

  it("navigates at the accepted headers without reading a success body that never arrives", async () => {
    await openConfirm();
    const stalled = {
      ok: true,
      status: 200,
      statusText: "OK",
      json: vi.fn(() => new Promise(() => {})),
      text: vi.fn(() => new Promise(() => {})),
    };
    fetchMock.mockResolvedValueOnce(stalled);
    await click(accept());

    expect(nav.push.mock.calls).toEqual([["/dashboard/media-providers/embedding"]]);
    expect(stalled.json).not.toHaveBeenCalled();
    expect(stalled.text).not.toHaveBeenCalled();
    expect(alertText()).toBeUndefined();
    expect(dialog.props.open).toBe(false);
  });

  it.each([
    ["a server message", json(409, { error: "node in use" }), "node in use"],
    ["a malformed body", reply(502, "<html>"), FALLBACK],
    ["a null body", reply(500, "null"), FALLBACK],
    ["an empty body", json(500, {}), FALLBACK],
  ])("keeps the page on a refusal with %s", async (_name, response, message) => {
    await openConfirm();
    fetchMock.mockResolvedValueOnce(response);
    await click(accept());

    expect(alertText()).toBe(message);
    expect(nav.push).not.toHaveBeenCalled();
    expect(dialog.props.open).toBe(false);
  });

  it("reports a refusal from the parsed body, never from the client's own status message", async () => {
    await openConfirm();
    fetchMock.mockResolvedValueOnce(reply(502, "<html>"));
    await click(accept());

    // The shared client answers a malformed refusal body with its fallback message; the
    // page shows the page-level fallback instead, because it reads the parsed body.
    expect(alertText()).toBe(FALLBACK);
    expect(alertText()).not.toContain(CLIENT_FALLBACK);
    expect(nav.push).not.toHaveBeenCalled();
  });

  it("keeps a body parser failure out of the message", async () => {
    await openConfirm();
    // A parser that throws instead of rejecting must not leak its message to the user.
    const exploding = {
      ok: false,
      status: 500,
      statusText: CLIENT_FALLBACK,
      json: vi.fn(() => { throw new Error("body parser exploded"); }),
    };
    fetchMock.mockResolvedValueOnce(exploding);
    await click(accept());

    expect(alertText()).toBe(FALLBACK);
    expect(alertText()).not.toContain("body parser exploded");
    expect(nav.push).not.toHaveBeenCalled();
  });

  it("reads a refusal body that is not a promise", async () => {
    await openConfirm();
    // The shared client normalizes any body source into a promise before parsing it.
    const plain = {
      ok: false,
      status: 409,
      statusText: CLIENT_FALLBACK,
      json: vi.fn(() => ({ error: "node in use" })),
    };
    fetchMock.mockResolvedValueOnce(plain);
    await click(accept());

    expect(alertText()).toBe("node in use");
    expect(nav.push).not.toHaveBeenCalled();
  });

  it.each([
    ["network failure", new TypeError("Failed to fetch"), "Failed to fetch"],
    ["abort", new DOMException("The operation was aborted.", "AbortError"), "The operation was aborted."],
    ["a failure without a message", new TypeError(""), FALLBACK],
  ])("reports a %s without navigating", async (_name, rejection, message) => {
    await openConfirm();
    fetchMock.mockRejectedValueOnce(rejection);
    await click(accept());

    expect(alertText()).toBe(message);
    expect(nav.push).not.toHaveBeenCalled();
    expect(dialog.props.open).toBe(false);
  });

  it("keeps the confirmation labels and dismisses the confirmation after the delete", async () => {
    await openConfirm();
    expect(dialog.props.title).toBe("Delete custom embedding node?");
    expect(dialog.props.message).toBe("This removes custom embedding node and all its connections. This cannot be undone.");
    expect(dialog.props.confirmLabel).toBe("Delete");
    expect(dialog.props.cancelLabel).toBe("Cancel");

    fetchMock.mockResolvedValueOnce(json(409, { error: "node in use" }));
    await click(accept());
    expect(dialog.props.open).toBe(false);
  });

  it("clears a refusal when the delete is retried", async () => {
    await openConfirm();
    fetchMock.mockResolvedValueOnce(json(409, { error: "node in use" }));
    await click(accept());
    expect(alertText()).toBe("node in use");

    await click(deleteButton());
    fetchMock.mockResolvedValueOnce(json(200, { success: true }));
    await click(accept());
    expect(alertText()).toBeUndefined();
    expect(nav.push).toHaveBeenCalledTimes(1);
  });

  it("deletes a systemone node through the same client and returns to its own list", async () => {
    await openConfirm({ kind: "systemone", id: SYSTEMONE_ID });
    fetchMock.mockResolvedValueOnce(json(200, { success: true }));
    await click(accept());

    expect(fetchMock.mock.calls[1]).toEqual([`/api/provider-nodes/${SYSTEMONE_ID}`, { method: "DELETE" }]);
    expect(nav.push.mock.calls).toEqual([["/dashboard/media-providers/systemone"]]);
    expect(alertText()).toBeUndefined();
  });
});
