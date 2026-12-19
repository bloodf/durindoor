"use client";

import { useRef, useState } from "react";
import { LOCALES, LOCALE_NAMES } from "@/i18n/config";
import { reloadTranslations } from "@/i18n/runtime";
import { LOCALE_FLAGS } from "@/shared/constants/locales";
import { useLocalePreference } from "@/shared/hooks/useLocalePreference.js";
import { prepareDashboardSearch } from "@/shared/utils/dashboardSearch.js";
import { isBoolean } from "../utils/typeChecks.js";
import api from "../utils/api.js";
import Input from "@/shared/ui/components/Input.jsx";
import Modal from "@/shared/ui/components/Modal.jsx";

function LanguageOptions({ locale, isPending, onSelect }) {
  const [query, setQuery] = useState("");
  const [english] = useState(() => Intl.DisplayNames && new Intl.DisplayNames("en", { type: "language" }));
  const matches = prepareDashboardSearch(query);
  const options = LOCALES.filter((id) => matches(LOCALE_NAMES[id], id, english?.of(id)));

  return (
    <>
      <div className="sticky top-0 z-10 bg-dd-surface pb-2">
        <Input type="search" size="sm" icon="search" aria-label="Find a language" placeholder="Find a language"
          value={query} onChange={(event) => setQuery(event.target.value)} disabled={isPending} />
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,11.5rem),1fr))] gap-1" data-i18n-skip="true">
        {options.map((item) => {
          const active = locale === item;
          return (
            <button
              type="button"
              key={item}
              onClick={() => onSelect(item)}
              disabled={isPending}
              aria-pressed={active}
              className={`flex min-h-10 min-w-0 items-center gap-2 rounded-dd px-2 py-1.5 text-start text-[13px] outline-none transition-colors focus-visible:shadow-dd-focus disabled:opacity-60 ${
                active ? "bg-dd-accent-soft font-medium text-dd-accent" : "text-dd-text hover:bg-dd-surface-2"
              }`}
              title={LOCALE_NAMES[item]}
            >
              <span aria-hidden="true" className="text-lg leading-none">{LOCALE_FLAGS[item]}</span>
              <span className="min-w-0 [overflow-wrap:anywhere]" lang={item} dir="auto">{LOCALE_NAMES[item]}</span>
              {active && <span aria-hidden="true" className="material-symbols-outlined ms-auto text-sm">check</span>}
            </button>
          );
        })}
      </div>
      {!options.length && <p role="status" className="py-4 text-center text-sm text-dd-muted">No matching languages</p>}
    </>
  );
}

/**
 * The message a failed locale switch shows.
 *
 * The shared JSON client marks an HTTP refusal with its status; everything
 * else — a transport failure, a translation reload failure — carries its own
 * message and keeps the existing fallback.
 */
function localeErrorMessage(error) {
  if (Number.isFinite(error?.status)) return `Locale request failed: ${error.status}`;
  return error?.message || "Could not switch language";
}

export default function LanguageSwitcher({ className = "", isOpen: controlledOpen, onClose, hideTrigger = false }) {
  const [locale, setLocale] = useLocalePreference();
  const switching = useRef(false);
  const [isPending, setIsPending] = useState(false);
  const [internalOpen, setInternalOpen] = useState(false);
  const [error, setError] = useState(null);

  const isControlled = isBoolean(controlledOpen);
  const isOpen = isControlled ? controlledOpen : internalOpen;
  const setIsOpen = (value, nextLocale = locale) => {
    if (!value) setError(null);
    if (isControlled) {
      if (!value && onClose) onClose(nextLocale);
    } else {
      setInternalOpen(value);
    }
  };

  /**
   * Switch the locale with a status-only POST through the shared JSON client.
   *
   * The HTTP policy is preserved from the raw fetch this replaced. The request
   * keeps the JSON content type and the `{ locale }` body, and the answer is
   * decided by its status alone: `skipSuccessBody` resolves as soon as the
   * response headers arrive and `skipErrorBody` never touches a refusal body,
   * so a response that stalls after its headers cannot hold the switch
   * hostage in either direction.
   *
   * A refusal is surfaced as `Locale request failed: <status>`. The shared
   * client reports a statusText-based message instead, so the status is
   * restored here — the body stays unread. A transport failure or a
   * translation reload failure keeps its own message and the existing log.
   *
   * The order is unchanged: the reload runs first, then the locale state and
   * the close, and the pending flag is cleared either way.
   */
  const handleSetLocale = async (nextLocale) => {
    if (nextLocale === locale || switching.current) return;
    switching.current = true;

    setIsPending(true);
    setError(null);
    try {
      await api.post("/api/locale", { locale: nextLocale }, { skipSuccessBody: true, skipErrorBody: true });

      await reloadTranslations();
      setLocale(nextLocale);
      setIsOpen(false, nextLocale);
    } catch (err) {
      console.error("Failed to set locale:", err);
      setError(localeErrorMessage(err));
    } finally {
      switching.current = false;
      setIsPending(false);
    }
  };

  return (
    <div className={className}>
      {!hideTrigger && (
        <button
          type="button"
          onClick={() => setIsOpen(!isOpen)}
          disabled={isPending}
          className="flex min-h-11 items-center gap-2 rounded-dd px-3 text-dd-muted outline-none transition-colors hover:bg-dd-surface-2 hover:text-dd-text focus-visible:shadow-dd-focus disabled:opacity-50"
          title="Language"
          data-i18n-skip="true"
        >
          <span aria-hidden="true" className="material-symbols-outlined text-[20px]">language</span>
          <span className="text-sm font-medium">{LOCALE_NAMES[locale]}</span>
          {/* Decorative flag: the locale name already labels the trigger button. */}
          <span aria-hidden="true" className="text-lg">{LOCALE_FLAGS[locale]}</span>
        </button>
      )}

      <Modal
        open={isOpen}
        onClose={() => setIsOpen(false)}
        title="Select Language"
        size="lg"
        pending={isPending}
      >
        {error ? (
          <div role="alert" className="mb-3 flex min-h-11 items-center gap-2 rounded-dd border border-dd-danger bg-dd-danger/10 px-3 text-[13px] text-dd-danger">
            <span aria-hidden="true" className="material-symbols-outlined text-[18px]">error</span>
            <span>{error}</span>
          </div>
        ) : null}
        {isOpen && <LanguageOptions locale={locale} isPending={isPending} onSelect={handleSetLocale} />}
      </Modal>
    </div>
  );
}
