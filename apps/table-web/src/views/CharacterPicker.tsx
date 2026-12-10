import type { PickerCharactersModule } from '@innboard/contracts';
import { useTranslation } from '@innboard/i18n/react';
import { Button, cn } from '@innboard/ui';
import { CharacterInitial } from './CharacterInitial.js';

export interface CharacterPickerProps {
  characters: PickerCharactersModule['characters'];
  onChoose(characterId: string): void;
  /** The last attempt was refused (taken a moment ago, or the connection dropped). */
  failed?: boolean;
  /** An attempt is in flight: the buttons wait instead of sending twice. */
  busy?: boolean;
}

/**
 * A phone's first screen after it joined: who are you playing? A character that another phone holds is shown
 * as taken and cannot be chosen; the page never learns which phone holds it (ADR-026).
 */
export function CharacterPicker({ characters, onChoose, failed, busy }: CharacterPickerProps) {
  const { t } = useTranslation('table');
  return (
    <main
      data-testid="character-picker"
      className="mx-auto flex min-h-dvh w-full max-w-md flex-col gap-4 p-6"
    >
      <h1 className="text-3xl font-semibold">{t('character.pick.title')}</h1>
      <p className="text-foreground-secondary">{t('character.pick.hint')}</p>
      {failed && (
        <p role="alert" className="text-destructive">
          {t('character.pick.failed')}
        </p>
      )}
      <ul className="flex flex-col gap-3">
        {characters.map((character) => (
          <li key={character.id}>
            <Button
              size="touch"
              // Paper plates with a brass edge: a brass fill is for the one action that matters, not for every name.
              variant={character.taken ? 'secondary' : 'outline'}
              className={cn('w-full justify-between', !character.taken && 'border-input bg-card')}
              disabled={character.taken || busy}
              onClick={() => onChoose(character.id)}
            >
              <span className="flex min-w-0 items-center gap-3">
                <CharacterInitial
                  name={character.name}
                  portrait={character.portrait}
                  className="size-10 rounded-full text-lg"
                />
                <span className="min-w-0 truncate">
                  {t('character.pick.choose', { name: character.name })}
                </span>
              </span>
              {character.taken && (
                <span className="text-sm text-foreground-secondary">
                  {t('character.pick.taken')}
                </span>
              )}
            </Button>
          </li>
        ))}
      </ul>
    </main>
  );
}
