// @vitest-environment happy-dom
/**
 * QA 0160 — the "Azure OpenAI Configuration" legend inside the Azure add-key
 * dialog must be visible on WebKit, dark theme, desktop.
 *
 * Cause: the DS Modal surface carried `fade-in slide-in-top` (drawer:
 * `slide-in-right`). Every one of those keyframes starts at `opacity: 0`, and
 * jest-dom's `toBeVisible()` walks `parentElement` requiring `opacity !== "0"`
 * at every level, so the whole dialog body computed as hidden until the entry
 * animation ran. WebKit can leave a top-layer dialog's animation pending long
 * past the mount frame (measured on the f1e3f9af run: still `opacity: 0` more
 * than a second after the dialog opened), so no bounded wait can rescue it.
 *
 * The dialog surface must therefore never paint itself transparent. This suite
 * fails against the previous source, which still carried the animation classes.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import Modal from "../../src/shared/ui/components/Modal.jsx";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (file) => readFileSync(path.join(repoRoot, file), "utf8");
const withoutComments = (source) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

const MODAL_SOURCE = "src/shared/ui/components/Modal.jsx";
const STORY_SOURCE = "src/app/(dashboard)/dashboard/providers/[id]/AddApiKeyModal.stories.jsx";
const FIELDS_SOURCE = "src/shared/components/AzureDeploymentPoolFields.js";
const GLOBALS_CSS = "src/app/globals.css";

/** Entry animations whose first keyframe makes the element fully transparent. */
const TRANSPARENT_ENTRY_CLASSES = ["fade-in", "slide-in-top"];
const classTokens = (className) => String(className).split(/\s+/).filter(Boolean);

let host;
let root;
const originalShowModal = HTMLDialogElement.prototype.showModal;
const originalClose = HTMLDialogElement.prototype.close;

async function renderModal(props) {
  await act(async () => {
    root.render(React.createElement(Modal, { open: true, onClose: () => {}, title: "Add Azure OpenAI API Key", ...props },
      React.createElement("p", null, "body")));
  });
  return document.querySelector("dialog section");
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  HTMLDialogElement.prototype.showModal = function showModal() { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function close() { this.removeAttribute("open"); };
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  HTMLDialogElement.prototype.showModal = originalShowModal;
  HTMLDialogElement.prototype.close = originalClose;
});

describe("Azure add-key legend visibility (QA 0160)", () => {
  it("paints the modal surface opaque instead of animating it in from opacity 0", async () => {
    const section = await renderModal();
    expect(section).not.toBeNull();
    const tokens = classTokens(section.className);
    for (const animation of TRANSPARENT_ENTRY_CLASSES) {
      expect(tokens).not.toContain(animation);
    }
    // The reduced-motion guard the DS already promised stays on the surface.
    expect(tokens).toContain("motion-reduce:animate-none");
  });

  it("keeps every entry animation the DS could re-add anchored at opacity 0", () => {
    // Documents why the classes above are banned from the modal surface: they
    // are the only opacity source in the dialog, and each starts transparent.
    const css = read(GLOBALS_CSS);
    for (const keyframes of ["fadeIn", "slideInFromTop", "slideInFromRight"]) {
      const block = css.match(new RegExp(`@keyframes ${keyframes}\\s*\\{([\\s\\S]*?)\\n\\}`));
      expect(block, `${keyframes} keyframes`).not.toBeNull();
      expect(block[1]).toMatch(/from\s*\{[^}]*opacity:\s*0/);
    }
    expect(withoutComments(read(MODAL_SOURCE))).not.toMatch(/\b(?:fade-in|slide-in-top)\b/);
  });

  it("keeps the story's visibility assertion on the real legend, matcher and bounded wait unchanged", () => {
    const story = read(STORY_SOURCE);
    const assertion = 'await waitFor(() => expect(dialog.getByText("Azure OpenAI Configuration")).toBeVisible());';
    expect(story.split(assertion)).toHaveLength(2);
    // No fixed delay and no widened timeout: the wait is the same bounded retry.
    expect(story).not.toMatch(/timeout/);
    expect(story).not.toMatch(/waitForTimeout|new Promise\(\(resolve\) => setTimeout/);
    // The legend the assertion resolves to is still the real fieldset legend.
    expect(read(FIELDS_SOURCE)).toContain('<legend className="text-sm font-semibold">Azure OpenAI Configuration</legend>');
  });
});
