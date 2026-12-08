import { resolveLocale } from '@innboard/i18n';
import type { SupportedLocale } from '@innboard/domain';

const KEY = 'innboard.desktop.locale';

function read(): string | null {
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

/** The desktop language is the user's stored choice, then the operating system's (LOCALIZATION §5.2). */
export function initialLocale(): SupportedLocale {
  return resolveLocale({ stored: read(), system: navigator.language });
}
