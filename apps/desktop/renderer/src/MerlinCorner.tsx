import { useState } from 'react';
import type { Api } from '@innboard/client';
import { DEFAULT_LOCALE, isSupportedLocale } from '@innboard/domain';
import { useTranslation } from '@innboard/i18n/react';
import {
  Button,
  cn,
  MerlinHat,
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverTitle,
  PopoverTrigger,
} from '@innboard/ui';

/**
 * Merlin's hat in the console's bottom-right corner (E20-US06, DESIGN_SYSTEM §6.2), and the card it opens: his line
 * about answering questions from the next release, and **Replay the tour**, which for now makes the next numbered
 * demo copy, opens it and starts the tour on it.
 */
export function MerlinCorner({
  api,
  act,
  replayDisabled,
  away = false,
  onReplay,
}: {
  api: Api;
  act(action: () => Promise<unknown>): Promise<void>;
  /** Whether Replay must wait: the console is busy, or a session holds the open campaign. */
  replayDisabled: boolean;
  /** While the tour runs its own hat is out, so the corner one is hidden (it keeps its place, the tour's last anchor). */
  away?: boolean;
  /** Called once Replay has made and opened the fresh copy: the tour starts there. */
  onReplay?(): void;
}) {
  const { t, i18n } = useTranslation('common');
  const [open, setOpen] = useState(false);
  // TryDemo's rule: a console over the LAN is refused the demo, so it has no Replay. Asked when the card first
  // opens, so a LAN console does not log a refusal on every page.
  const [canDemo, setCanDemo] = useState<boolean | null>(null);
  const toggle = (next: boolean) => {
    setOpen(next);
    if (next && canDemo === null)
      api.demoTried().then(
        () => setCanDemo(true),
        () => setCanDemo(false),
      );
  };

  return (
    <Popover open={open} onOpenChange={toggle}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          className={cn('fixed bottom-2 right-2 z-10 size-14 p-1', away && 'invisible')}
          data-testid="merlin-hat"
          data-tour="merlin-hat"
          aria-label={t('merlin.name')}
        >
          <MerlinHat size={44} />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        closeLabel={t('merlin.close')}
        className="bottom-20 right-4"
        data-testid="merlin-card"
      >
        <PopoverTitle>{t('merlin.name')}</PopoverTitle>
        <PopoverDescription>{t('merlin.teaser')}</PopoverDescription>
        {canDemo && (
          <Button
            size="touch"
            className="self-start"
            data-testid="merlin-replay"
            disabled={replayDisabled}
            onClick={() => {
              setOpen(false);
              void act(async () => {
                await api.tryDemo(
                  isSupportedLocale(i18n.language) ? i18n.language : DEFAULT_LOCALE,
                );
                onReplay?.();
              });
            }}
          >
            {t('merlin.replay')}
          </Button>
        )}
      </PopoverContent>
    </Popover>
  );
}
