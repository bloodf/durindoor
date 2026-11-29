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

import LegacyToggle from "../../src/shared/components/Toggle.js";
import DsToggle from "../../src/shared/ui/components/Toggle.jsx";
it.each([["legacy",LegacyToggle,"true"],["DS",DsToggle,null]])("%s preserves track policy and conflicting root rest",async(_,Component,hidden)=>{
 const host=document.createElement("div"),root=createRoot(host);
 try {
  await act(async()=>root.render(React.createElement(Component,{checked:true,disabled:true,"aria-describedby":"external"})));
  const trackClass=host.querySelector("button > span").className,knobClass=host.querySelector("button > span > span").className;
  await act(async()=>root.render(React.createElement(Component,{checked:true,disabled:true,"aria-describedby":"external",trackClassName:"caller-track",knobClassName:"caller-knob",hideTrack:"caller-hide"})));
  const button=host.querySelector("button"),track=button.firstElementChild;
  expect(button.getAttribute("role")).toBe("switch");expect(button.getAttribute("aria-checked")).toBe("true");expect(button.disabled).toBe(true);
  expect(button.getAttribute("aria-describedby")).toBe("external");
  expect(button.getAttribute("trackclassname")).toBe("caller-track");expect(button.getAttribute("knobclassname")).toBe("caller-knob");expect(button.getAttribute("hidetrack")).toBe("caller-hide");
  expect(track.className).toBe(trackClass);expect(track.getAttribute("aria-hidden")).toBe(hidden);
  expect(track.firstElementChild.className).toBe(knobClass);expect(track.firstElementChild.getAttribute("aria-hidden")).toBe("true");
 } finally {await act(async()=>root.unmount());}
});

it.each([
 ["legacy truthy glyph",Legacy,"search","searchOne",true],
 ["DS truthy glyph",Native,"search","searchOne",true],
 ["legacy zero text",Legacy,0,"0One",false],
 ["DS zero omitted",Native,0,"One",false],
 ["legacy false omitted",Legacy,false,"One",false],
 ["DS false omitted",Native,false,"One",false],
 ["legacy empty omitted",Legacy,"","One",false],
 ["DS empty omitted",Native,"","One",false],
])("%s",async(_,Component,icon,text,hasGlyph)=>{
 const host=document.createElement("div"),root=createRoot(host);
 try {
  await act(async()=>root.render(React.createElement(Component,{value:"one",options:[{value:"one",label:"One",icon}]})));
  const button=host.querySelector("button");expect(button.textContent).toBe(text);
  const glyph=button.querySelector("span");expect(Boolean(glyph)).toBe(hasGlyph);
  if(glyph){expect(glyph.className).toBe("material-symbols-outlined text-[18px] leading-none");expect(glyph.getAttribute("aria-hidden")).toBe("true");}
 }finally{await act(async()=>root.unmount());}
});
