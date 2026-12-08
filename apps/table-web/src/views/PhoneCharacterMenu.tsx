import { useState } from 'react';
import { useTranslation } from '@innboard/i18n/react';
import {
  Button,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from '@innboard/ui';
import { Ellipsis } from 'lucide-react';
import { CharacterInitial } from './CharacterInitial.js';

export interface PhoneCharacterMenuProps {
  name: string;
  portrait?: string | null;
  onChangeCharacter(): void;
}

/** A sheet from the bottom of the screen, where the thumb is. */
const BOTTOM =
  'inset-x-0 inset-y-auto bottom-0 h-auto max-h-dvh max-w-none gap-3 rounded-t-lg border-l-0 border-t p-4';

/**
 * Who the phone plays, always on top. Tapping it opens a bottom sheet with "Change character…"; changing is rare
 * and costly at the table, so it always asks first (DESIGN_SYSTEM §9.6.1).
 */
export function PhoneCharacterMenu({ name, portrait, onChangeCharacter }: PhoneCharacterMenuProps) {
  const { t } = useTranslation('table');
  const [step, setStep] = useState<'closed' | 'menu' | 'confirm'>('closed');
  const close = () => setStep('closed');
  return (
    <Sheet open={step !== 'closed'} onOpenChange={(open) => (open ? setStep('menu') : close())}>
      {/* A trigger, so that closing the sheet gives the focus back to the header. */}
      <SheetTrigger asChild>
        <button
          type="button"
          data-testid="phone-header"
          aria-label={t('character.menu', { name })}
          className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-md text-left active:bg-accent"
        >
          <CharacterInitial
            name={name}
            portrait={portrait}
            className="size-10 rounded-full text-lg"
          />
          <span className="min-w-0 flex-1 truncate text-lg font-semibold">{name}</span>
          <Ellipsis aria-hidden="true" className="mx-2 size-5 text-muted-foreground" />
        </button>
      </SheetTrigger>
      {step === 'menu' && (
        <SheetContent
          key="menu"
          closeLabel={null}
          aria-describedby={undefined}
          data-testid="character-menu"
          className={BOTTOM}
        >
          <SheetTitle className="text-sm font-normal text-muted-foreground">
            {t('character.playing', { name })}
          </SheetTitle>
          <Button size="touch" variant="outline" onClick={() => setStep('confirm')}>
            {t('character.changeAsk')}
          </Button>
          <Button size="touch" variant="secondary" onClick={close}>
            {t('character.cancel')}
          </Button>
        </SheetContent>
      )}
      {step === 'confirm' && (
        <SheetContent
          key="confirm"
          closeLabel={null}
          data-testid="character-confirm"
          className={BOTTOM}
        >
          <SheetTitle>{t('character.confirm.title', { name })}</SheetTitle>
          <SheetDescription>{t('character.confirm.body', { name })}</SheetDescription>
          <Button
            size="touch"
            variant="destructive"
            onClick={() => {
              close();
              onChangeCharacter();
            }}
          >
            {t('character.change')}
          </Button>
          <Button size="touch" variant="secondary" onClick={close}>
            {t('character.confirm.keep', { name })}
          </Button>
        </SheetContent>
      )}
    </Sheet>
  );
}
