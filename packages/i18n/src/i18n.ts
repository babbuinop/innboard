import i18next, { type i18n, type TFunction } from 'i18next';
import {
  DEFAULT_LOCALE,
  isSupportedLocale,
  type ErrorDetail,
  type SupportedLocale,
} from '@innboard/domain';
import { NAMESPACES, resources } from './resources.js';

/** Creates an isolated i18next instance, so the desktop app and each browser view keep their own locale. */
export function createI18n(locale: SupportedLocale): i18n {
  const instance = i18next.createInstance();
  void instance.init({
    lng: locale,
    fallbackLng: DEFAULT_LOCALE,
    supportedLngs: ['en', 'it'],
    ns: [...NAMESPACES],
    defaultNS: 'common',
    resources,
    initAsync: false,
    interpolation: { escapeValue: false },
  });
  return instance;
}

/** `it-IT` and `it_IT` become `it`. Anything unsupported becomes `undefined`. */
export function normalizeLocale(value: string | null | undefined): SupportedLocale | undefined {
  if (!value) return undefined;
  const base = value.toLowerCase().split(/[-_]/)[0];
  return isSupportedLocale(base) ? base : undefined;
}

export interface LocaleSources {
  /** A language the user chose and the device stored. */
  stored?: string | null;
  /** The browser or operating system language. */
  system?: string | null;
  /** The campaign's language. Not used by pages shown before a device is assigned. */
  campaign?: string | null;
}

/** Locale selection order from LOCALIZATION §5.2: stored, system, campaign, then English. */
export function resolveLocale(sources: LocaleSources): SupportedLocale {
  return (
    normalizeLocale(sources.stored) ??
    normalizeLocale(sources.system) ??
    normalizeLocale(sources.campaign) ??
    DEFAULT_LOCALE
  );
}

const MISSING = '\u0000';
const MEGABYTE = 1024 * 1024;

/** Parameters as the server counts them, plus the same quantities in the units a person reads. */
function readable(params: Record<string, string | number> = {}): Record<string, string | number> {
  const { maxBytes } = params;
  return typeof maxBytes === 'number'
    ? { ...params, maxMegabytes: Math.round(maxBytes / MEGABYTE) }
    : params;
}

/**
 * The translated message for a stable error code, with the structured details of its fields. When the
 * server also says *why* (a detail with no field, such as `IS_ACTIVE`), that specific reason is the message;
 * a detail the catalog does not know (a routing hint such as `join`) is ignored.
 */
export function translateError(
  t: TFunction,
  code: string,
  details: readonly ErrorDetail[] = [],
): { message: string; fields: Record<string, string> } {
  let message = t(`errors:code.${code}`, { defaultValue: t('errors:code.INTERNAL_ERROR') });
  const fields: Record<string, string> = {};
  for (const detail of details) {
    const params = readable(detail.params);
    if (detail.field) {
      fields[detail.field] = t(`errors:validation.${detail.code}`, params);
      continue;
    }
    const reason = t(`errors:detail.${detail.code}`, { ...params, defaultValue: MISSING });
    if (reason !== MISSING) message = reason;
  }
  return { message, fields };
}

export function formatDate(locale: SupportedLocale, iso: string): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(iso));
}

export function formatDateTime(locale: SupportedLocale, iso: string): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(iso),
  );
}

/** A file size in megabytes, or kilobytes under one. */
export function formatBytes(locale: SupportedLocale, bytes: number): string {
  const [unit, size] =
    bytes < MEGABYTE ? (['kilobyte', 1024] as const) : (['megabyte', MEGABYTE] as const);
  return new Intl.NumberFormat(locale, { style: 'unit', unit, maximumFractionDigits: 1 }).format(
    bytes / size,
  );
}

export function formatNumber(locale: SupportedLocale, value: number): string {
  return new Intl.NumberFormat(locale).format(value);
}
