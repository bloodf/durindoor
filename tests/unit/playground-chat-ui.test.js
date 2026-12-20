// @vitest-environment happy-dom
import React, { act, useEffect } from "react";
import { renderToString } from "react-dom/server";
import { createRoot, hydrateRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import Playground from "@/app/(dashboard)/dashboard/playground/PlaygroundPageClient.js";

const group = {
  providerId: "codex", providerName: "Codex",
  connections: [{ id: "one" }, { id: "two" }],
  models: [{ providerId: "codex", id: "codex/a", name: "Alpha", requestModel: "codex/a" }],
};
const discovery = vi.hoisted(() => vi.fn());
vi.mock("@/app/(dashboard)/dashboard/playground/usePlaygroundDiscovery", async (importOriginal) => {
  const original = await importOriginal();

  discovery.mockImplementation(original.usePlaygroundDiscovery);
  return { usePlaygroundDiscovery: discovery };
});

function useFixtureDiscovery(setGroups, setLoading) {
  useEffect(() => { setGroups([group]); setLoading(false); }, [setGroups, setLoading]);
  return {};
}

const realDiscovery = discovery.getMockImplementation();
let host, root;
beforeEach(() => {
  discovery.mockImplementation(useFixtureDiscovery);
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  vi.stubGlobal("fetch", vi.fn());
  localStorage.setItem("basic-chat.draft", "hello");
  localStorage.setItem("playground.activeConnectionId", "two");
  localStorage.setItem("basic-chat.sessions", JSON.stringify([{
    id: "chat", providerId: "codex", modelId: "codex/a", title: "Saved",
    messages: [{ id: "old", role: "assistant", content: "", status: "streaming" }],
  }]));
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  localStorage.clear();
});

const mount = () => act(async () => root.render(React.createElement(Playground)));
const click = (selector) => act(async () => host.querySelector(selector).click());

it("hydrates saved history without exposing it on the server, rewriting it or sending", async () => {
  await act(async () => root.unmount());
  const storage = localStorage;
  const history = JSON.parse(storage.getItem("basic-chat.sessions"));
  history.unshift({ id: "older", title: "Legacy chat" });
  storage.setItem("basic-chat.sessions", JSON.stringify(history, null, 2));
  storage.setItem("basic-chat.activeSessionId", "chat");
  const getItem = vi.fn(storage.getItem.bind(storage));
  const setItem = vi.fn();
  vi.stubGlobal("localStorage", { getItem, setItem });
  const app = React.createElement(React.StrictMode, null, React.createElement(Playground));
  host.innerHTML = renderToString(app);
  expect(getItem).not.toHaveBeenCalled();
  expect(host.textContent).not.toContain("Stopped");
  const onRecoverableError = vi.fn();
  await act(async () => { root = hydrateRoot(host, app, { onRecoverableError }); });
  expect(onRecoverableError).not.toHaveBeenCalled();
  expect(host.querySelector('[role="log"]').textContent).toContain("Stopped");
  expect(host.querySelector('[aria-label="Message input"]').value).toBe("hello");
  expect(setItem).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});

it("does not persist a discovery placeholder over empty saved history", async () => {
  localStorage.setItem("basic-chat.sessions", "[]");
  localStorage.setItem("basic-chat.activeProviderId", "other");
  const setItem = vi.fn();
  vi.stubGlobal("localStorage", { getItem: localStorage.getItem.bind(localStorage), setItem });
  await mount();
  expect(host.querySelector('[aria-label="Message input"]').value).toBe("hello");
  expect(setItem).not.toHaveBeenCalled();
  await act(async () => [...host.querySelectorAll("button")].find((node) => node.textContent.includes("Use Auto")).click());
  expect(setItem.mock.calls).toEqual([
    ["playground.activeConnectionId", "auto"],
    ["basic-chat.activeProviderId", "codex"],
  ]);
  expect(fetch).not.toHaveBeenCalled();
});

it.each([
  "basic-chat.sessions", "basic-chat.activeSessionId", "basic-chat.activeProviderId",
  "basic-chat.draft", "playground.reasoningEffort", "playground.activeConnectionId",
])("keeps changes in memory when reading %s fails", async (blocked) => {
  const storage = localStorage;
  const setItem = vi.fn();
  vi.stubGlobal("localStorage", {
    getItem(key) {
      if (key === blocked) throw new DOMException("Blocked", "SecurityError");
      return storage.getItem(key);
    },
    setItem,
  });
  await mount();
  expect(host.textContent).toContain("Local storage unavailable");
  expect(host.querySelector('[aria-label="Message input"]').value).toBe(blocked === "basic-chat.draft" ? "" : "hello");
  if (blocked === "basic-chat.activeProviderId" || blocked === "playground.activeConnectionId") {
    expect(host.querySelector('[aria-label="Send message"]').disabled).toBe(true);
    await act(async () => [...host.querySelectorAll("button")].find((node) => node.textContent.includes("Use Auto")).click());
    expect(host.querySelector('[aria-label="Send message"]').disabled).toBe(false);
  }
  expect(setItem).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});

it("leaves unreadable history intact and restores the draft", async () => {
  localStorage.setItem("basic-chat.sessions", "[broken");
  await mount();
  expect(localStorage.getItem("basic-chat.sessions")).toBe("[broken");
  expect(host.querySelector('[aria-label="Message input"]').value).toBe("hello");
  expect(fetch).not.toHaveBeenCalled();
});

it("keeps the composer available after a rejected write", async () => {
  const storage = localStorage;
  storage.setItem("playground.activeConnectionId", "removed");
  vi.stubGlobal("localStorage", {
    getItem: storage.getItem.bind(storage),
    setItem() { throw new DOMException("Full", "QuotaExceededError"); },
  });
  await mount();
  await act(async () => [...host.querySelectorAll("button")].find((node) => node.textContent.includes("Use Auto")).click());
  expect(host.textContent).toContain("Local storage unavailable");
  expect(host.querySelector('[aria-label="Message input"]').value).toBe("hello");
  expect(fetch).not.toHaveBeenCalled();
});

it("pages through history independently of the current chat actions and restores the selected conversation", async () => {
  const sessions = Array.from({ length: 12 }, (_, i) => ({
    id: String(i), title: `Chat ${i}`, providerId: "codex", modelId: "codex/a",
    updatedAt: new Date(2026, 0, 12 - i).toISOString(),
    messages: [{ id: String(i), role: "user", content: `Message ${i}` }],
  }));
  localStorage.setItem("basic-chat.sessions", JSON.stringify(sessions));
  localStorage.setItem("basic-chat.activeSessionId", "0");
  await mount();
  await click('[aria-label="History"]');
  const dialog = host.querySelector('[role="dialog"]');
  const list = dialog.querySelector('[aria-label="Chat history conversations"]');
  expect(list.tabIndex).toBe(0);
  expect(list.querySelectorAll("button")).toHaveLength(10);
  expect(list.contains(dialog.querySelector("nav"))).toBe(false);
  await click('[aria-label="Next page"]');
  expect(list.querySelectorAll("button")).toHaveLength(2);
  expect(list.textContent).toContain("Message 10");
  expect(list.textContent).not.toContain("Message 0");
  expect(dialog.textContent).toContain("Chat 0");
  await click('[aria-label="Chat history conversations"] button');
  expect(host.querySelector('[role="dialog"]')).toBeNull();
  expect(host.querySelector('[role="log"]').textContent).toContain("Message 10");
  await click('[aria-label="History"]');
  await click('[aria-label="Previous page"]');
  expect(host.querySelector('[aria-label="Chat history conversations"]').textContent).toContain("Message 0");
  expect(host.querySelector('[aria-label="Message input"]').value).toBe("hello");
  expect(fetch).not.toHaveBeenCalled();
});

it("keeps a reselected chat and pin, and honours cancelled deletion", async () => {
  await mount();
  await click('[role="combobox"]');
  await click('[role="option"]');
  expect(localStorage.getItem("playground.activeConnectionId")).toBe("two");
  expect(host.querySelector('[role="log"]').textContent).toContain("Stopped");
  vi.stubGlobal("confirm", vi.fn(() => false));
  await click('[aria-label="History"]');
  await act(async () => [...host.querySelectorAll("button")].find((node) => node.textContent.includes("Delete chat")).click());
  expect(confirm).toHaveBeenCalledOnce();
  expect(JSON.parse(localStorage.getItem("basic-chat.sessions"))).toHaveLength(1);
  expect(fetch).not.toHaveBeenCalled();
});

it("renders each stream only in its own turn and retains partial output on Stop", async () => {
  fetch.mockImplementation(async (_, { signal }) => {
    const read = vi.fn().mockResolvedValueOnce({ value: new TextEncoder().encode('data: {"choices":[{"delta":{"content":"partial"}}]}\n\n') })
      .mockImplementation(() => new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason))));
    return { ok: true, body: { getReader: () => ({ read }) } };
  });
  await mount();
  await click('[aria-label="Send message"]');
  const log = host.querySelector('[role="log"]');
  expect(log.textContent.match(/partial/g)).toHaveLength(1);
  expect(fetch.mock.calls[0][1].headers["x-connection-id"]).toBe("two");
  await act(async () => [...host.querySelectorAll("button")].find((node) => node.textContent.includes("Stop")).click());
  expect(log.textContent.match(/Stopped/g)).toHaveLength(2);
  expect(log.textContent).toContain("partial");
});

it("requires an explicit switch to Auto when a saved account disappears", async () => {
  localStorage.setItem("playground.activeConnectionId", "removed");
  await mount();
  expect(host.querySelector('[aria-label="Send message"]').disabled).toBe(true);
  await act(async () => [...host.querySelectorAll("button")].find((node) => node.textContent.includes("Use Auto")).click());
  expect(host.querySelector('[aria-label="Send message"]').disabled).toBe(false);
  expect(fetch).not.toHaveBeenCalled();
});

it("recovers a stale session id without reusing a different provider's pin or losing input", async () => {
  localStorage.setItem("basic-chat.activeSessionId", "deleted");
  localStorage.setItem("basic-chat.activeProviderId", "other");
  localStorage.setItem("playground.reasoningEffort", "high");
  await mount();
  expect(localStorage.getItem("basic-chat.activeSessionId")).toBe("chat");
  expect(host.querySelector('[aria-label="Message input"]').value).toBe("hello");
  expect(host.querySelector('[aria-label="Send message"]').disabled).toBe(true);
  await act(async () => [...host.querySelectorAll("button")].find((node) => node.textContent.includes("Use Auto")).click());
  expect(localStorage.getItem("basic-chat.activeProviderId")).toBe("codex");
  expect(localStorage.getItem("playground.reasoningEffort")).toBe("high");
  expect(host.querySelector('[aria-label="Send message"]').disabled).toBe(false);
  expect(fetch).not.toHaveBeenCalled();
});

it("renders only local image data from saved attachments without an optimizer request", async () => {
  const dataUrl = "data:image/png;base64,AAAA";
  const [session] = JSON.parse(localStorage.getItem("basic-chat.sessions"));
  session.messages = [{ id: "images", role: "user", content: "pictures", attachments: [
    { id: "local", name: "local.png", dataUrl },
    { id: "remote", name: "remote.png", dataUrl: "https://example.invalid/remote.png" },
  ] }];
  localStorage.setItem("basic-chat.sessions", JSON.stringify([session]));
  await mount();
  const log = host.querySelector('[role="log"]');
  expect(log.querySelectorAll("img")).toHaveLength(1);
  const preview = log.querySelector('img[alt="local.png"]');
  expect(preview.getAttribute("src")).toBe(dataUrl);
  expect(preview.hasAttribute("srcset")).toBe(false);
  expect(log.querySelector('a[href^="https:"]')).toBeNull();
  expect(fetch).not.toHaveBeenCalled();
});

const node = { id: "alpha", provider: "openai-compatible-alpha", name: "Alpha" };

it.each([
  [[], "Connect a provider"],
  [[{ ...node, canDiscoverModels: false }], "Manage providers"],
])("guides setup after discovery resolves with %j", async (connections, label) => {
  discovery.mockImplementation(realDiscovery);
  localStorage.clear();
  let resolve;
  fetch.mockReturnValueOnce(new Promise((done) => { resolve = done; }));
  await mount();
  expect(host.textContent).toContain("Loading providers and models");
  expect(host.querySelector('a[href="/dashboard/providers"]')).toBeNull();
  await act(async () => resolve(Response.json({ connections })));
  expect(host.querySelector('a[href="/dashboard/providers"]').textContent).toBe(label);
  expect(host.querySelector('[role="alert"]')).toBeNull();
  expect(host.textContent).not.toContain("Start a conversation");
  expect(host.querySelector('[aria-label="Send message"]').disabled).toBe(true);
  expect(fetch).toHaveBeenCalledOnce();
});

it("retries failed discovery without sending a saved draft or replacing a stale chat", async () => {
  discovery.mockImplementation(realDiscovery);
  fetch.mockRejectedValueOnce(new TypeError("offline"))
    .mockResolvedValueOnce(Response.json({ connections: [node] }))
    .mockResolvedValueOnce(Response.json([{ id: "m1" }]));
  await mount();
  expect(host.querySelectorAll('[role="alert"]')).toHaveLength(1);
  expect(host.querySelector('[role="alert"]').textContent).toContain("offline");
  expect(host.querySelector('[role="log"]').textContent).toContain("Stopped");
  await click('[role="alert"] button');
  expect(host.querySelector('[role="alert"]')).toBeNull();
  expect(host.textContent).toContain("Saved model unavailable");
  expect(host.querySelector('[role="log"]').textContent).toContain("Stopped");
  expect(host.querySelector('[aria-label="Message input"]').value).toBe("hello");
  expect(host.querySelector('[aria-label="Send message"]').disabled).toBe(true);
  expect(fetch.mock.calls.map(([url]) => url)).toEqual(["/api/providers", "/api/providers", "/api/providers/alpha/models"]);
});

it("retries partial discovery while keeping usable models, history, draft and a stale pin", async () => {
  discovery.mockImplementation(realDiscovery);
  const connections = [node, { id: "beta", provider: "openai-compatible-beta" }];
  const history = JSON.stringify([{
    id: "chat", providerId: node.provider, modelId: node.provider + "/m1", title: "Saved",
    messages: [{ id: "old", role: "user", content: "Previous message" }],
  }]);
  localStorage.setItem("basic-chat.sessions", history);
  let release;
  fetch.mockResolvedValueOnce(Response.json({ connections }))
    .mockResolvedValueOnce(Response.json([{ id: "m1" }]))
    .mockRejectedValueOnce(new TypeError("private failure details"))
    .mockResolvedValueOnce(Response.json({ connections }))
    .mockResolvedValueOnce(Response.json([{ id: "m1" }]))
    .mockReturnValueOnce(new Promise((resolve) => { release = resolve; }));
  await mount();
  expect(host.querySelector('[role="combobox"]').disabled).toBe(false);
  expect(host.querySelector('[role="alert"]')).toBeNull();
  expect(host.textContent).not.toContain("private failure details");
  expect(host.textContent).toContain("Model list may be incomplete");
  await click('[role="status"] button');
  expect(host.querySelector('[aria-label="Send message"]').disabled).toBe(true);
  await act(async () => release(Response.json([{ id: "m2" }])));
  expect(host.textContent).not.toContain("Model list may be incomplete");
  expect(host.querySelector('[role="log"]').textContent).toContain("Previous message");
  expect(host.querySelector('[aria-label="Message input"]').value).toBe("hello");
  expect(localStorage.getItem("playground.activeConnectionId")).toBe("two");
  expect(localStorage.getItem("basic-chat.sessions")).toBe(history);
  expect(localStorage.getItem("basic-chat.draft")).toBe("hello");
  await click('[role="combobox"]');
  expect(host.querySelectorAll('[role="option"]')).toHaveLength(2);
  const reads = ["/api/providers", "/api/providers/alpha/models", "/api/providers/beta/models"];
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([...reads, ...reads]);
});

it("offers retry if the only live model request fails", async () => {
  discovery.mockImplementation(realDiscovery);
  localStorage.clear();
  fetch.mockResolvedValueOnce(Response.json({ connections: [node] })).mockRejectedValueOnce(new TypeError("offline"));
  await mount();
  expect(host.querySelector('[role="alert"] button').textContent).toContain("Retry loading models");
  expect(host.textContent).not.toContain("Start a conversation");
  expect(host.querySelector('a[href="/dashboard/providers"]')).toBeNull();
});

it("keeps saved messages and history accessible alongside provider setup", async () => {
  discovery.mockImplementation(realDiscovery);
  fetch.mockResolvedValueOnce(Response.json({ connections: [] }));
  await mount();
  expect(host.querySelector('[role="log"]').textContent).toContain("Stopped");
  expect(host.querySelector('a[href="/dashboard/providers"]').textContent).toBe("Connect a provider");
  await click('[aria-label="History"]');
  expect(host.querySelector('[role="dialog"]').textContent).toContain("Saved");
  expect(fetch).toHaveBeenCalledOnce();
});
