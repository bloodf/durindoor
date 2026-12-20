"use client";

import { useSyncExternalStore } from "react";

const subscribe = () => () => {};
const client = () => true;
const server = () => false;

/** Delay browser-only drafts and timers until React has matched the server view. */
export function useHydrated() {
  return useSyncExternalStore(subscribe, client, server);
}
