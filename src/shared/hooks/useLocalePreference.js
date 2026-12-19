"use client";

import { useEffect, useState } from "react";
import { DEFAULT_LOCALE } from "@/i18n/config";
import { getLocaleFromCookie } from "@/i18n/localePreference.js";
import { getCurrentLocale, onLocaleChange } from "@/i18n/runtime";
import { useHydrated } from "./useHydrated.js";

/** Keep the header, settings and dialog in sync after a successful translation reload. */
export function useLocalePreference() {
  const hydrated = useHydrated();
  const [locale, setLocale] = useState(getLocaleFromCookie);
  useEffect(() => onLocaleChange(() => setLocale(getCurrentLocale())), []);
  return [hydrated ? locale : DEFAULT_LOCALE, setLocale];
}
