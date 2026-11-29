// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import Modal from "@/shared/ui/components/Modal.jsx";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const h = React.createElement;
const originalShowModal = HTMLDialogElement.prototype.showModal;
const originalClose = HTMLDialogElement.prototype.close;
const originalBodyOverflow = document.body.style.overflow;
const roots = [];

function render(element) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  roots.push([root, container]);
  act(() => root.render(element));
  return { update: (next) => act(() => root.render(next)) };
}

async function flush() {
  await act(async () => { await Promise.resolve(); });
}

function openDialog() {
  return document.querySelector("dialog[open]");
}

function closeButton(dialog) {
  return dialog.querySelector("button[aria-label='Close']");
}

function pressTab(target, { shiftKey = false } = {}) {
  const event = new KeyboardEvent("keydown", { key: "Tab", shiftKey, bubbles: true, cancelable: true });
  target.dispatchEvent(event);
  return event;
}

function radios(dialog) {
  return Array.from(dialog.querySelectorAll("input[type='radio']"));
}

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function shimShowModal() {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function shimClose() {
    this.removeAttribute("open");
  };
});

afterEach(() => {
  while (roots.length) {
    const [root, container] = roots.pop();
    act(() => root.unmount());
    container.remove();
  }
  HTMLDialogElement.prototype.showModal = originalShowModal;
  HTMLDialogElement.prototype.close = originalClose;
  document.body.innerHTML = "";
  document.body.style.overflow = originalBodyOverflow;
});

describe("Modal radio group tab boundary", () => {
  it("wraps forward from the last actual stop of an unchecked radio group to the first stop", async () => {
    render(h(Modal, { open: true, onClose: vi.fn(), title: "Unchecked group" },
      h("input", { type: "radio", name: "plan", id: "r1" }),
      h("input", { type: "radio", name: "plan", id: "r2" }),
      h("input", { type: "radio", name: "plan", id: "r3" })));
    await flush();
    const dialog = openDialog();
    const entry = dialog.querySelector("#r1");
    entry.focus();
    pressTab(entry);
    expect(document.activeElement).toBe(closeButton(dialog));
  });

  it("wraps forward from the checked member of a checked radio group to the first stop", async () => {
    render(h(Modal, { open: true, onClose: vi.fn(), title: "Checked group" },
      h("input", { type: "radio", name: "plan", id: "c1" }),
      h("input", { type: "radio", name: "plan", id: "c2", defaultChecked: true }),
      h("input", { type: "radio", name: "plan", id: "c3" })));
    await flush();
    const dialog = openDialog();
    const checked = dialog.querySelector("#c2");
    checked.focus();
    pressTab(checked);
    expect(document.activeElement).toBe(closeButton(dialog));
  });

  it("wraps backward from the first stop onto the checked member, not the last radio", async () => {
    render(h(Modal, { open: true, onClose: vi.fn(), title: "Checked group" },
      h("input", { type: "radio", name: "plan", id: "c1" }),
      h("input", { type: "radio", name: "plan", id: "c2", defaultChecked: true }),
      h("input", { type: "radio", name: "plan", id: "c3" })));
    await flush();
    const dialog = openDialog();
    const close = closeButton(dialog);
    close.focus();
    pressTab(close, { shiftKey: true });
    expect(document.activeElement).toBe(dialog.querySelector("#c2"));
  });

  it("wraps backward from the first stop onto the last member of an unchecked group", async () => {
    render(h(Modal, { open: true, onClose: vi.fn(), title: "Unchecked group" },
      h("input", { type: "radio", name: "plan", id: "r1" }),
      h("input", { type: "radio", name: "plan", id: "r2" }),
      h("input", { type: "radio", name: "plan", id: "r3" })));
    await flush();
    const dialog = openDialog();
    const close = closeButton(dialog);
    close.focus();
    pressTab(close, { shiftKey: true });
    expect(document.activeElement).toBe(dialog.querySelector("#r3"));
  });

  it("keeps the backward boundary on an unchecked group that is the first stop", async () => {
    render(h(Modal, { open: true, onClose: vi.fn(), title: "Unchecked group first", showClose: false },
      h("input", { type: "radio", name: "plan", id: "b1" }),
      h("input", { type: "radio", name: "plan", id: "b2" }),
      h("input", { type: "radio", name: "plan", id: "b3" }),
      h("button", { id: "after" }, "After")));
    await flush();
    const dialog = openDialog();
    const backwardEntry = dialog.querySelector("#b3");
    const after = dialog.querySelector("#after");
    backwardEntry.focus();
    const event = pressTab(backwardEntry, { shiftKey: true });
    // The group is the first stop, so Shift+Tab from its backward entry has to
    // be intercepted instead of walking out of the dialog.
    expect(event.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(after);
    expect(dialog.contains(document.activeElement)).toBe(true);
  });

  it("keeps focus on the last backward stop when an unchecked group is the only stop", async () => {
    render(h(Modal, { open: true, onClose: vi.fn(), title: "Unchecked group only", showClose: false },
      h("input", { type: "radio", name: "plan", id: "s1" }),
      h("input", { type: "radio", name: "plan", id: "s2" }),
      h("input", { type: "radio", name: "plan", id: "s3" })));
    await flush();
    const dialog = openDialog();
    const backwardEntry = dialog.querySelector("#s3");
    backwardEntry.focus();
    const event = pressTab(backwardEntry, { shiftKey: true });
    expect(event.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(backwardEntry);
  });

  it("keeps same-named radios in different forms as independent groups", async () => {
    render(h(Modal, { open: true, onClose: vi.fn(), title: "Two forms" },
      h("form", { id: "f1" },
        h("input", { type: "radio", name: "same", id: "x1", defaultChecked: true }),
        h("input", { type: "radio", name: "same", id: "x2" })),
      h("form", { id: "f2" },
        h("input", { type: "radio", name: "same", id: "y1" }),
        h("input", { type: "radio", name: "same", id: "y2" }))));
    await flush();
    const dialog = openDialog();
    const close = closeButton(dialog);
    const second = dialog.querySelector("#y1");
    second.focus();
    pressTab(second);
    expect(document.activeElement).toBe(close);
    // The first form's group is a stop of its own, so its entry does not wrap.
    const first = dialog.querySelector("#x1");
    first.focus();
    pressTab(first);
    expect(document.activeElement).toBe(first);
  });

  it("wraps around a non-radio tail control without treating it as a radio", async () => {
    render(h(Modal, { open: true, onClose: vi.fn(), title: "Tail control" },
      h("input", { type: "radio", name: "plan", id: "t1" }),
      h("input", { type: "radio", name: "plan", id: "t2" }),
      h("button", { id: "tail" }, "Tail")));
    await flush();
    const dialog = openDialog();
    const close = closeButton(dialog);
    const tail = dialog.querySelector("#tail");
    tail.focus();
    pressTab(tail);
    expect(document.activeElement).toBe(close);
    close.focus();
    pressTab(close, { shiftKey: true });
    expect(document.activeElement).toBe(tail);
  });

  it("skips hidden and disabled radios when it picks the group entry", async () => {
    render(h(Modal, { open: true, onClose: vi.fn(), title: "Hidden and disabled" },
      h("input", { type: "radio", name: "plan", id: "hid", hidden: true }),
      h("input", { type: "radio", name: "plan", id: "dis", disabled: true }),
      h("input", { type: "radio", name: "plan", id: "vis1" }),
      h("input", { type: "radio", name: "plan", id: "vis2" })));
    await flush();
    const dialog = openDialog();
    const close = closeButton(dialog);
    const entry = dialog.querySelector("#vis1");
    entry.focus();
    pressTab(entry);
    expect(document.activeElement).toBe(close);
    close.focus();
    pressTab(close, { shiftKey: true });
    expect(document.activeElement).toBe(dialog.querySelector("#vis2"));
  });

  it("never checks a radio while wrapping focus", async () => {
    render(h(Modal, { open: true, onClose: vi.fn(), title: "No selection" },
      h("input", { type: "radio", name: "plan", id: "n1" }),
      h("input", { type: "radio", name: "plan", id: "n2" }),
      h("input", { type: "radio", name: "plan", id: "n3" })));
    await flush();
    const dialog = openDialog();
    const entry = dialog.querySelector("#n1");
    entry.focus();
    pressTab(entry);
    expect(document.activeElement).toBe(closeButton(dialog));
    expect(radios(dialog).every((radio) => radio.checked === false)).toBe(true);
    const close = closeButton(dialog);
    close.focus();
    pressTab(close, { shiftKey: true });
    expect(document.activeElement).toBe(dialog.querySelector("#n3"));
    expect(radios(dialog).every((radio) => radio.checked === false)).toBe(true);
  });

  it("keeps nameless radios as independent tab stops", async () => {
    render(h(Modal, { open: true, onClose: vi.fn(), title: "Nameless" },
      h("input", { type: "radio", id: "m1" }),
      h("input", { type: "radio", id: "m2" })));
    await flush();
    const dialog = openDialog();
    const first = dialog.querySelector("#m1");
    first.focus();
    pressTab(first);
    expect(document.activeElement).toBe(first);
    const second = dialog.querySelector("#m2");
    second.focus();
    pressTab(second);
    expect(document.activeElement).toBe(closeButton(dialog));
  });

  it("keeps the trap and focus return with the topmost nested dialog", async () => {
    const opener = document.createElement("button");
    document.body.appendChild(opener);
    opener.focus();
    const outerContent = [
      h("button", { id: "outer-only" }, "Outer only"),
      h("input", { type: "radio", name: "outer-plan", id: "outer-radio" }),
    ];
    const harness = render(h(Modal, { open: true, onClose: vi.fn(), title: "Outer" }, outerContent));
    await flush();
    // The nested dialog opens in a later commit, the way a dialog opened from
    // a control inside the outer one does.
    const inner = h(Modal, { open: true, onClose: vi.fn(), title: "Inner" },
      h("input", { type: "radio", name: "inner-plan", id: "inner-radio" }),
      h("input", { type: "radio", name: "inner-plan", id: "inner-radio-2" }));
    harness.update(h(Modal, { open: true, onClose: vi.fn(), title: "Outer" }, [...outerContent, inner]));
    await flush();
    const dialogs = Array.from(document.querySelectorAll("dialog[open]"));
    const outer = dialogs.find((dialog) => dialog.querySelector("#outer-only"));
    const innerDialog = dialogs.find((dialog) => dialog.querySelector("#inner-radio"));
    expect(outer).toBeTruthy();
    expect(innerDialog).toBeTruthy();
    // The inner dialog owns the trap: its own last stop wraps to its own first stop.
    const innerRadio = innerDialog.querySelector("#inner-radio");
    innerRadio.focus();
    pressTab(innerRadio);
    expect(document.activeElement).toBe(closeButton(innerDialog));
    // The outer dialog does not wrap while the inner one is on top.
    const outerButton = outer.querySelector("#outer-only");
    outerButton.focus();
    pressTab(outerButton);
    expect(document.activeElement).toBe(outerButton);
    harness.update(h(Modal, { open: false, onClose: vi.fn(), title: "Outer" }, null));
    await flush();
    expect(document.activeElement).toBe(opener);
  });
});
