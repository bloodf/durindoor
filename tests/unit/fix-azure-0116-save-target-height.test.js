// @vitest-environment happy-dom
//
// Order fix-azure-0116-save-target-height.
//
// QA measured the EditConnectionModal footer Save at 43.117px (Firefox 155,
// dark, mobile) against the 44px control floor. The trace shows the footer
// button carrying `min-h-11` (44px) plus a stuck inline
// `transform: scale(0.98)` written by the v5 button primitive's press gesture,
// which shrinks the painted box to 44 * 0.98 = 43.12px. These assertions pin
// the corrected structure: the footer button keeps the 44px floor and the
// control's own box is never scaled below its layout size.
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const h = React.createElement;

// Motion is replaced by a recorder: the test reads the animation props the
// primitive hands to the control element itself, and no real animation runs.
const rendered = [];
vi.mock("motion/react", () => ({
  useReducedMotion: () => false,
  motion: new Proxy({}, {
    get: (_target, tag) => {
      if (typeof tag !== "string") return undefined;
      const Component = ({ whileHover, whileTap, transition, ...domProps }) => {
        rendered.push({ tag, whileHover, whileTap, transition, domProps });
        return h(tag, domProps);
      };
      Component.displayName = `motion.${tag}`;
      return Component;
    },
  }),
}));

import AnimateButton from "@/shared/ui/v5/motion/AnimateButton.jsx";
import Button from "@/shared/ui/components/Button.jsx";
import Modal from "@/shared/ui/components/Modal.jsx";

/** Every scale the primitive asked the control element to apply. */
function appliedScales() {
  return rendered.flatMap((record) => [record.whileHover?.scale, record.whileTap?.scale])
    .filter((scale) => typeof scale === "number");
}

describe("v5 button primitive cannot shrink the control's own box", () => {
  let container;
  let root;

  beforeEach(() => {
    rendered.length = 0;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it("applies no press scale and never a scale below 1 by default", async () => {
    await act(async () => root.render(h(AnimateButton, { type: "button" }, "Save")));

    const button = rendered.find((record) => record.tag === "button");
    expect(button, "the primitive must render the control element itself").toBeTruthy();
    expect(button.whileTap, "a press must not shrink the painted target").toBeUndefined();
    expect(appliedScales().every((scale) => scale >= 1)).toBe(true);
    expect(appliedScales()).toContain(1.015);
  });

  it("refuses a caller-supplied shrink through the hover scale", async () => {
    await act(async () => root.render(h(AnimateButton, { type: "button", hoverScale: 0.9 }, "Save")));

    expect(appliedScales().every((scale) => scale >= 1)).toBe(true);
  });

  it("drops scale feedback entirely while the control is disabled", async () => {
    await act(async () => root.render(h(AnimateButton, { type: "button", disabled: true }, "Save")));

    expect(appliedScales()).toEqual([]);
  });
});

describe("modal footer Save keeps the 44px target", () => {
  let container;
  let root;

  beforeEach(() => {
    rendered.length = 0;
    document.documentElement.dataset.ui = "v5";
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    delete document.documentElement.dataset.ui;
  });

  it("renders the footer action with the 44px floor and no shrink transform", async () => {
    await act(async () => {
      root.render(h(Modal, {
        open: true,
        title: "Edit Connection",
        onClose: () => {},
        footer: h(React.Fragment, null,
          h(Button, { variant: "ghost" }, "Cancel"),
          h(Button, { variant: "primary" }, "Save")),
      }, h("p", null, "body")));
    });

    const footer = document.querySelector("footer");
    expect(footer, "the modal must render its footer").toBeTruthy();
    // `min-h-11` is 2.75rem = 44px (`--spacing: .25rem`), and the footer repeats
    // it for its own direct button children.
    expect(footer.className).toContain("[&>button]:min-h-11");

    const save = [...footer.querySelectorAll("button")].find((node) => node.textContent.includes("Save"));
    expect(save, "the footer must render the Save action").toBeTruthy();
    expect(save.className).toContain("min-h-11");
    expect(save.className).toContain("min-w-11");
    expect(save.getAttribute("style") ?? "").not.toMatch(/scale\(/);
    expect(save.style.transform).toBe("");

    // Nothing the primitive handed to any control may scale its box below 1.
    expect(appliedScales().every((scale) => scale >= 1)).toBe(true);
  });
});
