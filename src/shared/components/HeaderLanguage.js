"use client";

import { useState } from "react";
import { LOCALE_FLAGS } from "@/shared/constants/locales";
import { useLocalePreference } from "@/shared/hooks/useLocalePreference.js";
import LanguageSwitcher from "./LanguageSwitcher";

export default function HeaderLanguage() {
  const [open, setOpen] = useState(false);
  const [locale] = useLocalePreference();

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex size-dd-control items-center justify-center rounded-dd text-dd-muted outline-none focus-visible:shadow-dd-focus hover:text-dd-text hover:bg-dd-surface-2 transition-colors"
        aria-label="Change language"
        aria-expanded={open}
        title="Language"
        data-i18n-skip="true"
      >
        <span aria-hidden="true" className="text-lg leading-none">{LOCALE_FLAGS[locale] || "🌐"}</span>
      </button>
      <LanguageSwitcher hideTrigger isOpen={open} onClose={() => setOpen(false)} />
    </>
  );
}
