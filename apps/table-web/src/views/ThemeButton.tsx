import { useState } from 'react';
import { useTranslation } from '@innboard/i18n/react';
import { Button, setTheme, storedTheme, type ThemeChoice } from '@innboard/ui';
import { Moon, Sun, SunMoon } from 'lucide-react';

const ICONS = { system: SunMoon, dark: Moon, light: Sun } as const;
const NEXT: Record<ThemeChoice, ThemeChoice> = { system: 'dark', dark: 'light', light: 'system' };

/**
 * A table device's theme (DESIGN_SYSTEM §3.3): each step goes to the next of "like the system", dark and light, kept
 * on this device like the console's setting. The label and icon show that choice, "like the system" included.
 */
export function useThemeStep() {
  const { t } = useTranslation('common');
  const [theme, setChoice] = useState(storedTheme);
  const next = () => {
    const choice = NEXT[theme];
    setTheme(choice);
    setChoice(choice);
  };
  return { Icon: ICONS[theme], label: t('theme.current', { choice: t(`theme.${theme}`) }), next };
}

/** The tablet's theme button, beside Whole map (§9.8.1). */
export function ThemeButton() {
  const { Icon, label, next } = useThemeStep();
  return (
    <Button
      size="touch"
      variant="secondary"
      data-testid="theme-button"
      aria-label={label}
      className="size-14 shadow-lg"
      onClick={next}
    >
      <Icon aria-hidden className="size-6" />
    </Button>
  );
}
