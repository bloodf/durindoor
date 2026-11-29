// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import SelectValue from "../../src/shared/components/SelectValue.jsx";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
it("renders selected icon and label, then the empty placeholder without extra DOM", async () => {
  const container = document.createElement("div");
  const root = createRoot(container);
  await act(async () => root.render(React.createElement(SelectValue, { selected: { label: "OpenAI", icon: "star" }, placeholder: "Choose" })));
  expect(container.innerHTML).toBe('<span class="flex min-w-0 items-center gap-2"><span aria-hidden="true" class="material-symbols-outlined text-[18px] leading-none text-dd-muted">star</span><span class="truncate">OpenAI</span></span>');
  await act(async () => root.render(React.createElement(SelectValue, { selected: null, placeholder: "Choose" })));
  expect(container.innerHTML).toBe('<span class="truncate text-dd-subtle">Choose</span>');
  await act(async () => root.unmount());
});
