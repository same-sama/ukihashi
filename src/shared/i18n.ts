export type LanguagePreference = 'system' | 'zh-CN' | 'en-US' | 'ja-JP';
export type ResolvedLocale = 'zh-CN' | 'en-US' | 'ja-JP';

export interface TrilingualMessage {
  'zh-CN': string;
  'en-US': string;
  'ja-JP': string;
}

export type MessageCatalog = Record<string, TrilingualMessage>;

export type MessageParams = Record<string, string | number | null | undefined>;

export const SUPPORTED_LOCALES: readonly ResolvedLocale[] = ['zh-CN', 'en-US', 'ja-JP'] as const;

export const LANGUAGE_AUTONYMS: Record<ResolvedLocale, string> = {
  'zh-CN': '简体中文',
  'en-US': 'English',
  'ja-JP': '日本語',
};

export function isLanguagePreference(value: unknown): value is LanguagePreference {
  return value === 'system' || value === 'zh-CN' || value === 'en-US' || value === 'ja-JP';
}

export function normalizeLanguagePreference(value: unknown): LanguagePreference {
  return isLanguagePreference(value) ? value : 'system';
}

export function resolveLocale(
  preference: LanguagePreference | string | null | undefined,
  systemLocale?: string | null
): ResolvedLocale {
  if (preference === 'zh-CN' || preference === 'en-US' || preference === 'ja-JP') {
    return preference;
  }
  const raw = (systemLocale ?? '').trim().toLowerCase().replace(/_/g, '-');
  if (raw.startsWith('zh')) return 'zh-CN';
  if (raw.startsWith('ja')) return 'ja-JP';
  if (raw.startsWith('en')) return 'en-US';
  return 'en-US';
}

export function formatMessage(template: string, params?: MessageParams): string {
  if (!params) return template;
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, key: string) => {
    if (!Object.prototype.hasOwnProperty.call(params, key)) return match;
    const val = params[key];
    return val === null || val === undefined ? '' : String(val);
  });
}

export function defineMessages<T extends MessageCatalog>(catalog: T): T {
  return catalog;
}

export function translateFrom<T extends MessageCatalog>(
  catalog: T,
  locale: ResolvedLocale,
  key: keyof T,
  params?: MessageParams
): string {
  const entry = catalog[key];
  const template = entry?.[locale] ?? entry?.['zh-CN'] ?? String(key);
  return formatMessage(template, params);
}
