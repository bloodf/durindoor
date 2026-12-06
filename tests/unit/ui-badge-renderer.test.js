import { expect, it } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import Badge from "../../src/shared/components/Badge.js";
import { Badge as UiBadge } from "../../src/shared/ui/components/Badge.jsx";
it("preserves production badge dot, large icon and attributes", () => {
 const html = renderToStaticMarkup(React.createElement(Badge, { variant: "success", size: "lg", dot: true, icon: "check", "data-state": "ready" }, "Ready"));
 expect(html).toBe('<span class="inline-flex items-center rounded-full font-medium whitespace-nowrap bg-dd-success-soft text-dd-success gap-1.5 px-3 py-1.5 text-sm" data-state="ready"><span aria-hidden="true" class="size-1.5 shrink-0 rounded-full bg-dd-success"></span><span aria-hidden="true" class="material-symbols-outlined leading-none text-[16px]">check</span>Ready</span>');
});
it("preserves UI badge tone and medium spacing", () => {
 expect(renderToStaticMarkup(React.createElement(UiBadge, { tone: "danger" }, "Error"))).toBe('<span class="inline-flex items-center rounded-full font-medium whitespace-nowrap bg-dd-danger-soft text-dd-danger gap-1 px-2 py-0.5 text-xs">Error</span>');
});
it("retains each API's falsy icon contract", () => {
 const render = (Component, icon) => renderToStaticMarkup(React.createElement(Component, { icon }, "Label"));
 expect(render(Badge, 0)).toContain('>0Label</span>');
 expect(render(UiBadge, 0)).toContain('>Label</span>');
 expect(render(UiBadge, 0)).not.toContain('>0Label');
 for (const Component of [Badge, UiBadge]) {
  expect(render(Component, "")).toContain('>Label</span>');
  expect(render(Component, "")).not.toContain('material-symbols');
 }
});
