"use client";

import { useCallback, useEffect, useMemo, useRef } from "react";
import { isString } from "@/shared/utils/typeChecks.js";
import { useLocalPreference } from "@/shared/hooks/useLocalPreference.js";
import { MAX_PINNED_PAGES, PINNED_PAGES_KEY, normalizePinnedPageIds, readPinnedPageIds } from "./SidebarNavIcons";

export const SETTINGS_ANCHOR_PARAM = "settings";
export const SETTINGS_ANCHOR_EVENT = "durindoor:settings-anchor";
// Settings and the destination route both render late, and a hidden tab never
// runs requestAnimationFrame, so DOM mutations plus a deadline replace a fixed
// frame budget.
const ANCHOR_TIMEOUT_MS = 10000;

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
/** Field marks a required control with an aria-hidden " *" inside its label. */
const labelText = (node) => text(node).replace(/\s*\*$/, "");

function resolveControl(scope, name, controlId) {
  // An explicit id is authoritative. A missing one means the control is not
  // rendered, and a same-named control elsewhere must never take its place.
  if (controlId) {
    const byId = [...scope.querySelectorAll("[id]")].find((node) => node.id === controlId);
    return byId && !byId.disabled ? byId : null;
  }
  const label = [...scope.querySelectorAll("label[for]")].find((node) => labelText(node) === name);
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
  // A named control that is not rendered resolves to nothing: focusing the
  // first input in scope would move focus to an unrelated control.
  const target = names.length
    ? names.map((name) => resolveControl(scope, name, anchor.controlId)).find(Boolean) || null
    : anchor.disclosure ? scope.querySelector("summary") : null;
  if (!target) return false;
  target.focus();
  target.scrollIntoView?.({ block: "center" });
  return true;
}

/** Apply a requested Settings destination once its panel exists. */
export function useSettingsAnchor(pathname, anchors) {
  const token = useRef(0);
  const stopRef = useRef(null);

  const request = useCallback((id) => {
    const anchor = findSettingsAnchor(anchors, id);
    if (!anchor) return;
    stopRef.current?.();
    const current = ++token.current;
    let settled = false;
    let observer = null;
    let timer = null;
    const stop = () => {
      settled = true;
      observer?.disconnect();
      observer = null;
      if (timer !== null) { clearTimeout(timer); timer = null; }
      if (stopRef.current === stop) stopRef.current = null;
    };
    const attempt = () => {
      if (settled || current !== token.current) return;
      if (applySettingsAnchor(anchor, document)) stop();
    };
    stopRef.current = stop;
    const Observer = globalThis.MutationObserver;
    if (Observer && document.body) {
      observer = new Observer(attempt);
      observer.observe(document.body, { childList: true, subtree: true, attributes: true, characterData: true });
    }
    timer = setTimeout(stop, ANCHOR_TIMEOUT_MS);
    attempt();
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
      stopRef.current?.();
      window.removeEventListener("popstate", fromUrl);
      window.removeEventListener("hashchange", fromUrl);
      window.removeEventListener(SETTINGS_ANCHOR_EVENT, fromEvent);
    };
  }, [pathname, request]);
}

/**
 * Browser-local pins. An id this session cannot reach is hidden at render time,
 * and storage is pruned only once `settingsLoaded` is true: before settings
 * arrive a feature-flagged destination is merely unknown, so pruning would
 * delete a pin the user never removed.
 */
export function usePinnedPages(availableHrefs, settingsLoaded = true) {
  const [stored, save] = useLocalPreference(PINNED_PAGES_KEY);
  const ids = useMemo(() => readPinnedPageIds(stored), [stored]);
  const pinned = useMemo(() => normalizePinnedPageIds(stored, availableHrefs), [availableHrefs, stored]);
  const stale = ids.length !== pinned.length || ids.some((id, index) => id !== pinned[index]);

  useEffect(() => {
    if (!settingsLoaded || !stale) return;
    save(JSON.stringify(pinned));
  }, [pinned, save, settingsLoaded, stale]);

  const toggle = useCallback((href) => {
    // An explicit toggle keeps ids that are only hidden while settings load.
    const base = settingsLoaded ? pinned : ids;
    const next = base.includes(href)
      ? base.filter((id) => id !== href)
      : [...new Set([...base, href])].slice(0, MAX_PINNED_PAGES);
    save(JSON.stringify(next));
  }, [ids, pinned, save, settingsLoaded]);

  return [pinned, toggle];
}
