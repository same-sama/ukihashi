import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  normalizeLanguagePreference,
  resolveLocale,
  translateFrom,
  type LanguagePreference,
  type MessageCatalog,
  type MessageParams,
  type ResolvedLocale,
  type TrilingualMessage,
} from '../../shared/i18n';

export const LANGUAGE_STORAGE_KEY = 'ukihashi:language';

export type LocaleCatalogPack = Record<string, Record<string, string>>;
export type LocaleLoader = () => Promise<LocaleCatalogPack | { default: LocaleCatalogPack }>;

const localeLoaders = new Map<ResolvedLocale, LocaleLoader>();
const loadedLocalePacks = new Map<ResolvedLocale, LocaleCatalogPack>();
const pendingLocaleLoads = new Map<ResolvedLocale, Promise<void>>();
const lazyCatalogRegistry = new Map<string, MessageCatalog>();
const localeLoadedListeners = new Set<() => void>();

function hydrateCatalogForLocale(
  catalog: MessageCatalog,
  locale: ResolvedLocale,
  entries: Record<string, string> | undefined
): void {
  if (!entries) return;
  for (const [key, text] of Object.entries(entries)) {
    const existing = catalog[key];
    if (existing) {
      existing[locale] = text;
    } else {
      catalog[key] = { [locale]: text } as unknown as TrilingualMessage;
    }
  }
}

export function createLazyCatalog<T extends MessageCatalog = MessageCatalog>(namespace: string): T {
  let catalog = lazyCatalogRegistry.get(namespace);
  if (!catalog) {
    catalog = {};
    lazyCatalogRegistry.set(namespace, catalog);
  }
  for (const [locale, pack] of loadedLocalePacks.entries()) {
    hydrateCatalogForLocale(catalog, locale, pack[namespace]);
  }
  return catalog as T;
}

export function registerLocaleLoaders(
  loaders: Partial<Record<ResolvedLocale, LocaleLoader>>
): void {
  for (const [locale, loader] of Object.entries(loaders) as Array<
    [ResolvedLocale, LocaleLoader | undefined]
  >) {
    if (loader) {
      localeLoaders.set(locale, loader);
    }
  }
}

export function isLocaleLoaded(locale: ResolvedLocale): boolean {
  if (!localeLoaders.has(locale)) return true;
  return loadedLocalePacks.has(locale);
}

export async function ensureLocaleLoaded(locale: ResolvedLocale): Promise<void> {
  if (isLocaleLoaded(locale)) return;
  const inflight = pendingLocaleLoads.get(locale);
  if (inflight) return inflight;

  const loader = localeLoaders.get(locale);
  if (!loader) return;

  const task = loader()
    .then((mod) => {
      const pack =
        mod && typeof mod === 'object' && 'default' in mod && mod.default
          ? (mod.default as LocaleCatalogPack)
          : (mod as LocaleCatalogPack);
      loadedLocalePacks.set(locale, pack);
      for (const [ns, catalog] of lazyCatalogRegistry.entries()) {
        hydrateCatalogForLocale(catalog, locale, pack[ns]);
      }
      for (const listener of localeLoadedListeners) {
        listener();
      }
    })
    .finally(() => {
      pendingLocaleLoads.delete(locale);
    });

  pendingLocaleLoads.set(locale, task);
  return task;
}

export function resetLocaleLoadersForTesting(): void {
  localeLoaders.clear();
  loadedLocalePacks.clear();
  pendingLocaleLoads.clear();
  lazyCatalogRegistry.clear();
}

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
  const [localeRevision, setLocaleRevision] = useState(0);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onLanguageChange = () => setSystemLocale(detectBrowserLocale());
    window.addEventListener('languagechange', onLanguageChange);
    return () => window.removeEventListener('languagechange', onLanguageChange);
  }, []);

  const targetLocale = useMemo(
    () => resolveLocale(preference, systemLocale),
    [preference, systemLocale]
  );

  // Retain the last loaded locale while an on-demand locale chunk loads (~1-2ms) so
  // switching languages never flashes raw message keys.
  const [committedLocale, setCommittedLocale] = useState<ResolvedLocale>(() => targetLocale);
  const locale = isLocaleLoaded(targetLocale) ? targetLocale : committedLocale;

  useEffect(() => {
    if (isLocaleLoaded(targetLocale)) {
      if (committedLocale !== targetLocale) {
        setCommittedLocale(targetLocale);
      }
      return;
    }
    let cancelled = false;
    void ensureLocaleLoaded(targetLocale).then(() => {
      if (cancelled) return;
      setCommittedLocale(targetLocale);
      setLocaleRevision((v) => v + 1);
    });
    return () => {
      cancelled = true;
    };
  }, [targetLocale, committedLocale]);

  useEffect(() => {
    const onLoaded = () => setLocaleRevision((v) => v + 1);
    localeLoadedListeners.add(onLoaded);
    return () => {
      localeLoadedListeners.delete(onLoaded);
    };
  }, []);

  // Sync module-level locale immediately during render so pure helpers pick it up on the same tick.
  activeRendererLocale = locale;

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = locale;
      document.title = locale === 'en-US' ? 'Ukihashi' : 'Ukihashi · 浮橋';
    }
  }, [locale]);

  const setPreference = useCallback(
    (next: LanguagePreference) => {
      const normalized = normalizeLanguagePreference(next);
      const nextLocale = resolveLocale(normalized, systemLocale);
      if (!isLocaleLoaded(nextLocale)) {
        void ensureLocaleLoaded(nextLocale);
      }
      setPreferenceState(normalized);
      if (typeof window !== 'undefined') {
        try {
          window.localStorage.setItem(LANGUAGE_STORAGE_KEY, normalized);
        } catch {
          // Ignore storage quota/privacy errors
        }
      }
    },
    [systemLocale]
  );

  const t = useCallback(
    <T extends MessageCatalog>(catalog: T, key: keyof T, params?: MessageParams) => {
      void localeRevision;
      return translateFrom(catalog, locale, key, params);
    },
    [locale, localeRevision]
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
    (key: keyof T, params?: MessageParams) => ctx.t(catalog, key, params),
    [catalog, ctx.t]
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
