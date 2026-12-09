import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  normalizeLanguagePreference,
  resolveLocale,
  translateFrom,
  type LanguagePreference,
  type MessageCatalog,
  type MessageParams,
  type ResolvedLocale,
} from '../../shared/i18n';

export const LANGUAGE_STORAGE_KEY = 'ukihashi:language';

export function detectBrowserLocale(): string {
  if (typeof navigator === 'undefined') return 'zh-CN';
  return navigator.languages?.[0] || navigator.language || 'zh-CN';
}

function readStoredLanguagePreference(): LanguagePreference {
  if (typeof window === 'undefined') return 'system';
  try {
    return normalizeLanguagePreference(window.localStorage.getItem(LANGUAGE_STORAGE_KEY));
  } catch {
    return 'system';
  }
}

let activeRendererLocale: ResolvedLocale = resolveLocale(
  readStoredLanguagePreference(),
  detectBrowserLocale()
);

export function getRendererLocale(): ResolvedLocale {
  return activeRendererLocale;
}

export function setRendererLocale(locale: ResolvedLocale): void {
  activeRendererLocale = locale;
}

export function tStatic<T extends MessageCatalog>(
  catalog: T,
  key: keyof T,
  params?: MessageParams,
  locale?: ResolvedLocale
): string {
  return translateFrom(catalog, locale ?? activeRendererLocale, key, params);
}

export interface I18nContextValue {
  preference: LanguagePreference;
  locale: ResolvedLocale;
  systemLocale: string;
  setPreference: (next: LanguagePreference) => void;
  t: <T extends MessageCatalog>(catalog: T, key: keyof T, params?: MessageParams) => string;
  formatTime: (value: string | number | Date, options?: Intl.DateTimeFormatOptions) => string;
  formatDate: (value: string | number | Date, options?: Intl.DateTimeFormatOptions) => string;
  formatDateTime: (value: string | number | Date, options?: Intl.DateTimeFormatOptions) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export const I18nProvider: React.FC<{
  initialPreference?: LanguagePreference;
  children: React.ReactNode;
}> = ({ initialPreference, children }) => {
  const [preference, setPreferenceState] = useState<LanguagePreference>(() =>
    initialPreference ? normalizeLanguagePreference(initialPreference) : readStoredLanguagePreference()
  );
  const [systemLocale, setSystemLocale] = useState<string>(() => detectBrowserLocale());

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onLanguageChange = () => setSystemLocale(detectBrowserLocale());
    window.addEventListener('languagechange', onLanguageChange);
    return () => window.removeEventListener('languagechange', onLanguageChange);
  }, []);

  const locale = useMemo(
    () => resolveLocale(preference, systemLocale),
    [preference, systemLocale]
  );

  // Sync module-level locale immediately during render so pure helpers pick it up on the same tick.
  activeRendererLocale = locale;

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = locale;
      document.title = locale === 'en-US' ? 'Ukihashi' : 'Ukihashi · 浮橋';
    }
  }, [locale]);

  const setPreference = useCallback((next: LanguagePreference) => {
    const normalized = normalizeLanguagePreference(next);
    setPreferenceState(normalized);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(LANGUAGE_STORAGE_KEY, normalized);
      } catch {
        // Ignore storage quota/privacy errors
      }
    }
  }, []);

  const t = useCallback(
    <T extends MessageCatalog>(catalog: T, key: keyof T, params?: MessageParams) =>
      translateFrom(catalog, locale, key, params),
    [locale]
  );

  const formatTime = useCallback(
    (value: string | number | Date, options?: Intl.DateTimeFormatOptions) =>
      new Date(value).toLocaleTimeString(locale, options),
    [locale]
  );

  const formatDate = useCallback(
    (value: string | number | Date, options?: Intl.DateTimeFormatOptions) =>
      new Date(value).toLocaleDateString(locale, options),
    [locale]
  );

  const formatDateTime = useCallback(
    (value: string | number | Date, options?: Intl.DateTimeFormatOptions) =>
      new Date(value).toLocaleString(locale, options),
    [locale]
  );

  const value = useMemo<I18nContextValue>(
    () => ({
      preference,
      locale,
      systemLocale,
      setPreference,
      t,
      formatTime,
      formatDate,
      formatDateTime,
    }),
    [preference, locale, systemLocale, setPreference, t, formatTime, formatDate, formatDateTime]
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
};

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (ctx) return ctx;
  const fallbackLocale = activeRendererLocale;
  return {
    preference: 'system',
    locale: fallbackLocale,
    systemLocale: detectBrowserLocale(),
    setPreference: () => undefined,
    t: (catalog, key, params) => translateFrom(catalog, fallbackLocale, key, params),
    formatTime: (value, options) => new Date(value).toLocaleTimeString(fallbackLocale, options),
    formatDate: (value, options) => new Date(value).toLocaleDateString(fallbackLocale, options),
    formatDateTime: (value, options) => new Date(value).toLocaleString(fallbackLocale, options),
  };
}

export function useT<T extends MessageCatalog>(catalog: T) {
  const ctx = useI18n();
  const t = useCallback(
    (key: keyof T, params?: MessageParams) => translateFrom(catalog, ctx.locale, key, params),
    [catalog, ctx.locale]
  );
  return {
    t,
    locale: ctx.locale,
    preference: ctx.preference,
    systemLocale: ctx.systemLocale,
    setPreference: ctx.setPreference,
    formatTime: ctx.formatTime,
    formatDate: ctx.formatDate,
    formatDateTime: ctx.formatDateTime,
  };
}

export {
  LANGUAGE_AUTONYMS,
  SUPPORTED_LOCALES,
  defineMessages,
  formatMessage,
  resolveLocale,
  translateFrom,
  type LanguagePreference,
  type MessageCatalog,
  type MessageParams,
  type ResolvedLocale,
  type TrilingualMessage,
} from '../../shared/i18n';
