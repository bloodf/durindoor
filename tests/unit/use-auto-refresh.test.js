// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useAutoRefresh } from "@/app/(dashboard)/dashboard/usage/components/ProviderLimits/useAutoRefresh.js";
import { AUTO_REFRESH_STORAGE_KEY, REFRESH_INTERVAL_MS } from "@/app/(dashboard)/dashboard/usage/components/ProviderLimits/utils.js";

let root, hook, hidden, refresh;
function Harness() {
  const value = useAutoRefresh(refresh);
  React.useEffect(() => { hook = value; }, [value]);
  return null;
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  hidden = false;
  vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
  refresh = { current: vi.fn() };
  localStorage.clear();
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  localStorage.clear();
});

function mount() {
  root = createRoot(document.createElement("div"));
  act(() => root.render(React.createElement(Harness)));
}

it("hydrates a disabled preference without starting or echoing it", () => {
  localStorage.setItem(AUTO_REFRESH_STORAGE_KEY, "false");
  const write = vi.spyOn(localStorage, "setItem");
  const timer = vi.spyOn(globalThis, "setTimeout");
  const container = document.createElement("div");
  const view = React.createElement(Harness);
  container.innerHTML = renderToString(view);
  act(() => { root = hydrateRoot(container, view); });
  expect(hook.autoRefresh).toBe(false);
  expect(hook.schedulerRef.current).toBeNull();
  expect(timer).not.toHaveBeenCalledWith(expect.any(Function), REFRESH_INTERVAL_MS);
  expect(write).not.toHaveBeenCalled();
  act(() => hook.setAutoRefresh(value => !value));
  expect(localStorage.getItem(AUTO_REFRESH_STORAGE_KEY)).toBe("true");
  expect(hook.schedulerRef.current).toBeTruthy();
});

it("starts on first visibility and catches up only after a later pause", async () => {
  hidden = true;
  const write = vi.spyOn(localStorage, "setItem");
  mount();
  expect(write).not.toHaveBeenCalled();
  expect(hook.schedulerRef.current).toBeNull();
  const change = async (value) => {
    hidden = value;
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
  };
  await vi.advanceTimersByTimeAsync(REFRESH_INTERVAL_MS);
  await change(false);
  expect(refresh.current).not.toHaveBeenCalled();
  expect(hook.schedulerRef.current.getNextRefreshAt()).toBe(Date.now() + REFRESH_INTERVAL_MS);
  await change(true);
  await vi.advanceTimersByTimeAsync(REFRESH_INTERVAL_MS);
  expect(refresh.current).not.toHaveBeenCalled();
  await change(false);
  expect(refresh.current).toHaveBeenCalledExactlyOnceWith(false);
});

it("keeps functional updates local when storage throws and stops disabled timers", async () => {
  const blocked = () => { throw new Error("blocked"); };
  vi.spyOn(localStorage, "getItem").mockImplementation(blocked);
  vi.spyOn(localStorage, "setItem").mockImplementation(blocked);
  mount();
  expect(hook.autoRefresh).toBe(true);
  const toggle = () => hook.setAutoRefresh(value => !value);
  act(() => { toggle(); toggle(); });
  expect(hook.autoRefresh).toBe(true);
  act(toggle);
  expect(hook.autoRefresh).toBe(false);
  expect(hook.schedulerRef.current).toBeNull();
  await vi.advanceTimersByTimeAsync(REFRESH_INTERVAL_MS);
  expect(refresh.current).not.toHaveBeenCalled();
});
