import { useEffect, useId, useRef } from 'react';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import type { Api } from '@innboard/client';
import type { GmCharacter, GmCharactersModule, GmHandout } from '@innboard/contracts';
import type { HandoutStatus, HandoutTransition } from '@innboard/domain';
import { useTranslation } from '@innboard/i18n/react';
import { Button, Card, HandoutDocument, HandoutPicture } from '@innboard/ui';

export interface HandoutsBoardProps {
  /** `null` until the snapshot brings the library. */
  handouts: GmHandout[] | null;
  characters: GmCharactersModule | null;
  api: Api;
  busy: boolean;
  act(action: () => Promise<unknown>): Promise<void>;
  onOpen(id: string): void;
  /** The card to give the keyboard back to, when the GM returns from it. */
  returnTo: string | null;
  onNew(): void;
  onNewPicture(): void;
}

type Move = 'publish' | 'unpublish' | 'archive' | 'unarchive';

/** The one-tap moves of each column. A move back points left and comes first, as the columns are read. */
const MOVES: Record<HandoutStatus, Move[]> = {
  DRAFT: ['publish'],
  PUBLISHED: ['unpublish', 'archive'],
  ARCHIVED: ['unarchive'],
};
const LEADS_TO: Record<Move, HandoutStatus> = {
  publish: 'PUBLISHED',
  unpublish: 'DRAFT',
  archive: 'ARCHIVED',
  unarchive: 'DRAFT',
};
const BACKWARDS: ReadonlySet<Move> = new Set(['unpublish', 'unarchive']);

/**
 * What a move asks of the server. There is no direct unpublish (ADR-028): the card's **Unpublish** is its two
 * moves in a row, archive then unarchive. If the second is refused, the handout stays archived, off every phone.
 */
const STEPS: Record<Move, HandoutTransition[]> = {
  publish: ['publish'],
  unpublish: ['archive', 'unarchive'],
  archive: ['archive'],
  unarchive: ['unarchive'],
};

/** The way from one status to another by the board's moves, or `null`: an archived handout cannot be published. */
export function stepsTo(from: HandoutStatus, to: HandoutStatus): HandoutTransition[] | null {
  const move = MOVES[from].find((name) => LEADS_TO[name] === to);
  return move ? STEPS[move] : null;
}

type CardProps = Pick<
  HandoutsBoardProps,
  'characters' | 'api' | 'busy' | 'act' | 'onOpen' | 'returnTo'
>;

/** What each move is called, on the board and on an opened handout. */
export function useMoveLabels(): Record<Move, string> {
  const { t } = useTranslation('handouts');
  return {
    publish: t('actions.publish'),
    unpublish: t('actions.unpublish'),
    archive: t('actions.archive'),
    unarchive: t('actions.unarchive'),
  };
}

/** The handout itself, cut off: decoration for the eye, since the card says its title. */
function Peek({ handout }: { handout: GmHandout }) {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none h-40 overflow-hidden rounded-md border border-border bg-background p-3 break-words"
    >
      {/* Scaled down, as small print, so that more than the heading shows. */}
      <div className="w-4/3 origin-top-left scale-75">
        {handout.document && (
          <HandoutDocument
            title={handout.title}
            description={handout.description}
            document={handout.document}
          />
        )}
        {handout.image && (
          <HandoutPicture
            title={handout.title}
            description={handout.description}
            image={handout.image}
          />
        )}
      </div>
    </div>
  );
}

/** A character's initial, in the portrait's place; their name is said beside it. */
export function Initial({ name, testId }: { name: string; testId?: string }) {
  return (
    <span
      aria-hidden="true"
      data-testid={testId}
      className="flex size-8 shrink-0 items-center justify-center rounded-full border border-border bg-muted text-sm font-semibold"
    >
      {[...name.trim()][0]?.toLocaleUpperCase()}
    </span>
  );
}

/** The initials of the characters a handout is granted to, with their names for a screen reader. */
function Initials({ characters }: { characters: GmCharacter[] }) {
  const { t, i18n } = useTranslation('handouts');
  if (characters.length === 0) return null;
  const names = new Intl.ListFormat(i18n.language).format(characters.map((c) => c.name));
  return (
    <div className="flex flex-wrap gap-1">
      <span className="sr-only">{t('board.grantedTo', { names })}</span>
      {characters.map((character) => (
        <Initial key={character.id} name={character.name} testId="grant-initial" />
      ))}
    </div>
  );
}

function HandoutCard({
  handout,
  characters,
  api,
  busy,
  act,
  onOpen,
  returnTo,
}: CardProps & { handout: GmHandout }) {
  const { t } = useTranslation('handouts');
  const label = useMoveLabels();
  const returned = useRef<HTMLButtonElement>(null);
  const isReturn = returnTo === handout.id;
  useEffect(() => {
    if (isReturn) returned.current?.focus();
  }, [isReturn]);
  const move = (name: Move) =>
    void act(async () => {
      for (const step of STEPS[name]) await api.setHandoutStatus(handout.id, step);
    });

  return (
    <li data-testid="handout-card">
      <Card className="flex flex-col">
        <div className="relative flex flex-col gap-2 p-3">
          <Peek handout={handout} />
          <p className="font-semibold break-words">{handout.title}</p>
          <Initials
            characters={
              characters?.characters.filter((c) => handout.grantedTo.includes(c.id)) ?? []
            }
          />
          {/* Over the peek and the title, so that all of it opens the card without nesting them in a button. */}
          <button
            ref={returned}
            type="button"
            // Not while something is on its way: a handout just made takes over whatever is open when it arrives.
            disabled={busy}
            aria-label={t('board.open', { title: handout.title })}
            onClick={() => onOpen(handout.id)}
            className="absolute inset-0 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>
        <div className="flex flex-wrap gap-2 px-3 pb-3">
          {MOVES[handout.status].map((name) => (
            <Button
              key={name}
              size="touch"
              variant={name === 'publish' ? 'default' : 'outline'}
              disabled={busy}
              onClick={() => move(name)}
            >
              {BACKWARDS.has(name) && <ArrowLeft className="size-4" aria-hidden="true" />}
              {label[name]}
              {!BACKWARDS.has(name) && <ArrowRight className="size-4" aria-hidden="true" />}
            </Button>
          ))}
        </div>
      </Card>
    </li>
  );
}

function Column({
  title,
  hint,
  cards,
  ...card
}: CardProps & {
  title: string;
  hint: string;
  cards: GmHandout[];
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex min-w-0 flex-col gap-3">
      <div>
        <h2 id={id} className="text-2xl font-semibold">
          {title}
        </h2>
        <p className="text-sm text-foreground-secondary">{hint}</p>
      </div>
      <ul className="flex flex-col gap-3">
        {cards.map((handout) => (
          <HandoutCard key={handout.id} handout={handout} {...card} />
        ))}
      </ul>
    </section>
  );
}

/**
 * The studio's Handouts page (DESIGN_SYSTEM §9.3.1): a board of drafts, published and archived handouts, each card
 * a peek of the handout with the moves its column allows.
 */
export function HandoutsBoard({ handouts, onNew, onNewPicture, ...card }: HandoutsBoardProps) {
  const { t } = useTranslation('handouts');
  const of = (status: HandoutStatus) => (handouts ?? []).filter((h) => h.status === status);

  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-4xl font-semibold">{t('title')}</h1>
        <div className="flex flex-wrap gap-2">
          <Button size="touch" disabled={card.busy} onClick={onNew}>
            {t('library.new')}
          </Button>
          <Button size="touch" variant="outline" disabled={card.busy} onClick={onNewPicture}>
            {t('library.newPicture')}
          </Button>
        </div>
      </header>
      {handouts?.length === 0 && (
        <p className="text-foreground-secondary" data-testid="handouts-empty">
          {t('library.empty')}
        </p>
      )}
      <div className="grid items-start gap-6 md:grid-cols-3">
        <Column
          title={t('board.drafts')}
          hint={t('board.draftsHint')}
          cards={of('DRAFT')}
          {...card}
        />
        <Column
          title={t('board.published')}
          hint={t('board.publishedHint')}
          cards={of('PUBLISHED')}
          {...card}
        />
        <Column
          title={t('board.archived')}
          hint={t('board.archivedHint')}
          cards={of('ARCHIVED')}
          {...card}
        />
      </div>
    </>
  );
}
