import type { PhoneHandout } from '@innboard/contracts';
import { useTranslation } from '@innboard/i18n/react';
import { Badge } from '@innboard/ui';
import { CharacterInitial } from './CharacterInitial.js';

export interface PhoneCharacterTabProps {
  name: string;
  /** The portrait's address, or `null`/absent for the initial. */
  portrait?: string | null;
  handouts: readonly PhoneHandout[];
  unread: ReadonlySet<string>;
  onRead(id: string): void;
}

/** The character and its handouts, as tiles in two columns: a picture shows itself, a document its heading. */
export function PhoneCharacterTab({
  name,
  portrait,
  handouts,
  unread,
  onRead,
}: PhoneCharacterTabProps) {
  const { t } = useTranslation('table');
  return (
    <div className="flex flex-col gap-4 p-4">
      <div className="flex items-center gap-4">
        <span data-testid="character-frame" className="flex">
          <CharacterInitial
            name={name}
            portrait={portrait}
            className="h-32 w-24 rounded-lg text-4xl"
          />
        </span>
        <h1 className="min-w-0 break-words text-2xl font-semibold">{name}</h1>
      </div>
      <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
        {t('handouts.title')}
      </h2>
      {handouts.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border p-4 text-center text-muted-foreground">
          {t('handouts.none')}
        </p>
      ) : (
        <ul className="grid grid-cols-2 gap-3">
          {handouts.map((handout) => {
            const isNew = unread.has(handout.id);
            return (
              <li key={handout.id} className="flex">
                <button
                  type="button"
                  data-testid="handout-tile"
                  aria-label={t(isNew ? 'handouts.readNew' : 'handouts.read', {
                    title: handout.title,
                  })}
                  className="relative flex aspect-3/4 w-full min-w-0 flex-col overflow-hidden rounded-lg border border-border bg-card text-left active:bg-secondary"
                  onClick={() => onRead(handout.id)}
                >
                  <span className="flex min-h-0 w-full flex-1 items-center justify-center overflow-hidden bg-secondary">
                    {handout.contentType === 'IMAGE' ? (
                      <img src={handout.image.url} alt="" className="size-full object-cover" />
                    ) : (
                      <span className="line-clamp-4 w-full break-words p-3 text-base font-semibold">
                        {handout.document.heading}
                      </span>
                    )}
                  </span>
                  <span className="line-clamp-2 shrink-0 break-words p-2 text-sm font-medium">
                    {handout.title}
                  </span>
                  {isNew && (
                    <Badge data-testid="handout-new" className="absolute right-2 top-2">
                      {t('handouts.new')}
                    </Badge>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
