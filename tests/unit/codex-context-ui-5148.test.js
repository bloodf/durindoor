// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import React, { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
vi.mock("@/shared/components",()=>({ModelSelectModal:()=>null,ManualConfigModal:()=>null}));
vi.mock("next/image",()=>({default:()=>null}));
vi.mock("@/shared/utils/modelAliases",()=>({loadModelAliases:()=>{}}));
const Card=(await import("@/app/(dashboard)/dashboard/cli-tools/components/CodexToolCard.js")).default;
let root,host;
const reply=(body,status=200)=>Response.json(body,{status});
const profile={name:"work",model:"p/main",contextWindow:256000,command:"codex -p work"};
const button=text=>Array.from(document.querySelectorAll("button")).find(el=>el.textContent.trim()===text || (text === "Apply" && el.textContent.trim().endsWith("Apply")));
const click=async el=>{expect(el).toBeTruthy();await act(async()=>{el.click();});};
const input=label=>Array.from(document.querySelectorAll("input")).find(el=>document.querySelector(`label[for="${el.id}"]`)?.textContent===label);
const change=async(el,value)=>{expect(el).toBeTruthy();await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(el,value);el.dispatchEvent(new Event("input",{bubbles:true}));});};
const render=async()=>{await act(async()=>root.render(h(Card,{tool:{name:"Codex",description:"CLI"},isExpanded:true,onToggle:()=>{},baseUrl:"http://localhost:20128",apiKeys:[],activeProviders:[],initialStatus:{installed:true,config:'model = "p/main"\nmodel_context_window = 12\n'}})));};
beforeEach(()=>{globalThis.IS_REACT_ACT_ENVIRONMENT=true;host=document.createElement("div");document.body.append(host);root=createRoot(host);vi.stubGlobal("fetch",vi.fn(async url=>String(url).includes("codex-profiles")?reply({profiles:[profile]}):reply({installed:true,config:'model = "p/main"\n'})));});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();vi.restoreAllMocks();});
it("edits and clears the main context and submits through the actual card",async()=>{
 await render();await change(input("Context window custom value"),"400000");await click(button("Apply"));let call=fetch.mock.calls.find(([,options])=>options?.method==="POST");expect(JSON.parse(call[1].body).contextWindow).toBe("400000");expect(document.body.textContent).toContain("Restart or reopen Codex manually");
 await change(input("Context window custom value"),"");await click(button("Apply"));call=fetch.mock.calls.filter(([,options])=>options?.method==="POST").at(-1);expect(JSON.parse(call[1].body).contextWindow).toBeNull();
});
it("renders loading, empty and retryable errors",async()=>{
 let resolve;fetch.mockImplementationOnce(()=>new Promise(done=>{resolve=done;}));await render();expect(document.body.textContent).toContain("Loading profiles…");await act(async()=>resolve(reply({profiles:[]})));expect(document.body.textContent).toContain("No profiles yet");
 await act(async()=>root.unmount());root=createRoot(host);fetch.mockImplementationOnce(async()=>reply({error:"Read failed"},500));await render();expect(document.body.textContent).toContain("Read failed");await click(button("Retry profiles"));expect(document.body.textContent).toContain("work");
});
it("uses form events, retains errors, clears profile context and confirms deletion",async()=>{
 await render();await click(document.querySelector('[aria-label="Edit profile work"]'));await change(input("Profile context window custom value"),"");
 fetch.mockImplementationOnce(async()=>reply({error:"Save failed"},500));await act(async()=>document.querySelector("form").dispatchEvent(new Event("submit",{bubbles:true,cancelable:true})));expect(document.body.textContent).toContain("Save failed");expect(input("Profile context window custom value").value).toBe("");
 fetch.mockImplementationOnce(async()=>reply({profile:{...profile,contextWindow:null}}));await act(async()=>document.querySelector("form").dispatchEvent(new Event("submit",{bubbles:true,cancelable:true})));expect(JSON.parse(fetch.mock.calls.at(-1)[1].body).contextWindow).toBeNull();
 await click(document.querySelector('[aria-label="Delete profile work"]'));expect(fetch.mock.calls.some(([,opts])=>opts?.method==="DELETE")).toBe(false);await click(button("Cancel"));await click(document.querySelector('[aria-label="Delete profile work"]'));fetch.mockImplementationOnce(async()=>reply({success:true}));await click(button("Delete profile"));expect(document.body.textContent).toContain("No profiles yet");
});
it("blocks double submit and ignores completion after unmount",async()=>{
 await render();await click(document.querySelector('[aria-label="Edit profile work"]'));let resolve;fetch.mockImplementationOnce(()=>new Promise(done=>{resolve=done;}));const form=document.querySelector("form");await act(async()=>{form.dispatchEvent(new Event("submit",{bubbles:true,cancelable:true}));form.dispatchEvent(new Event("submit",{bubbles:true,cancelable:true}));});expect(fetch.mock.calls.filter(([,opts])=>opts?.method==="POST")).toHaveLength(1);
 await act(async()=>root.unmount());root=createRoot(host);await render();await act(async()=>resolve(reply({profile:{...profile,name:"stale"}})));expect(document.body.textContent).not.toContain("stale");
});
it("supports keyboard preset selection and preserves the main limit on profile edits",async()=>{
 await render();const selector=Array.from(document.querySelectorAll('[role="combobox"]')).find(el=>document.getElementById(el.getAttribute("aria-labelledby"))?.textContent === "Context window");
 const key=async value=>act(async()=>selector.dispatchEvent(new KeyboardEvent("keydown",{key:value,bubbles:true,cancelable:true})));
 await key("Home");await key("ArrowDown");await key("Enter");expect(input("Context window custom value").value).toBe("256000");
 await click(document.querySelector('[aria-label="Edit profile work"]'));await change(input("Profile context window custom value"),"400000");fetch.mockImplementationOnce(async()=>reply({profile:{...profile,contextWindow:400000}}));await act(async()=>document.querySelector("form").dispatchEvent(new Event("submit",{bubbles:true,cancelable:true})));expect(input("Context window custom value").value).toBe("256000");
});
