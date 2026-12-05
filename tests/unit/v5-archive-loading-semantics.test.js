// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { Skeleton } from "../../src/shared/ui/v5/components.jsx";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

/**
 * Roles whose accessible name may not come from the author. axe-core's
 * aria-prohibited-attr rule reports aria-label/aria-labelledby on these roles
 * as an "incomplete" that blocks certification in the storybook accessibility
 * gate. A plain <div> has the implicit role=generic, where naming is
 * prohibited too, so a loading container has to declare a role that allows
 * author naming before its aria-label is valid.
 */
const ROLES_WITHOUT_AUTHOR_NAME = new Set([
  "caption",
  "code",
  "deletion",
  "emphasis",
  "generic",
  "insertion",
  "mark",
  "none",
  "paragraph",
  "presentation",
  "strong",
  "subscript",
  "superscript",
  "suggestion",
]);

/**
 * Author-provided name of a rendered element, following the
 * aria-labelledby/aria-label precedence. Read from the live DOM so the
 * assertion covers the rendered semantics rather than the source text.
 */
function authorProvidedName(element) {
  const labelledBy = element.getAttribute("aria-labelledby");
  if (labelledBy) {
    return labelledBy
      .split(/\s+/)
      .map((id) => element.ownerDocument.getElementById(id)?.textContent?.trim() ?? "")
      .filter(Boolean)
      .join(" ");
  }
  return element.getAttribute("aria-label")?.trim() ?? "";
}

async function renderSkeleton() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => root.render(React.createElement(Skeleton)));
  return {
    container,
    async cleanup() {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

describe("v5 loading skeleton semantics", () => {
  it("names the loading container with a role that permits an author-provided name", async () => {
    const { container, cleanup } = await renderSkeleton();
    try {
      const layout = container.querySelector(".v5-skeleton-layout");
      expect(layout).not.toBeNull();
      const role = layout.getAttribute("role");
      expect(role).toBeTruthy();
      expect(ROLES_WITHOUT_AUTHOR_NAME.has(role)).toBe(false);
      expect(role).toBe("status");
      expect(authorProvidedName(layout)).toBe("Loading page");
    } finally {
      await cleanup();
    }
  });

  it("keeps the loading container busy and announces the loading text", async () => {
    const { container, cleanup } = await renderSkeleton();
    try {
      const layout = container.querySelector(".v5-skeleton-layout");
      expect(layout.getAttribute("aria-busy")).toBe("true");
      expect(layout.hasAttribute("aria-hidden")).toBe(false);
      expect(layout.hasAttribute("hidden")).toBe(false);
      const loadingText = layout.querySelector(".v5-sr-only");
      expect(loadingText).not.toBeNull();
      expect(loadingText.textContent).toBe("Loading sample data");
    } finally {
      await cleanup();
    }
  });

  it("keeps the visible skeleton layout intact", async () => {
    const { container, cleanup } = await renderSkeleton();
    try {
      const layout = container.querySelector(".v5-skeleton-layout");
      const parts = [...layout.querySelectorAll(".v5-skeleton")].map((node) => node.className);
      expect(parts).toEqual([
        "v5-skeleton v5-skeleton-heading",
        "v5-skeleton v5-skeleton-line",
        "v5-skeleton v5-skeleton-chart",
        "v5-skeleton v5-skeleton-row",
        "v5-skeleton v5-skeleton-row",
        "v5-skeleton v5-skeleton-row",
        "v5-skeleton v5-skeleton-row",
        "v5-skeleton v5-skeleton-row",
      ]);
    } finally {
      await cleanup();
    }
  });
});
