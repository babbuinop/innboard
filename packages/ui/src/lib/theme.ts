/**
 * A device's theme (DESIGN_SYSTEM §3.3): the system's, or one picked on the console, the tablet or the phone, kept on that device only.
 * Dark is the tokens' default; light is `data-theme="light"` on the root.
 */
export const THEMES = ['system', 'dark', 'light'] as const;
export type ThemeChoice = (typeof THEMES)[number];

const KEY = 'innboard.theme';
const LIGHT = '(prefers-color-scheme: light)';

let stopFollowing: (() => void) | null = null;

export function storedTheme(): ThemeChoice {
  try {
    const value = window.localStorage.getItem(KEY);
    return THEMES.find((theme) => theme === value) ?? 'system';
  } catch {
    return 'system';
  }
}

function show(light: boolean): void {
  if (light) document.documentElement.dataset.theme = 'light';
  else delete document.documentElement.dataset.theme;
}

/** Shows `choice` now and, for "system", whenever the system changes; also remembers it. */
export function setTheme(choice: ThemeChoice, remember = true): void {
  if (remember) {
    try {
      window.localStorage.setItem(KEY, choice);
    } catch {
      /* The choice just will not persist. */
    }
  }
  stopFollowing?.();
  stopFollowing = null;
  if (choice !== 'system') return show(choice === 'light');

  const query = window.matchMedia(LIGHT);
  const follow = (event: { matches: boolean }) => show(event.matches);
  show(query.matches);
  query.addEventListener('change', follow);
  stopFollowing = () => query.removeEventListener('change', follow);
}
