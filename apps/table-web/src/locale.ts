import { resolveLocale } from '@innboard/i18n';
import type { SupportedLocale } from '@innboard/domain';

const KEY = 'innboard.table.locale';

/** localStorage can throw (private windows, blocked storage), so every access is guarded. */
export function readStoredLocale(): string | null {
  try {
    return window.localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function storeLocale(locale: SupportedLocale): void {
  try {
    window.localStorage.setItem(KEY, locale);
  } catch {
    /* The choice just will not persist. */
  }
}

/**
 * A device nobody has set up yet has no campaign language, so the order is the stored choice, then
 * the browser language, then English (LOCALIZATION §5.2).
 */
export function initialLocale(): SupportedLocale {
  return resolveLocale({ stored: readStoredLocale(), system: navigator.language });
}
