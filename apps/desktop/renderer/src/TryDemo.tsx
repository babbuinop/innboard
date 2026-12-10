import { useEffect, useState } from 'react';
import { Sparkles } from 'lucide-react';
import type { Api } from '@innboard/client';
import { DEFAULT_LOCALE, isSupportedLocale } from '@innboard/domain';
import { useTranslation } from '@innboard/i18n/react';
import { Button } from '@innboard/ui';

/**
 * **Try the demo campaign**, in the console's language. It is in the library until the first success and in Settings
 * afterwards: `when` says which of the two this one is.
 */
export function TryDemo({
  api,
  act,
  disabled,
  when,
  variant = 'default',
  reason,
  onMade,
}: {
  api: Api;
  act(action: () => Promise<unknown>): Promise<void>;
  disabled: boolean;
  when: 'untried' | 'tried';
  variant?: 'default' | 'outline';
  /** Why it is disabled, said only where there is a button. */
  reason?: string;
  /** Called once the copy is made and open. */
  onMade?(): void;
}) {
  const { t, i18n } = useTranslation('campaigns');
  const [tried, setTried] = useState<boolean | null>(null);
  // A console over the LAN is refused, and shows no button.
  useEffect(() => void api.demoTried().then(setTried, () => undefined), [api]);

  if (tried !== (when === 'tried')) return null;
  return (
    <div className="flex flex-col gap-1">
      <Button
        size="touch"
        variant={variant}
        className="self-start"
        data-testid="try-demo"
        disabled={disabled}
        onClick={() =>
          void act(async () => {
            await api.tryDemo(isSupportedLocale(i18n.language) ? i18n.language : DEFAULT_LOCALE);
            onMade?.();
          })
        }
      >
        <Sparkles className="size-4" aria-hidden="true" />
        {t('demo.try')}
      </Button>
      {reason && <p className="text-sm text-foreground-secondary">{reason}</p>}
    </div>
  );
}
