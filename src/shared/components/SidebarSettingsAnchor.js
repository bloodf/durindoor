"use client";

import { useCallback, useEffect, useMemo, useRef } from "react";
import { isString } from "@/shared/utils/typeChecks.js";
import { useLocalPreference } from "@/shared/hooks/useLocalPreference.js";
import { MAX_PINNED_PAGES, PINNED_PAGES_KEY, normalizePinnedPageIds, readPinnedPageIds } from "./SidebarNavIcons";

export const SETTINGS_ANCHOR_PARAM = "settings";
export const SETTINGS_ANCHOR_EVENT = "durindoor:settings-anchor";
// The destination renders after the route settles, so a bounded retry replaces a fixed delay.
const MAX_ATTEMPTS = 120;

export function readSettingsAnchorId(search) {
  try {
    const id = new URLSearchParams(isString(search) ? search : "").get(SETTINGS_ANCHOR_PARAM);
    return isString(id) ? id : "";
  } catch { return ""; }
}

/** An unknown id resolves to nothing, so a stale link can never reach an arbitrary element. */
export function findSettingsAnchor(anchors, id) {
  if (!isString(id) || !id) return null;
  return anchors.find((anchor) => anchor.id === id) || null;
}

const text = (node) => (node?.textContent || "").replace(/\s+/g, " ").trim();

function resolveControl(scope, name) {
  const label = [...scope.querySelectorAll("label[for]")].find((node) => text(node) === name);
  if (label) {
    const control = label.ownerDocument.getElementById(label.getAttribute("for"));
    if (control && !control.disabled) return control;
  }
  const described = [...scope.querySelectorAll("[aria-label]")].find((node) => node.getAttribute("aria-label") === name);
  if (described && !described.disabled) return described;
  return [...scope.querySelectorAll("button")].find((node) => text(node) === name && !node.disabled) || null;
}

/**
 * Open the destination disclosure and focus its control. This only reads and
 * focuses: it never changes a value, submits a form or triggers a save.
 */
export function applySettingsAnchor(anchor, root) {
  if (!anchor || !root) return false;
  const panel = [...root.querySelectorAll('[role="tabpanel"]')]
    .find((node) => node.getAttribute("aria-label") === anchor.panel);
  if (!panel || panel.hidden) return false;

  let scope = panel;
  if (anchor.disclosure) {
    const details = [...panel.querySelectorAll("details")]
      .find((node) => text(node.querySelector("summary")).startsWith(anchor.disclosure));
    if (!details) return false;
    details.open = true;
    scope = details;
  }

  const names = Array.isArray(anchor.control) ? anchor.control : anchor.control ? [anchor.control] : [];
  const target = names.map((name) => resolveControl(scope, name)).find(Boolean)
    || scope.querySelector("input, select, textarea, button");
  if (!target) return false;
  target.focus();
  target.scrollIntoView?.({ block: "center" });
  return true;
}

/** Apply a requested Settings destination once its panel exists. */
export function useSettingsAnchor(pathname, anchors) {
  const token = useRef(0);

  const request = useCallback((id) => {
    const anchor = findSettingsAnchor(anchors, id);
    if (!anchor) return;
    const current = ++token.current;
    let attempts = 0;
    const tick = () => {
      if (current !== token.current) return;
      if (applySettingsAnchor(anchor, document) || ++attempts >= MAX_ATTEMPTS) return;
      globalThis.requestAnimationFrame?.(tick);
    };
    tick();
  }, [anchors]);

  useEffect(() => {
    const fromUrl = () => {
      const id = readSettingsAnchorId(window.location.search);
      if (id) request(id);
    };
    const fromEvent = (event) => request(event?.detail?.id || "");
    fromUrl();
    window.addEventListener("popstate", fromUrl);
    window.addEventListener("hashchange", fromUrl);
    window.addEventListener(SETTINGS_ANCHOR_EVENT, fromEvent);
    return () => {
      token.current += 1;
      window.removeEventListener("popstate", fromUrl);
      window.removeEventListener("hashchange", fromUrl);
      window.removeEventListener(SETTINGS_ANCHOR_EVENT, fromEvent);
    };
  }, [pathname, request]);
}

/**
 * Browser-local pins. Unavailable or removed ids are pruned on read, so a pin
 * can never surface a destination the current session cannot reach.
 */
export function usePinnedPages(availableHrefs) {
  const [stored, save] = useLocalPreference(PINNED_PAGES_KEY);
  const ids = useMemo(() => readPinnedPageIds(stored), [stored]);
  const pinned = useMemo(() => normalizePinnedPageIds(stored, availableHrefs), [availableHrefs, stored]);
  const stale = ids.length !== pinned.length || ids.some((id, index) => id !== pinned[index]);

  useEffect(() => {
    if (stale) save(JSON.stringify(pinned));
  }, [pinned, save, stale]);

  const toggle = useCallback((href) => {
    const next = pinned.includes(href)
      ? pinned.filter((id) => id !== href)
      : [...pinned, href].slice(0, MAX_PINNED_PAGES);
    save(JSON.stringify(next));
  }, [pinned, save]);

  return [pinned, toggle];
}
