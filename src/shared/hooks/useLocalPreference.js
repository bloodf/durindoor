"use client";

import { useCallback, useState, useSyncExternalStore } from "react";

const serverValue = () => null;

/**
 * Read a browser-local string after hydration. Only explicit user actions write
 * it. A missing key or blocked storage keeps changes in this view instead.
 */
export function useLocalPreference(key, initial = null) {
  const [local, setLocal] = useState(initial);
  const subscribe = useCallback((notify) => {
    if (!key) return () => {};
    const onStorage = (event) => {
      if (event.key == null || event.key === key) notify();
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener(key, notify);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(key, notify);
    };
  }, [key]);
  const read = useCallback(() => {
    try { return key ? globalThis.localStorage.getItem(key) : null; }
    catch { return null; }
  }, [key]);
  const saved = useSyncExternalStore(subscribe, read, serverValue);

  const save = useCallback((value) => {
    if (key) {
      try {
        globalThis.localStorage.setItem(key, value);
        setLocal(null);
        // Native storage events only reach other documents.
        window.dispatchEvent(new Event(key));
        return true;
      } catch { /* Storage can be unavailable even when reads succeeded. */ }
    }
    setLocal(value);
    return false;
  }, [key]);
  return [local ?? saved, save];
}
