// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import OrcaRouterAuthModal from "../../src/shared/components/OrcaRouterAuthModal.js";
import ImportTokenModal from "../../src/shared/components/ImportTokenModal.js";
import IFlowCookieModal from "../../src/shared/components/IFlowCookieModal.js";
import CursorAuthModal from "../../src/shared/components/CursorAuthModal.js";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let host, root, showModal;
beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  showModal = vi.spyOn(HTMLDialogElement.prototype, "showModal").mockImplementation(function () { this.setAttribute("open", ""); });
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  showModal.mockRestore();
  vi.unstubAllGlobals();
});

// Dialogs always apply the unified surface styling and accessible controls.
describe("provider sign-in", () => {
  it("keeps the dialog named and its import request unchanged", async () => {
    const fetchMock = vi.fn(async (url) => ({ ok: true, json: async () => url.endsWith("auto-import") ? { found: true, accessToken: "token", machineId: "machine" } : { ok: true } }));
    vi.stubGlobal("fetch", fetchMock);
    const onClose = vi.fn();
    await act(async () => { root.render(React.createElement(CursorAuthModal, { isOpen: true, onClose })); });
    const dialog = document.querySelector("dialog");
    expect(dialog.getAttribute("aria-labelledby")).toBeTruthy();
    expect(dialog.textContent).toContain("Connect Cursor IDE");
    expect(dialog.querySelector('[role="document"]').className).toContain("[&>header]:bg-dd-surface-2");
    expect(dialog.textContent).toContain("Renewal may sign the source Cursor IDE out.");
    expect(dialog.querySelector("details")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalledWith("/api/oauth/cursor/import", expect.anything());
    const button = [...dialog.querySelectorAll("button")].find((element) => element.textContent.includes("Import Token"));
    expect(button.disabled).toBe(false);
    await act(async () => button.click());
    expect(fetchMock).toHaveBeenLastCalledWith("/api/oauth/cursor/import", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ accessToken: "token", machineId: "machine" }),
    });
    expect(onClose).toHaveBeenCalled();
  });

  it("supports Escape and returns focus to the opener", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ found: false }) })));
    const opener = document.createElement("button");
    document.body.appendChild(opener);
    opener.focus();
    const onClose = vi.fn();
    await act(async () => root.render(React.createElement(CursorAuthModal, { isOpen: true, onClose })));
    await act(async () => document.querySelector("dialog").dispatchEvent(new Event("cancel", { bubbles: true, cancelable: true })));
    expect(onClose).toHaveBeenCalled();
    await act(async () => root.render(React.createElement(CursorAuthModal, { isOpen: false, onClose })));
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });

  it("exposes the OrcaRouter method selection with its existing button behavior", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ connections: [] }) })));
    await act(async () => root.render(React.createElement(OrcaRouterAuthModal, { isOpen: true, onClose: vi.fn() })));
    const auth = document.querySelector('[data-testid="orca-tab-auth"]');
    const api = document.querySelector('[data-testid="orca-tab-api"]');
    expect(auth.closest('[role="group"]')).toBeTruthy();
    expect(auth.getAttribute("aria-pressed")).toBe("true");
    await act(async () => api.click());
    expect(api.getAttribute("aria-pressed")).toBe("true");
    expect(document.querySelector("dialog").textContent).toContain("OrcaRouter API key");
  });

  it("keeps the cookie input ready while iFlow setup instructions are collapsed", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await act(async () => root.render(React.createElement(IFlowCookieModal, { isOpen: true, onClose: vi.fn() })));
    const help = document.querySelector("dialog details");
    expect(help.open).toBe(false);
    expect(help.querySelector("ol").textContent).toContain("BXAuth");
    expect(document.querySelector("dialog textarea").closest("details")).toBeNull();
    expect(document.querySelector("dialog a").href).toBe("https://platform.iflow.cn/");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    [ImportTokenModal, { provider: "github" }, "input", "Connect", "/api/oauth/github/import-token", { accessToken: "sample" }],
    [IFlowCookieModal, {}, "textarea", "Authenticate", "/api/oauth/iflow/cookie", { cookie: "sample" }],
  ])("preserves the credential submission for %s", async (Component, props, selector, label, url, body) => {
    const fetchMock = vi.fn(async () => ({ ok: false, json: async () => ({ error: "rejected" }) }));
    vi.stubGlobal("fetch", fetchMock);
    await act(async () => root.render(React.createElement(Component, { ...props, isOpen: true, onClose: vi.fn() })));
    const input = document.querySelector(`dialog ${selector}`);
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value").set;
      setter.call(input, " sample ");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const button = [...document.querySelectorAll("dialog button")].find((node) => node.textContent.includes(label));
    await act(async () => button.click());
    expect(fetchMock).toHaveBeenCalledWith(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    expect(document.querySelector('dialog [role="alert"]')).toBeTruthy();
  });

});
