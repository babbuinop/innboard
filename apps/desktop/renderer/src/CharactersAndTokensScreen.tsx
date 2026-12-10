import { useId, useState, type ReactNode } from 'react';
import { Plus } from 'lucide-react';
import type { Api, ApiError } from '@innboard/client';
import type {
  GmCharacter,
  GmCharactersModule,
  GmHandoutsModule,
  GmTokenDefinition,
  GmTokensModule,
} from '@innboard/contracts';
import { useTranslation } from '@innboard/i18n/react';
import { Badge, Button, cn } from '@innboard/ui';
import { CharacterEditor, NewCharacter } from './CharacterSheet.js';
import { StudioSheet } from './StudioSheet.js';
import { TokenChip } from './TokenChip.js';
import { NewToken, TokenEditor } from './TokenSheet.js';

export interface CharactersAndTokensScreenProps {
  characters: GmCharactersModule | null;
  tokens: GmTokensModule | null;
  handouts: GmHandoutsModule | null;
  /** Whether the table is open: a phone can only scan a code while it is. */
  sessionOpen: boolean;
  /** The console's last refusal, said again inside the sheet that covers it. */
  error: ApiError | null;
  api: Api;
  busy: boolean;
  act(action: () => Promise<unknown>): Promise<void>;
}

/** What the sheet is open on. `id` is `null` for one not made yet. */
interface Editing {
  kind: 'character' | 'token';
  id: string | null;
  /** Made from this sheet, and not yet in a snapshot. */
  arriving: boolean;
}

/** A card that opens an editor: named by its title, described by the rest. */
function StudioCard({
  title,
  testId,
  portrait,
  className,
  onOpen,
  children,
}: {
  title: string;
  testId: string;
  portrait: ReactNode;
  className: string;
  onOpen(): void;
  children: ReactNode;
}) {
  const [titleId, detailsId] = [useId(), useId()];
  return (
    <li className="flex">
      <button
        type="button"
        data-testid={testId}
        aria-labelledby={titleId}
        aria-describedby={detailsId}
        onClick={onOpen}
        className={cn(
          'flex w-full flex-col items-center gap-2 rounded-xl text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          className,
        )}
      >
        {portrait}
        <span id={titleId} className="max-w-full break-words font-semibold">
          {title}
        </span>
        <span id={detailsId} className="flex max-w-full flex-col items-center gap-2">
          {children}
        </span>
      </button>
    </li>
  );
}

function AddCard({ label, busy, onClick }: { label: string; busy: boolean; onClick(): void }) {
  return (
    <li className="flex">
      <Button
        size="touch"
        variant="outline"
        disabled={busy}
        onClick={onClick}
        className="h-full min-h-32 w-full flex-col gap-2 whitespace-normal border-dashed"
      >
        <Plus className="size-6" aria-hidden="true" />
        {label}
      </Button>
    </li>
  );
}

function CharacterCard({
  character,
  handoutCount,
  onOpen,
}: {
  character: GmCharacter;
  handoutCount: number;
  onOpen(): void;
}) {
  const { t } = useTranslation('tokens');
  const holder = character.heldBy;
  // The first code point, so a name that starts outside the basic plane is not cut in half.
  const [initial = ''] = character.name.trim();
  return (
    <StudioCard
      title={character.name}
      testId="character-card"
      className="border border-border bg-card p-5"
      onOpen={onOpen}
      portrait={
        // Where the portrait will be (release 0.8).
        <span
          aria-hidden="true"
          data-testid="character-initial"
          className="flex size-24 items-center justify-center rounded-lg border border-border bg-secondary text-4xl font-semibold text-secondary-foreground"
        >
          {initial.toLocaleUpperCase()}
        </span>
      }
    >
      <Badge variant={holder ? 'success' : 'outline'} className="max-w-full break-words">
        {holder
          ? holder.label
            ? t('characters.phoneLabelled', { id: holder.shortId, label: holder.label })
            : t('characters.phone', { id: holder.shortId })
          : t('characters.noPhone')}
      </Badge>
      <span className="text-sm text-foreground-secondary">
        {t('characters.handouts', { count: handoutCount })}
      </span>
    </StudioCard>
  );
}

function TokenCard({ definition, onOpen }: { definition: GmTokenDefinition; onOpen(): void }) {
  const { t } = useTranslation('tokens');
  return (
    <StudioCard
      title={definition.name}
      testId="definition-card"
      className="p-3 hover:bg-accent"
      onOpen={onOpen}
      portrait={<TokenChip look={definition} size="large" />}
    >
      <span className="text-sm text-foreground-secondary">
        {t('definitions.placed', { count: definition.placed })}
      </span>
    </StudioCard>
  );
}

/**
 * The studio's Characters and tokens page (DESIGN_SYSTEM §9.3.1): the player characters as cards, the NPC tokens as
 * coins, and each one edited in a side sheet. A player character's token goes with the character, so it has no coin.
 */
export function CharactersAndTokensScreen({
  characters,
  tokens,
  handouts,
  sessionOpen,
  error,
  api,
  busy,
  act,
}: CharactersAndTokensScreenProps) {
  const { t } = useTranslation('tokens');
  const [editing, setEditing] = useState<Editing | null>(null);
  /** The refusal that was on screen when this sheet opened: it is not about what is in it. */
  const [staleError, setStaleError] = useState<ApiError | null>(null);
  const definitions = tokens?.definitions.filter((definition) => definition.characterId === null);
  const grantedTo = (id: string) =>
    handouts?.handouts.filter((handout) => handout.grantedTo.includes(id)) ?? [];

  const character =
    editing?.kind === 'character'
      ? characters?.characters.find((each) => each.id === editing.id)
      : undefined;
  const definition =
    editing?.kind === 'token' ? definitions?.find((each) => each.id === editing.id) : undefined;
  if (editing?.arriving && (character || definition)) setEditing({ ...editing, arriving: false });

  const open = (kind: Editing['kind'], id: string | null) => {
    setEditing({ kind, id, arriving: false });
    setStaleError(error);
  };
  const close = () => setEditing(null);
  // The server's answer may come late: it acts only on the sheet that asked, never on one opened meanwhile.
  const closeIfOn = (kind: Editing['kind'], id: string) => () =>
    setEditing((now) => (now?.kind === kind && now.id === id ? null : now));
  const onMadeFor = (kind: Editing['kind']) => (id: string) =>
    setEditing((now) =>
      now?.kind === kind && now.id === null ? { kind, id, arriving: true } : now,
    );
  const making = editing !== null && (editing.id === null || editing.arriving);
  const actions = { api, busy, act };

  return (
    <main
      className="mx-auto flex max-w-6xl flex-col gap-10 p-8"
      data-testid="characters-tokens-screen"
      data-tour="characters"
    >
      <h1 className="text-3xl font-semibold">{t('title')}</h1>

      <section aria-labelledby="characters-title" className="flex flex-col gap-4">
        <div>
          <h2 id="characters-title" className="text-2xl font-semibold">
            {t('characters.title')}
          </h2>
          <p className="text-sm text-foreground-secondary">{t('characters.hint')}</p>
        </div>
        {characters && characters.characters.length === 0 && (
          <p className="text-foreground-secondary" data-testid="characters-empty">
            {t('characters.empty')}
          </p>
        )}
        <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {characters?.characters.map((each) => (
            <CharacterCard
              key={each.id}
              character={each}
              handoutCount={grantedTo(each.id).length}
              onOpen={() => open('character', each.id)}
            />
          ))}
          <AddCard
            label={t('characters.new')}
            busy={busy}
            onClick={() => open('character', null)}
          />
        </ul>
      </section>

      <section aria-labelledby="tokens-title" className="flex flex-col gap-4">
        <div>
          <h2 id="tokens-title" className="text-2xl font-semibold">
            {t('definitions.title')}
          </h2>
          <p className="text-sm text-foreground-secondary">{t('definitions.hint')}</p>
        </div>
        {definitions && definitions.length === 0 && (
          <p className="text-foreground-secondary" data-testid="definitions-empty">
            {t('definitions.empty')}
          </p>
        )}
        <ul className="grid grid-cols-3 gap-4 sm:grid-cols-4 lg:grid-cols-6 xl:grid-cols-8">
          {definitions?.map((each) => (
            <TokenCard key={each.id} definition={each} onOpen={() => open('token', each.id)} />
          ))}
          <AddCard label={t('definitions.new')} busy={busy} onClick={() => open('token', null)} />
        </ul>
      </section>

      {/* One deleted elsewhere takes its sheet with it. */}
      {editing && (making || character || definition) && (
        <StudioSheet
          title={
            character?.name ??
            definition?.name ??
            (editing.kind === 'character' ? t('characters.new') : t('definitions.new'))
          }
          error={error === staleError ? null : error}
          onClose={close}
        >
          {character ? (
            <CharacterEditor
              key={character.id}
              character={character}
              handouts={grantedTo(character.id)}
              sessionOpen={sessionOpen}
              onDeleted={closeIfOn('character', character.id)}
              {...actions}
            />
          ) : definition ? (
            <TokenEditor
              key={definition.id}
              definition={definition}
              onDeleted={closeIfOn('token', definition.id)}
              {...actions}
            />
          ) : editing.kind === 'character' ? (
            <NewCharacter made={editing.arriving} onMade={onMadeFor('character')} {...actions} />
          ) : (
            <NewToken made={editing.arriving} onMade={onMadeFor('token')} {...actions} />
          )}
        </StudioSheet>
      )}
    </main>
  );
}
