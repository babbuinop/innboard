import { useId, useState } from 'react';
import { ImageOff, Plus } from 'lucide-react';
import type { Api } from '@innboard/client';
import type { GmDungeon, GmMap, GmMapsModule, GmTokensModule } from '@innboard/contracts';
import { useTranslation } from '@innboard/i18n/react';
import { Badge, Button, Input, type BadgeProps } from '@innboard/ui';
import { AddMapForm, type Adding } from './AddMapForms.js';
import { ConfirmButton } from './ConfirmButton.js';
import { mapsVersion, needsCalibration, roomCount } from './map-model.js';

interface Actions {
  api: Api;
  busy: boolean;
  act(action: () => Promise<unknown>): Promise<void>;
}

export interface MapsGalleryProps extends Actions {
  maps: GmMapsModule | null;
  tokens?: GmTokensModule | null;
  onOpen(mapId: string): void;
}

/** A dungeon's name, edited where it is read: saved when the typing is over, never empty. */
function DungeonName({ dungeon, api, busy, act }: Actions & { dungeon: GmDungeon }) {
  const { t } = useTranslation('maps');
  const [name, setName] = useState(dungeon.name);
  // The name saved elsewhere, or by us a moment ago, replaces what is in the field.
  const [seen, setSeen] = useState(dungeon.name);
  // What was last sent: Enter saves, and the blur that may follow it must not send the same name again.
  const [sent, setSent] = useState<string | null>(null);
  if (seen !== dungeon.name) {
    setSeen(dungeon.name);
    setName(dungeon.name);
    setSent(null);
  }
  const save = () => {
    const next = name.trim();
    if (next === '' || next === dungeon.name) return setName(dungeon.name);
    if (next === sent) return;
    setSent(next);
    // Not through `act`, which holds up the console while it runs: the tap that ended the typing would land on a
    // button just switched off. A refusal still goes to the usual banner.
    api.renameDungeon(dungeon.id, next).catch((failure: unknown) => {
      setName(dungeon.name);
      setSent(null);
      void act(() => Promise.reject(failure));
    });
  };

  return (
    <form
      className="min-w-0 flex-1"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      {/* The page's outline: the field below shows the name, and is no heading. */}
      <h2 className="sr-only">{dungeon.name}</h2>
      <Input
        aria-label={t('dungeon.name')}
        value={name}
        disabled={busy}
        onChange={(event) => setName(event.target.value)}
        onBlur={save}
        className="h-11 max-w-md text-xl font-semibold"
      />
    </form>
  );
}

function MapCard({
  map,
  onTable,
  tokenCount,
  onOpen,
}: {
  map: GmMap;
  onTable: boolean;
  tokenCount: number;
  onOpen(): void;
}) {
  const { t } = useTranslation('maps');
  const [nameId, badgesId] = [useId(), useId()];
  const drawn = map.source === 'DRAWING';
  const rooms = roomCount(map);
  const badge = (text: string, variant: BadgeProps['variant'] = 'outline') => (
    <Badge variant={variant} data-testid="map-badge">
      {text}
    </Badge>
  );

  return (
    <li className="flex">
      <button
        type="button"
        aria-labelledby={nameId}
        aria-describedby={badgesId}
        onClick={onOpen}
        className="flex w-full flex-col overflow-hidden rounded-lg border border-border bg-card text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {map.error ? (
          <span className="flex aspect-video w-full items-center justify-center text-muted-foreground">
            <ImageOff className="size-8" aria-hidden="true" />
          </span>
        ) : (
          // Decoration: the card says the map's name, and the picture adds nothing a reader could hear.
          <img
            src={map.originalUrl}
            alt=""
            loading="lazy"
            className="aspect-video w-full object-contain"
          />
        )}
        <span className="flex flex-col gap-2 p-3">
          <span id={nameId} className="break-words font-semibold">
            {map.name}
          </span>
          <span id={badgesId} className="flex flex-wrap gap-1">
            {onTable && badge(t('map.onTable'), 'success')}
            {badge(drawn ? t('card.drawn') : t('card.picture'))}
            {/* A drawing that cannot be read has no rooms to count and nothing to calibrate. */}
            {map.error && badge(t('drawn.broken'), 'warning')}
            {!map.error && rooms > 0 && badge(t('card.rooms', { count: rooms }))}
            {tokenCount > 0 && badge(t('card.tokens', { count: tokenCount }))}
            {needsCalibration(map) && badge(t('card.calibrate'), 'warning')}
            {!map.error && rooms === 0 && badge(t('card.noRooms'), 'warning')}
            {map.caption === '' && badge(t('card.noCaption'), 'warning')}
          </span>
        </span>
      </button>
    </li>
  );
}

function AddCard({
  label,
  open,
  busy,
  onClick,
}: {
  label: string;
  open: boolean;
  busy: boolean;
  onClick(): void;
}) {
  return (
    <li className="flex">
      <Button
        size="touch"
        variant="outline"
        aria-expanded={open}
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

/**
 * The studio's Maps page (DESIGN_SYSTEM §9.3.1): one section per dungeon, each map a card that says what it still
 * misses, and the cards that add a map.
 */
export function MapsGallery({ maps, tokens, api, busy, act, onOpen }: MapsGalleryProps) {
  const { t } = useTranslation('maps');
  const [adding, setAdding] = useState<Adding | null>(null);
  const dungeons = maps?.dungeons ?? [];

  return (
    <>
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-4xl font-semibold">{t('title')}</h1>
          <p className="mt-1 max-w-2xl text-foreground-secondary">{t('intro')}</p>
        </div>
        <Button
          size="touch"
          variant="outline"
          disabled={busy}
          // A name in the language of the console, changed in place, so the first map can be added at once.
          onClick={() => void act(() => api.createDungeon(t('dungeon.defaultName')))}
        >
          {t('dungeon.new')}
        </Button>
      </header>

      {dungeons.length === 0 && (
        <p className="text-sm text-foreground-secondary">{t('dungeon.none')}</p>
      )}

      {dungeons.map((dungeon) => {
        const form = adding?.dungeonId === dungeon.id ? adding.kind : null;
        const addCard = (kind: Adding['kind'], label: string) => (
          <AddCard
            label={label}
            open={form === kind}
            busy={busy}
            onClick={() => setAdding(form === kind ? null : { dungeonId: dungeon.id, kind })}
          />
        );
        return (
          <section key={dungeon.id} aria-label={dungeon.name} className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <DungeonName dungeon={dungeon} api={api} busy={busy} act={act} />
              <ConfirmButton
                label={t('dungeon.delete')}
                question={t('dungeon.confirmDelete', { name: dungeon.name })}
                disabled={busy}
                onConfirm={() => void act(() => api.deleteDungeon(dungeon.id))}
              />
            </div>
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {dungeon.maps.map((map) => (
                <MapCard
                  key={map.id}
                  map={map}
                  onTable={map.id === maps?.activeMapId}
                  tokenCount={
                    tokens?.instances.filter((instance) => instance.mapId === map.id).length ?? 0
                  }
                  onOpen={() => onOpen(map.id)}
                />
              ))}
              {addCard('picture', t('map.add'))}
              {addCard('drawn', t('drawn.title'))}
            </ul>
            {form && (
              <AddMapForm
                key={form}
                dungeonId={dungeon.id}
                kind={form}
                version={mapsVersion(dungeons)}
                api={api}
                busy={busy}
                act={act}
                onCancel={() => setAdding(null)}
                onAdded={(id) => {
                  setAdding(null);
                  onOpen(id);
                }}
              />
            )}
          </section>
        );
      })}
    </>
  );
}
