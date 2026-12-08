import { useState, type ComponentProps } from 'react';
import { useTranslation } from '@innboard/i18n/react';
import { Button } from '@innboard/ui';

export interface ConfirmButtonProps {
  label: string;
  /** What is asked once the button is pressed. Nothing happens until it is answered. */
  question: string;
  onConfirm(): void;
  disabled?: boolean;
  variant?: ComponentProps<typeof Button>['variant'];
}

/**
 * A button for something that cannot be undone: pressing it asks, in words, and only the answer does it.
 * No dialog, so it works the same with a finger, a mouse and a screen reader.
 */
export function ConfirmButton({
  label,
  question,
  onConfirm,
  disabled,
  variant = 'outline',
}: ConfirmButtonProps) {
  const { t } = useTranslation('maps');
  const [asking, setAsking] = useState(false);

  if (!asking) {
    return (
      <Button size="touch" variant={variant} disabled={disabled} onClick={() => setAsking(true)}>
        {label}
      </Button>
    );
  }
  return (
    <div role="group" aria-label={question} className="flex flex-wrap items-center gap-2">
      <span className="text-sm">{question}</span>
      <Button
        size="touch"
        variant="destructive"
        disabled={disabled}
        onClick={() => {
          setAsking(false);
          onConfirm();
        }}
      >
        {t('confirm.yes')}
      </Button>
      <Button size="touch" variant="outline" onClick={() => setAsking(false)}>
        {t('confirm.no')}
      </Button>
    </div>
  );
}
