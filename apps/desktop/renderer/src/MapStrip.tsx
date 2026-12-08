import { useState } from 'react';
import { ImageOff } from 'lucide-react';
import type { Api } from '@innboard/client';
import type { GmDungeon } from '@innboard/contracts';
import { useTranslation } from '@innboard/i18n/react';
import { Button, cn } from '@innboard/ui';
import { AddMapForm, type Adding } from './AddMapForms.js';
import { mapsVersion } from './map-model.js';

export interface MapStripProps {
  dungeons: ReadonlyArray<GmDungeon>;
  currentId: string;
  api: Api;
  busy: boolean;
  act(action: () => Promise<unknown>): Promise<void>;
  onOpen(mapId: string): void;
}

/** Brought into sight when the strip appears, so the open map is never somewhere off to the side. */
const reveal = (element: HTMLElement | null) =>
  element?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });

/**
 * The strip under the map editor (DESIGN_SYSTEM §9.3.1): every map grouped by dungeon, to jump between them without
 * going back, and what adds a map or a dungeon.
 */
export function MapStrip({ dungeons, currentId, api, busy, act, onOpen }: MapStripProps) {
  const { t } = useTranslation('maps');
  const [adding, setAdding] = useState<Adding | null>(null);

  const addButton = (dungeonId: string, kind: Adding['kind'], label: string) => {
    const open = adding?.dungeonId === dungeonId && adding.kind === kind;
    return (
      <Button
        size="touch"
        variant="outline"
        className="h-full shrink-0 border-dashed"
        aria-expanded={open}
        disabled={busy}
        onClick={() => setAdding(open ? null : { dungeonId, kind })}
      >
        {label}
      </Button>
    );
  };

  return (
    <nav aria-label={t('strip.label')} className="relative shrink-0 border-t border-border bg-card">
      {adding && (
        <div className="absolute bottom-full left-3 z-20 mb-2 max-h-96 overflow-auto rounded-lg shadow-md">
          <AddMapForm
            key={`${adding.dungeonId}:${adding.kind}`}
            dungeonId={adding.dungeonId}
            kind={adding.kind}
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
        </div>
      )}
      <div className="flex items-stretch gap-6 overflow-x-auto px-3 py-2">
        {dungeons.map((dungeon) => (
          <div
            key={dungeon.id}
            role="group"
            aria-label={dungeon.name}
            className="flex shrink-0 flex-col gap-1"
          >
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {dungeon.name}
            </p>
            <div className="flex h-24 gap-2">
              {dungeon.maps.map((map) => {
                const current = map.id === currentId;
                return (
                  <button
                    key={map.id}
                    ref={current ? reveal : undefined}
                    type="button"
                    aria-current={current ? 'page' : undefined}
                    onClick={() => onOpen(map.id)}
                    className={cn(
                      'flex w-32 shrink-0 flex-col overflow-hidden rounded-md border-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      current ? 'border-primary' : 'border-border',
                    )}
                  >
                    {map.error ? (
                      <span className="flex min-h-0 flex-1 items-center justify-center text-muted-foreground">
                        <ImageOff className="size-6" aria-hidden="true" />
                      </span>
                    ) : (
                      // Decoration: the button says the map's name.
                      <img
                        src={map.originalUrl}
                        alt=""
                        loading="lazy"
                        className="min-h-0 w-full flex-1 object-contain"
                      />
                    )}
                    <span className="truncate px-2 py-1 text-xs">{map.name}</span>
                  </button>
                );
              })}
              {addButton(dungeon.id, 'picture', t('strip.picture'))}
              {addButton(dungeon.id, 'drawn', t('strip.drawn'))}
            </div>
          </div>
        ))}
        <Button
          size="touch"
          variant="outline"
          className="h-24 shrink-0 self-end border-dashed"
          disabled={busy}
          onClick={() => void act(() => api.createDungeon(t('dungeon.defaultName')))}
        >
          {t('strip.dungeon')}
        </Button>
      </div>
    </nav>
  );
}
