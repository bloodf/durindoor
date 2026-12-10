"use client";

import { useLayoutEffect } from "react";

/**
 * Mirrors the production root layout for the demo: while the dashboard demo is
 * mounted, `<html>` unconditionally carries `data-ui="v5"`. The attribute is
 * removed on unmount so the homepage and login keep their own look after client
 * navigation.
 */
export default function UiV5Root() {
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.setAttribute("data-ui", "v5");
    return () => root.removeAttribute("data-ui");
  }, []);
  return null;
}
