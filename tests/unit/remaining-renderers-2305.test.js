// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import Legacy from "../../src/shared/components/SegmentedControl.js";
import Native from "../../src/shared/ui/components/SegmentedControl.jsx";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
it.each([[Legacy, 0], [Native, 1]])("preserves repeated-selection policy for %s", async (Component, calls) => {
  const host = document.createElement("div"); document.body.append(host);
  const root = createRoot(host); const change = vi.fn();
  try {
    await act(async () => root.render(React.createElement(Component, { options: [{value:"a",label:"Alpha",icon:"check"},{value:"b",label:"Beta",disabled:true}], value:"a", onChange:change })));
    const buttons = [...host.querySelectorAll("button")];
    expect(buttons.map(b => [b.getAttribute("role"),b.getAttribute("aria-checked"),b.tabIndex,b.disabled])).toEqual([["radio","true",0,false],["radio","false",-1,true]]);
    expect(buttons[0].querySelector("span").getAttribute("aria-hidden")).toBe("true");
    await act(async () => buttons[0].click()); expect(change).toHaveBeenCalledTimes(calls);
  } finally { await act(async () => root.unmount()); host.remove(); }
});
