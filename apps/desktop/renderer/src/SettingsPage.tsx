import { useState, type ReactNode } from 'react';
import type { Api } from '@innboard/client';
import { SUPPORTED_LOCALES, type SupportedLocale } from '@innboard/domain';
import { useTranslation } from '@innboard/i18n/react';
import { Button, setTheme, storedTheme, THEMES, type ThemeChoice } from '@innboard/ui';
import { storeLocale } from './locale.js';
import { TryDemo } from './TryDemo.js';
import { UpdateSetting } from './Updates.js';
import type { StatusState } from './useBackendStatus.js';

function StatusCard({ label, id, children }: { label: string; id: string; children: ReactNode }) {
  return (
    <div className="rounded-lg border border-border bg-card p-4 shadow-sm">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-xl font-semibold" data-testid={id}>
        {children}
      </p>
    </div>
  );
}

/** Settings: the console's language and theme, how the application is doing, and its name. */
export function SettingsPage({
  result,
  mode,
  api,
  busy,
  act,
}: {
  api: Api;
  busy: boolean;
  act(action: () => Promise<unknown>): Promise<void>;
  result: StatusState;
  /** `null` while neither the snapshot nor the backend has said. */
  mode: 'PLANNING' | 'SESSION' | null;
}) {
  const { t, i18n } = useTranslation('common');
  const ready = result.state === 'ready' ? result.status : null;

  const [theme, setChosenTheme] = useState(storedTheme);
  const chooseTheme = (choice: ThemeChoice) => {
    setTheme(choice);
    setChosenTheme(choice);
  };

  const choose = (locale: SupportedLocale) => {
    storeLocale(locale);
    void i18n.changeLanguage(locale);
  };

  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-8 p-8">
      <h1 className="text-3xl font-semibold">{t('nav.settings')}</h1>
      <div className="flex flex-col gap-2">
        <p className="text-sm text-foreground-secondary">{t('language.label')}</p>
        <div className="flex flex-wrap gap-2" role="group" aria-label={t('language.label')}>
          {SUPPORTED_LOCALES.map((locale) => (
            <Button
              key={locale}
              size="touch"
              variant={i18n.language === locale ? 'secondary' : 'outline'}
              aria-pressed={i18n.language === locale}
              onClick={() => choose(locale)}
            >
              {t(`language.${locale}`)}
            </Button>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <p className="text-sm text-foreground-secondary">{t('theme.label')}</p>
        <div className="flex flex-wrap gap-2" role="group" aria-label={t('theme.label')}>
          {THEMES.map((choice) => (
            <Button
              key={choice}
              size="touch"
              variant={theme === choice ? 'secondary' : 'outline'}
              aria-pressed={theme === choice}
              data-testid={`theme-${choice}`}
              onClick={() => chooseTheme(choice)}
            >
              {t(`theme.${choice}`)}
            </Button>
          ))}
        </div>
      </div>

      <UpdateSetting />

      <TryDemo
        api={api}
        act={act}
        disabled={busy || mode === 'SESSION'}
        when="tried"
        variant="outline"
        reason={mode === 'SESSION' ? t('campaigns:header.locked') : undefined}
      />

      <section
        aria-live="polite"
        data-testid="status"
        data-state={result.state}
        className="grid gap-4 sm:grid-cols-3"
      >
        <StatusCard label={t('status.backend')} id="backend-status">
          {ready
            ? t('status.running')
            : result.state === 'error'
              ? t('status.unavailable')
              : t('status.checking')}
        </StatusCard>
        <StatusCard label={t('status.database')} id="database-status">
          {ready
            ? ready.health.database === 'CONNECTED'
              ? t('status.connected')
              : t('status.unavailable')
            : t('status.checking')}
        </StatusCard>
        <StatusCard label={t('status.mode')} id="mode-status">
          {mode === null
            ? t('status.checking')
            : mode === 'SESSION'
              ? t('status.session')
              : t('status.planning')}
        </StatusCard>
      </section>

      <div>
        <p className="font-semibold">{t('app.name')}</p>
        <p className="text-sm text-foreground-secondary">{t('app.tagline')}</p>
      </div>
    </main>
  );
}
