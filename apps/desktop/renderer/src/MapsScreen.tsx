import { useState } from 'react';
import type { Api } from '@innboard/client';
import type { GmMapsModule, GmTokensModule } from '@innboard/contracts';
import { useTranslation } from '@innboard/i18n/react';
import type { createMapView } from '@innboard/map-engine';
import { MapEditor } from './MapEditor.js';
import { MapsGallery } from './MapsGallery.js';
import { MapStrip } from './MapStrip.js';

export interface MapsScreenProps {
  maps: GmMapsModule | null;
  /** The tokens on the maps: counted on each card, drawn and dragged on the open map. */
  tokens?: GmTokensModule | null;
  api: Api;
  busy: boolean;
  act(action: () => Promise<unknown>): Promise<void>;
  /** For tests: drawing needs WebGL, which a test browser may not have. */
  createMapView?: typeof createMapView;
  /** A map to open at once, by its name: a link in a note led here. */
  openName?: string;
}

/**
 * The maps of the open campaign (ADR-025), browsed as a gallery and opened one at a time in the full-screen editor
 * (DESIGN_SYSTEM §9.3.1). Everything here is for the GM; nothing of it is a player's view.
 */
export function MapsScreen({
  maps,
  tokens,
  api,
  busy,
  act,
  createMapView,
  openName,
}: MapsScreenProps) {
  const { t } = useTranslation('maps');
  /** The map asked for, and the one left for it, which stays open while a map just added is on its way. */
  const [asked, setAsked] = useState<{ id: string; from: string | null } | null>(() => {
    const id = maps?.dungeons
      .flatMap((dungeon) => dungeon.maps)
      .find((map) => map.name === openName)?.id;
    return id ? { id, from: null } : null;
  });
  /** New copies of a token start hidden, so that what is being prepared stays off the table screens. */
  const [hiddenNew, setHiddenNew] = useState(true);
  const dungeons = maps?.dungeons ?? [];
  const find = (id: string | null | undefined) =>
    dungeons.flatMap((dungeon) => dungeon.maps).find((map) => map.id === id) ?? null;
  // Derived, so a map deleted from elsewhere simply stops being the open one, and one just added opens on arrival.
  const arrived = find(asked?.id);
  const selected = arrived ?? find(asked?.from);
  if (arrived && asked?.from) setAsked({ id: arrived.id, from: null });
  const open = (id: string) => setAsked({ id, from: selected?.id ?? null });

  if (!selected) {
    return (
      <main className="mx-auto flex max-w-6xl flex-col gap-8 p-8" data-tour="maps">
        <MapsGallery maps={maps} tokens={tokens} api={api} busy={busy} act={act} onOpen={open} />
      </main>
    );
  }
  return (
    <main className="flex h-full flex-col" data-tour="maps">
      <h1 className="sr-only">{t('title')}</h1>
      <MapEditor
        key={selected.id}
        map={selected}
        onTable={selected.id === maps?.activeMapId}
        tokens={tokens}
        api={api}
        busy={busy}
        act={act}
        onBack={() => setAsked(null)}
        createMapView={createMapView}
        hiddenNew={hiddenNew}
        onHiddenNew={setHiddenNew}
      />
      <MapStrip
        dungeons={dungeons}
        currentId={selected.id}
        api={api}
        busy={busy}
        act={act}
        onOpen={open}
      />
    </main>
  );
}
