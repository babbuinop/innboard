import type { GmDevicesModule } from '@innboard/contracts';
import { useTranslation } from '@innboard/i18n/react';
import { Button } from '@innboard/ui';

/**
 * The session controls that float at the top right of Session mode (DESIGN_SYSTEM §9.4.1): the table's address, the
 * Curtain, and End session, which closes the table again. Start session lives in the Planning frame (§8.1).
 */
export function SessionControls({
  devices,
  busy,
  onCover,
  onEnd,
  onOpenTv,
}: {
  devices: GmDevicesModule | null;
  busy: boolean;
  onCover(): void;
  onEnd(): void;
  /** Only in the desktop app, which is what can open the window (ADR-033); a browser console shows no button. */
  onOpenTv?: () => void;
}) {
  const { t } = useTranslation('devices');
  return (
    <div
      className="absolute right-4 top-4 z-30 flex items-center gap-2 rounded-xl border border-border bg-card p-1 pl-3 shadow-lg"
      data-testid="session-controls"
    >
      <h1 className="sr-only">{t('session.title')}</h1>
      <span className="size-2 shrink-0 rounded-full bg-success" aria-hidden="true" />
      <p className="text-sm text-foreground-secondary" data-testid="lan-url">
        {t('session.open', { url: devices?.lan[0]?.url ?? '' })}
      </p>
      {onOpenTv && (
        <Button
          size="touch"
          variant="ghost"
          data-testid="open-tv-window"
          data-tour="open-tv-window"
          disabled={busy}
          onClick={onOpenTv}
          title={t('tv.help')}
        >
          {t('tv.open')}
        </Button>
      )}
      <Button
        size="touch"
        variant="ghost"
        data-testid="curtain-button"
        onClick={onCover}
        title={t('curtain.help')}
      >
        {t('curtain.button')}
      </Button>
      <Button
        size="touch"
        variant="outline"
        data-testid="session-end"
        data-tour="session-end"
        disabled={busy}
        onClick={onEnd}
      >
        {busy ? t('session.working') : t('session.end')}
      </Button>
    </div>
  );
}
