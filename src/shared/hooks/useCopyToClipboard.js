"use client";

import { useState, useCallback, useEffect, useRef } from "react";
import { useNotificationStore } from "@/store/notificationStore";

/**
 * Copy text, falling back to the document command if clipboard access fails.
 * The fallback runs only after the async API rejects, so `isCurrent` lets a
 * caller cancel it once the attempt is superseded or its owner unmounted.
 * A cancelled fallback never touches the DOM or clipboard and rejects, so
 * the caller sees the copy as not performed.
 * @param {string} text
 * @param {() => boolean} [isCurrent] - Checked before the fallback; defaults to always current.
 */
export async function writeClipboard(text, isCurrent = () => true) {
  if (navigator?.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      // Clipboard access can be denied even when the API exists.
    }
  }
  if (!isCurrent()) throw new Error("Clipboard write superseded");
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  const focused = document.activeElement;
  // Elements outside a modal dialog are inert, including a body-level textarea.
  (focused?.closest?.("dialog[open]") ?? document.body).appendChild(textarea);
  try {
    textarea.select();
    if (!document.execCommand("copy")) throw new Error("Clipboard access denied");
  } finally {
    textarea.remove();
    focused?.focus?.({ preventScroll: true });
  }
}

// Identity of the newest hook-initiated copy in this document. It is a bare
// counter shared by every hook instance because they all write to the same
// clipboard; it holds neither text nor callbacks, and unmounting an instance
// never touches it, so one card closing cannot invalidate another's action.
let latestCopy = 0;

// Order of explicit actions: every hook-initiated `copy` and every intent
// started with `beginCopy`. It is separate from `latestCopy` so that merely
// clicking "reveal" does not drop the feedback of a write already in flight.
let latestAction = 0;

/**
 * Only the latest completed write can set feedback, across every hook instance
 * in the document (two cards share one clipboard). A write superseded by a newer
 * `copy` or `beginCopy` (from this or any other instance), by `cancelCopy` of its
 * own intent, or by unmount of its own instance never starts the document-command fallback and resolves `false`, so stale text
 * cannot overwrite a newer copy; the fallback of the current attempt still runs,
 * inside an open modal dialog too. Never include the clipboard contents or the
 * browser error in the failure message.
 *
 * What this cannot do: once `navigator.clipboard.writeText` has been called the
 * browser owns the write. It cannot be cancelled or ordered against another
 * in-flight native write, and it can still land, and resolve `true`, after a
 * newer action or `cancelCopy`; only the later fallback is withheld (and the
 * feedback, once a newer `copy` or unmount supersedes it). Without the async API the
 * fallback runs synchronously inside `copy`, so there is no late window: calls
 * land in call order, and an older call's text is already copied (it resolves
 * `true`) while its feedback is dropped once a newer copy starts. Feedback
 * already shown by another instance is not cleared early; it expires on that
 * instance's own timer. A direct `writeClipboard(text)` call takes no part in
 * this ordering.
 *
 * A reference to `copy` from an instance that has already unmounted returns
 * `false` before it reserves any order or touches the clipboard.
 *
 * For a copy that must first await something (a key reveal), `beginCopy` marks
 * the click and returns an intent whose `copy` ties the write to it;
 * `cancelCopy` invalidates the intent of one scope. See their docs below.
 * @param {number} resetDelay - Time in ms before resetting copied state (default: 2000)
 * @returns {{
 *   copied: string|null,
 *   copy: (text: string, id?: string) => Promise<boolean>,
 *   beginCopy: (scope?: string) => { isCurrent: () => boolean, copy: (text: string, id?: string) => Promise<boolean> },
 *   cancelCopy: (scope?: string) => void,
 * }}
 */
export function useCopyToClipboard(resetDelay = 2000) {
  const [copied, setCopied] = useState(null);
  const timeoutRef = useRef(null);
  const mounted = useRef(true);
  // The newest intent of this instance, by identity only; it holds no text.
  const currentIntent = useRef(null);
  // Counts this instance's `beginCopy` calls, so a write started before the
  // newest one cannot show feedback after it. A number only; no text.
  const began = useRef(0);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      clearTimeout(timeoutRef.current);
    };
  }, []);

  const write = useCallback(async (text, id, intent) => {
    // An old reference used after unmount must not claim the global order.
    if (!mounted.current) return false;
    const action = ++latestAction;
    const current = ++latestCopy;
    const beganAtStart = began.current;
    const isCurrent = () => mounted.current && current === latestCopy;
    // The fallback also needs this to be the newest explicit action and its
    // intent, if any, not cancelled while the browser was deciding.
    const mayFallback = () => isCurrent() && action === latestAction && (!intent || currentIntent.current === intent);
    clearTimeout(timeoutRef.current);
    timeoutRef.current = null;
    setCopied(null);
    try {
      await writeClipboard(text, mayFallback);
    } catch {
      if (mayFallback()) {
        useNotificationStore.getState().error("Couldn’t copy to the clipboard. Select the text and copy it manually.");
      }
      return false;
    }
    if (isCurrent() && beganAtStart === began.current) {
      setCopied(id);
      timeoutRef.current = setTimeout(() => { timeoutRef.current = null; setCopied(null); }, resetDelay);
    }
    return true;
  }, [resetDelay]);

  const copy = useCallback((text, id = "default") => write(text, id), [write]);

  /**
   * Mark the user's intent to copy something that is not known yet. The intent
   * stays current until this instance unmounts, a newer intent or `copy` starts
   * anywhere in the document, or `cancelCopy` is called for the same `scope`.
   * Check `isCurrent()` after every await and drop the answer, error included,
   * when it is false; only then write with the intent's own `copy`, which
   * refuses a stale intent and withholds its late fallback once the intent
   * ends. It never blocks a new click and holds no text. Starting it also clears
 * this instance's shown feedback, and a write of this instance started earlier
 * still resolves `true` but no longer sets feedback.
   * @param {string} [scope] - Identity `cancelCopy` can invalidate, e.g. a key id.
   */
  const beginCopy = useCallback((scope) => {
    if (!mounted.current) return { isCurrent: () => false, copy: async () => false };
    const action = ++latestAction;
    const intent = { scope };
    currentIntent.current = intent;
    began.current++;
    // A new attempt ends the success this instance still shows; nothing to clear otherwise.
    if (timeoutRef.current !== null) {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
      setCopied(null);
    }
    const isCurrent = () => mounted.current && action === latestAction && currentIntent.current === intent;
    return { isCurrent, copy: async (text, id = "default") => (isCurrent() ? write(text, id, intent) : false) };
  }, [write]);

  /** End the newest intent if it belongs to `scope`, e.g. once its key was rotated or revoked. */
  const cancelCopy = useCallback((scope) => {
    if (currentIntent.current?.scope === scope) currentIntent.current = null;
  }, []);

  return { copied, copy, beginCopy, cancelCopy };
}
