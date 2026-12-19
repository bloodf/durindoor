import { DEFAULT_LOCALE, LOCALE_COOKIE, normalizeLocale } from "./config.js";

/** Locale is optional. A blocked cookie jar or damaged value must not stop rendering. */
export function getLocaleFromCookie() {
  try {
    const prefix = `${LOCALE_COOKIE}=`;
    const cookie = globalThis.document?.cookie?.split(";")
      .find((part) => part.trimStart().startsWith(prefix));
    if (!cookie) return DEFAULT_LOCALE;
    const value = decodeURIComponent(cookie.slice(cookie.indexOf("=") + 1)).trim();
    return value.includes("=") ? DEFAULT_LOCALE : normalizeLocale(value);
  } catch {
    return DEFAULT_LOCALE;
  }
}
