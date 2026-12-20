// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useCopyToClipboard, writeClipboard } from "@/shared/hooks/useCopyToClipboard.js";
import { useNotificationStore } from "@/store/notificationStore.js";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let host, root, copy, writeText;

function Clipboard() {
  const clipboard = useCopyToClipboard(200);
  copy = clipboard.copy;
  return React.createElement("output", null, clipboard.copied);
}

beforeEach(async () => {
  vi.useFakeTimers();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  writeText = vi.fn();
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  await act(async () => root.render(React.createElement(Clipboard)));
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  useNotificationStore.getState().clearAll();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("waits for a successful write, ignores older results and resets the latest feedback", async () => {
  let resolve;
  writeText.mockImplementationOnce(() => new Promise((done) => { resolve = done; })).mockResolvedValueOnce(undefined);
  let pending;
  await act(async () => { pending = copy("one", "first"); });
  expect(host.textContent).toBe("");
  await act(async () => { await copy("two", "second"); });
  expect(host.textContent).toBe("second");
  await act(async () => { resolve(); await pending; });
  expect(host.textContent).toBe("second");
  await act(async () => { await vi.advanceTimersByTimeAsync(200); });
  expect(host.textContent).toBe("");
});

it("reports denied copies without disclosing content or leaving a textarea behind", async () => {
  writeText.mockRejectedValue(new Error("sensitive clipboard error"));
  const previous = document.execCommand;
  document.execCommand = vi.fn(() => false);
  try {
    await act(async () => { expect(await copy("sensitive text")).toBe(false); });
    expect(host.textContent).toBe("");
    expect(document.querySelector("textarea")).toBeNull();
    const { notifications } = useNotificationStore.getState();
    expect(notifications).toHaveLength(1);
    expect(notifications[0].type).toBe("error");
    expect(notifications[0].message).not.toContain("sensitive");
  } finally {
    document.execCommand = previous;
  }
});

function stubExecCommand(result = true) {
  const previous = document.execCommand;
  const seen = [];
  document.execCommand = vi.fn(() => {
    const textarea = document.querySelector("textarea");
    seen.push({ value: textarea?.value, parent: textarea?.parentElement });
    return result;
  });
  return { seen, restore: () => { document.execCommand = previous; } };
}

it("does not run the document fallback for a pending write rejected after a newer copy succeeded", async () => {
  let reject;
  writeText.mockImplementationOnce(() => new Promise((_, fail) => { reject = fail; })).mockResolvedValueOnce(undefined);
  const exec = stubExecCommand();
  try {
    let pending;
    await act(async () => { pending = copy("older secret", "first"); });
    await act(async () => { expect(await copy("newer", "second")).toBe(true); });
    await act(async () => { reject(new Error("denied")); expect(await pending).toBe(false); });
    expect(document.execCommand).not.toHaveBeenCalled();
    expect(exec.seen).toEqual([]);
    expect(document.querySelector("textarea")).toBeNull();
    expect(host.textContent).toBe("second");
    expect(useNotificationStore.getState().notifications).toHaveLength(0);
  } finally {
    exec.restore();
  }
});

it("does not run the document fallback after the hook unmounts", async () => {
  let reject;
  writeText.mockImplementationOnce(() => new Promise((_, fail) => { reject = fail; }));
  const exec = stubExecCommand();
  try {
    let pending;
    await act(async () => { pending = copy("unmounted secret", "first"); });
    await act(async () => root.unmount());
    await act(async () => { reject(new Error("denied")); expect(await pending).toBe(false); });
    expect(document.execCommand).not.toHaveBeenCalled();
    expect(document.querySelector("textarea")).toBeNull();
    expect(useNotificationStore.getState().notifications).toHaveLength(0);
  } finally {
    exec.restore();
  }
});

it("keeps the document fallback working for the current attempt inside a modal dialog", async () => {
  let reject;
  writeText.mockImplementationOnce(() => new Promise((_, fail) => { reject = fail; }));
  const exec = stubExecCommand();
  const dialog = document.createElement("dialog");
  dialog.setAttribute("open", "");
  const button = document.createElement("button");
  dialog.appendChild(button);
  document.body.appendChild(dialog);
  button.focus();
  try {
    let pending;
    await act(async () => { pending = copy("current text", "modal"); });
    await act(async () => { reject(new Error("denied")); expect(await pending).toBe(true); });
    expect(exec.seen).toHaveLength(1);
    expect(exec.seen[0].value).toBe("current text");
    expect(exec.seen[0].parent).toBe(dialog);
    expect(document.querySelector("textarea")).toBeNull();
    expect(document.activeElement).toBe(button);
    expect(host.textContent).toBe("modal");
    expect(useNotificationStore.getState().notifications).toHaveLength(0);
  } finally {
    dialog.remove();
    exec.restore();
  }
});

// Two independent hooks in one document (e.g. the Request and Response copy
// buttons of a media provider card) share a single clipboard. The fake below
// records what the document would hold: a native write lands when it resolves,
// the document command lands synchronously.
function mountPair() {
  const pair = {};
  const hooks = {};
  const roots = [];
  const hosts = [];
  const mount = async (name) => {
    const el = document.createElement("div");
    document.body.appendChild(el);
    const instanceRoot = createRoot(el);
    function Instance() {
      const clipboard = useCopyToClipboard(200);
      pair[name] = clipboard.copy;
      hooks[name] = clipboard;
      return React.createElement("output", null, clipboard.copied);
    }
    await act(async () => instanceRoot.render(React.createElement(Instance)));
    roots.push(instanceRoot);
    hosts.push(el);
    return { host: el, root: instanceRoot };
  };
  const cleanup = async () => {
    for (const r of roots) await act(async () => { try { r.unmount(); } catch { /* already unmounted */ } });
    hosts.forEach((h) => h.remove());
  };
  return { pair, hooks, mount, cleanup };
}

function fakeClipboard() {
  const board = { text: null, fallbackWrites: [] };
  const previous = document.execCommand;
  document.execCommand = vi.fn(() => {
    board.text = document.querySelector("textarea").value;
    board.fallbackWrites.push(board.text);
    return true;
  });
  board.restore = () => { document.execCommand = previous; };
  return board;
}

it("cross-instance: a delayed fallback of one hook cannot overwrite a newer copy from another hook", async () => {
  const board = fakeClipboard();
  const { pair, mount, cleanup } = mountPair();
  try {
    const request = await mount("request");
    const response = await mount("response");
    let rejectRequest;
    writeText
      .mockImplementationOnce(() => new Promise((_, fail) => { rejectRequest = fail; }))
      .mockImplementationOnce(async (text) => { board.text = text; });
    let pendingRequest;
    await act(async () => { pendingRequest = pair.request("request body", "request"); });
    await act(async () => { expect(await pair.response("response body", "response")).toBe(true); });
    expect(board.text).toBe("response body");
    await act(async () => { rejectRequest(new Error("denied")); expect(await pendingRequest).toBe(false); });
    expect(document.execCommand).not.toHaveBeenCalled();
    expect(board.fallbackWrites).toEqual([]);
    expect(board.text).toBe("response body");
    expect(document.querySelector("textarea")).toBeNull();
    expect(request.host.textContent).toBe("");
    expect(response.host.textContent).toBe("response");
    expect(useNotificationStore.getState().notifications).toHaveLength(0);
    await act(async () => { await vi.advanceTimersByTimeAsync(200); });
    expect(response.host.textContent).toBe("");
  } finally {
    board.restore();
    await cleanup();
  }
});

it("cross-instance: the newer copy keeps its own fallback and feedback when an older hook is unmounted", async () => {
  const board = fakeClipboard();
  const { pair, mount, cleanup } = mountPair();
  try {
    const request = await mount("request");
    const response = await mount("response");
    let rejectRequest;
    let rejectResponse;
    writeText
      .mockImplementationOnce(() => new Promise((_, fail) => { rejectRequest = fail; }))
      .mockImplementationOnce(() => new Promise((_, fail) => { rejectResponse = fail; }));
    let pendingRequest;
    let pendingResponse;
    await act(async () => { pendingRequest = pair.request("request body", "request"); });
    await act(async () => { pendingResponse = pair.response("response body", "response"); });
    await act(async () => request.root.unmount());
    await act(async () => { rejectResponse(new Error("denied")); expect(await pendingResponse).toBe(true); });
    expect(board.fallbackWrites).toEqual(["response body"]);
    expect(response.host.textContent).toBe("response");
    await act(async () => { rejectRequest(new Error("denied")); expect(await pendingRequest).toBe(false); });
    expect(board.fallbackWrites).toEqual(["response body"]);
    expect(board.text).toBe("response body");
    expect(document.querySelector("textarea")).toBeNull();
    expect(useNotificationStore.getState().notifications).toHaveLength(0);
  } finally {
    board.restore();
    await cleanup();
  }
});

it("cross-instance: unmounting another hook does not invalidate a new action on a surviving hook", async () => {
  const board = fakeClipboard();
  const { pair, mount, cleanup } = mountPair();
  try {
    const request = await mount("request");
    const response = await mount("response");
    await act(async () => { expect(await pair.request("first", "request")).toBe(true); });
    await act(async () => request.root.unmount());
    let rejectResponse;
    writeText.mockImplementationOnce(() => new Promise((_, fail) => { rejectResponse = fail; }));
    let pending;
    await act(async () => { pending = pair.response("after unmount", "response"); });
    await act(async () => { rejectResponse(new Error("denied")); expect(await pending).toBe(true); });
    expect(board.fallbackWrites).toEqual(["after unmount"]);
    expect(response.host.textContent).toBe("response");
  } finally {
    board.restore();
    await cleanup();
  }
});

it("cross-instance: without the async clipboard API the document command runs immediately, in call order", async () => {
  vi.stubGlobal("navigator", {});
  const board = fakeClipboard();
  const { pair, mount, cleanup } = mountPair();
  try {
    const request = await mount("request");
    const response = await mount("response");
    let first;
    let second;
    await act(async () => { first = pair.request("request body", "request"); second = pair.response("response body", "response"); });
    expect(board.fallbackWrites).toEqual(["request body", "response body"]);
    // The older write was already performed synchronously, so it reports true; only its feedback is dropped.
    expect(await first).toBe(true);
    expect(await second).toBe(true);
    expect(board.text).toBe("response body");
    expect(request.host.textContent).toBe("");
    expect(response.host.textContent).toBe("response");
  } finally {
    board.restore();
    await cleanup();
  }
});

it("cross-instance: direct writeClipboard(text) is unaffected by hook copies", async () => {
  const board = fakeClipboard();
  const { pair, mount, cleanup } = mountPair();
  try {
    await mount("response");
    writeText.mockRejectedValueOnce(new Error("denied")).mockResolvedValueOnce(undefined);
    let direct;
    await act(async () => { direct = writeClipboard("direct text"); });
    await act(async () => { expect(await pair.response("hook text", "response")).toBe(true); });
    await act(async () => { await direct; });
    expect(board.fallbackWrites).toEqual(["direct text"]);
  } finally {
    board.restore();
    await cleanup();
  }
});

it("intent: an old copy reference used after unmount leaves before reserving order or touching the clipboard", async () => {
  const board = fakeClipboard();
  const { pair, mount, cleanup } = mountPair();
  try {
    const request = await mount("request");
    const response = await mount("response");
    let resolveResponse;
    writeText.mockImplementationOnce(() => new Promise((done) => { resolveResponse = done; }));
    let pending;
    await act(async () => { pending = pair.response("response body", "response"); });
    const oldCopy = pair.request;
    await act(async () => request.root.unmount());
    await act(async () => { expect(await oldCopy("stale fictional text", "request")).toBe(false); });
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(board.fallbackWrites).toEqual([]);
    expect(useNotificationStore.getState().notifications).toHaveLength(0);
    // Had the stale call reserved the global order, this newer-looking write would have won it.
    await act(async () => { resolveResponse(); expect(await pending).toBe(true); });
    expect(response.host.textContent).toBe("response");
  } finally {
    board.restore();
    await cleanup();
  }
});

it("intent: stays current until a newer intent, an explicit copy anywhere, unmount or its own scope is cancelled", async () => {
  const { hooks, mount, cleanup } = mountPair();
  try {
    await mount("a");
    const second = await mount("b");
    const older = hooks.a.beginCopy("k1");
    const sibling = hooks.a.beginCopy("k2");
    // Starting a newer intent supersedes the older one without blocking it from being replaced.
    expect(older.isCurrent()).toBe(false);
    expect(sibling.isCurrent()).toBe(true);
    // Cancelling another scope does not touch it; cancelling its own scope does.
    hooks.a.cancelCopy("k1");
    expect(sibling.isCurrent()).toBe(true);
    hooks.a.cancelCopy("k2");
    expect(sibling.isCurrent()).toBe(false);
    // An intent begun after the cancellation is valid again.
    const fresh = hooks.a.beginCopy("k2");
    expect(fresh.isCurrent()).toBe(true);
    // An explicit copy from a different instance supersedes it.
    await act(async () => { expect(await hooks.b.copy("explicit fictional text", "modal")).toBe(true); });
    expect(fresh.isCurrent()).toBe(false);
    // Unmounting another instance leaves a surviving instance's intent alone; unmounting its own ends it.
    const survivor = hooks.a.beginCopy("k3");
    await act(async () => second.root.unmount());
    expect(survivor.isCurrent()).toBe(true);
    const own = hooks.a.beginCopy("k4");
    await cleanup();
    expect(own.isCurrent()).toBe(false);
    expect(hooks.a.beginCopy("k5").isCurrent()).toBe(false);
  } finally {
    await cleanup();
  }
});

it("intent: an intent begun after unmount does not claim the order of a surviving instance", async () => {
  const { hooks, mount, cleanup } = mountPair();
  try {
    const gone = await mount("gone");
    await mount("kept");
    const kept = hooks.kept.beginCopy("k1");
    await act(async () => gone.root.unmount());
    expect(hooks.gone.beginCopy("k1").isCurrent()).toBe(false);
    expect(kept.isCurrent()).toBe(true);
  } finally {
    await cleanup();
  }
});

it("intent: starting an intent does not drop the feedback of a write already in flight", async () => {
  let resolve;
  writeText.mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
  let pending;
  await act(async () => { pending = copy("fictional text", "first"); });
  const { hooks, mount, cleanup } = mountPair();
  try {
    await mount("other");
    hooks.other.beginCopy("k1");
    await act(async () => { resolve(); expect(await pending).toBe(true); });
    expect(host.textContent).toBe("first");
  } finally {
    await cleanup();
  }
});

// A key reveal answers first and only then hands its text to the browser. The
// native write can still be waiting for a decision when the key is rotated,
// revoked or another reveal starts.
function holdNative() {
  const w = {};
  writeText.mockImplementationOnce(() => new Promise((resolve, reject) => { w.resolve = resolve; w.reject = reject; }));
  return w;
}

it("late fallback: an intent cancelled while the browser decides never reaches the document command", async () => {
  const board = fakeClipboard();
  const { hooks, mount, cleanup } = mountPair();
  try {
    const a = await mount("a");
    const w = holdNative();
    const intent = hooks.a.beginCopy("k1");
    let pending;
    await act(async () => { pending = intent.copy("cancelled text", "reveal_k1"); });
    await act(async () => hooks.a.cancelCopy("k1"));
    await act(async () => { w.reject(new Error("denied")); expect(await pending).toBe(false); });
    expect(board.fallbackWrites).toEqual([]);
    expect(document.querySelector("textarea")).toBeNull();
    expect(a.host.textContent).toBe("");
    expect(useNotificationStore.getState().notifications).toHaveLength(0);
  } finally {
    board.restore();
    await cleanup();
  }
});

it("late fallback: a newer intent starting while the browser decides withholds the older fallback only", async () => {
  const board = fakeClipboard();
  const { hooks, mount, cleanup } = mountPair();
  try {
    await mount("a");
    const w = holdNative();
    const older = hooks.a.beginCopy("k1");
    let pending;
    await act(async () => { pending = older.copy("older text", "reveal_k1"); });
    const newer = hooks.a.beginCopy("k2");
    await act(async () => { w.reject(new Error("denied")); expect(await pending).toBe(false); });
    expect(board.fallbackWrites).toEqual([]);
    expect(useNotificationStore.getState().notifications).toHaveLength(0);
    // The newer intent is untouched and its own write still gets a fallback.
    expect(newer.isCurrent()).toBe(true);
    writeText.mockRejectedValueOnce(new Error("denied"));
    await act(async () => { expect(await newer.copy("newer text", "reveal_k2")).toBe(true); });
    expect(board.fallbackWrites).toEqual(["newer text"]);
  } finally {
    board.restore();
    await cleanup();
  }
});

it("late fallback: a native write that already landed still reports success after the intent is cancelled", async () => {
  const board = fakeClipboard();
  const { hooks, mount, cleanup } = mountPair();
  try {
    const a = await mount("a");
    const w = holdNative();
    const intent = hooks.a.beginCopy("k1");
    let pending;
    await act(async () => { pending = intent.copy("landed text", "reveal_k1"); });
    await act(async () => hooks.a.cancelCopy("k1"));
    await act(async () => { w.resolve(); expect(await pending).toBe(true); });
    expect(a.host.textContent).toBe("reveal_k1");
    expect(board.fallbackWrites).toEqual([]);
    expect(useNotificationStore.getState().notifications).toHaveLength(0);
  } finally {
    board.restore();
    await cleanup();
  }
});

it("late fallback: another scope, another instance or an unbound copy cannot withhold the current fallback", async () => {
  const board = fakeClipboard();
  const { hooks, mount, cleanup } = mountPair();
  try {
    await mount("a");
    await mount("b");
    const w = holdNative();
    const intent = hooks.a.beginCopy("k1");
    let pending;
    await act(async () => { pending = intent.copy("current text", "reveal_k1"); });
    await act(async () => { hooks.a.cancelCopy("k2"); hooks.b.cancelCopy("k1"); });
    await act(async () => { w.reject(new Error("denied")); expect(await pending).toBe(true); });
    expect(board.fallbackWrites).toEqual(["current text"]);

    // An unbound copy shares no identity with an intent, even one named like its id.
    const w2 = holdNative();
    let plain;
    await act(async () => { plain = hooks.a.copy("plain text", "k1"); });
    await act(async () => hooks.a.cancelCopy("k1"));
    await act(async () => { w2.reject(new Error("denied")); expect(await plain).toBe(true); });
    expect(board.fallbackWrites).toEqual(["current text", "plain text"]);
    expect(useNotificationStore.getState().notifications).toHaveLength(0);
  } finally {
    board.restore();
    await cleanup();
  }
});

it("late fallback: an intent that is no longer current writes nothing", async () => {
  const board = fakeClipboard();
  const { hooks, mount, cleanup } = mountPair();
  try {
    await mount("a");
    const cancelled = hooks.a.beginCopy("k1");
    hooks.a.cancelCopy("k1");
    const superseded = hooks.a.beginCopy("k2");
    hooks.a.beginCopy("k3");
    await act(async () => {
      expect(await cancelled.copy("cancelled text")).toBe(false);
      expect(await superseded.copy("superseded text")).toBe(false);
    });
    expect(writeText).not.toHaveBeenCalled();
    expect(board.fallbackWrites).toEqual([]);
    await cleanup();
    expect(await hooks.a.beginCopy("k4").copy("unmounted text")).toBe(false);
    expect(writeText).not.toHaveBeenCalled();
  } finally {
    board.restore();
    await cleanup();
  }
});

it("residual: a new attempt on the same instance clears the feedback it already showed", async () => {
  const { hooks, mount, cleanup } = mountPair();
  try {
    const a = await mount("a");
    await act(async () => { expect(await hooks.a.copy("fictional text", "first")).toBe(true); });
    expect(a.host.textContent).toBe("first");
    await act(async () => { hooks.a.beginCopy("k1"); });
    expect(a.host.textContent).toBe("");
  } finally {
    await cleanup();
  }
});

it("residual: a native write landing after a newer attempt on its own instance still reports success without feedback", async () => {
  const board = fakeClipboard();
  const { hooks, mount, cleanup } = mountPair();
  try {
    const a = await mount("a");
    const w = holdNative();
    const older = hooks.a.beginCopy("k1");
    let pending;
    await act(async () => { pending = older.copy("older text", "reveal_k1"); });
    hooks.a.beginCopy("k1");
    await act(async () => { w.resolve(); expect(await pending).toBe(true); });
    expect(a.host.textContent).toBe("");
    expect(board.fallbackWrites).toEqual([]);
    expect(useNotificationStore.getState().notifications).toHaveLength(0);
  } finally {
    board.restore();
    await cleanup();
  }
});

it("residual: an attempt on another instance leaves shown feedback to its own timer", async () => {
  const { hooks, mount, cleanup } = mountPair();
  try {
    const a = await mount("a");
    await mount("b");
    await act(async () => { expect(await hooks.a.copy("fictional text", "first")).toBe(true); });
    await act(async () => { hooks.b.beginCopy("k1"); });
    expect(a.host.textContent).toBe("first");
    await act(async () => { await vi.advanceTimersByTimeAsync(200); });
    expect(a.host.textContent).toBe("");
  } finally {
    await cleanup();
  }
});
