import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { createMapView } from '@innboard/map-engine';
import { createApi, type Api } from '@innboard/client';
import {
  displayCharactersModuleSchema,
  phoneHandoutsModuleSchema,
  pickerCharactersModuleSchema,
  screenHandoutsModuleSchema,
  tableMapsModuleSchema,
  tableCampaignModuleSchema,
  tableTokensModuleSchema,
  type SnapshotMessage,
} from '@innboard/contracts';
import { useTranslation } from '@innboard/i18n/react';
import { Button, cn, MapStage, type MapStageHandle } from '@innboard/ui';
import { navigate as defaultNavigate, type TableView } from '../router.js';
import { useConnection, type Realtime } from '../useConnection.js';
import { useJoinCode } from '../useJoinCode.js';
import { CharacterPicker } from './CharacterPicker.js';
import { useHandoutInbox } from '../handout-inbox.js';
import { useUndoMove } from '../undo-move.js';
import { ConnectionBadge, ConnectionBar } from './ConnectionBadge.js';
import { PhoneMapTab } from './PhoneMapTab.js';
import { PhoneScreen } from './PhoneScreen.js';
import { Stage } from './Stage.js';

export interface TableViewScreenProps {
  view: Exclude<TableView, 'join'>;
  realtime?: Realtime;
  /** For tests. The default talks to this page's own server. */
  api?: Api;
  navigate?: (path: string) => void;
  /** For tests: drawing needs WebGL, which a test browser may not have. */
  createMapView?: typeof createMapView;
}

/**
 * The map a table device has to show. A payload that carries anything the table may not have (the contract is
 * exact) is not drawn at all, rather than drawn with whatever it happened to contain.
 */
function activeMapOf(snapshot: SnapshotMessage | null) {
  const parsed = tableMapsModuleSchema.safeParse(snapshot?.modules.maps);
  return parsed.success ? parsed.data.map : null;
}

/** A phone with no valid handouts slice has no tiles. */
const NO_HANDOUTS: readonly never[] = [];

/**
 * The interactive tablet, the TV display and a player's phone. All three show the one active map the GM chose
 * (ADR-025) and follow it. The TV and the tablet are the Stage: the TV with no controls at all, the tablet with hands
 * on it. A phone that holds a character puts the map behind its second tab (`PhoneScreen`).
 */
export function TableViewScreen({
  view,
  realtime,
  api: apiProp,
  navigate = defaultNavigate,
  createMapView,
}: TableViewScreenProps) {
  const { t } = useTranslation('table');
  const stage = useRef<MapStageHandle>(null);
  const { status, snapshot, moveToken } = useConnection(view, {
    realtime,
    // The GM assigned another class, disconnected this device, or this view is not for it: start over.
    onAssigned: (next) => navigate(`/${next}`),
    onDisconnected: () => navigate('/join'),
    onDenied: () => navigate('/join'),
  });
  // The campaign this device's snapshot names: its own calls (a phone choosing a character) are addressed to it (API §6.5).
  const campaignId = useMemo(
    () => tableCampaignModuleSchema.safeParse(snapshot?.modules.campaign).data?.id ?? null,
    [snapshot],
  );
  const api = useMemo(
    () => apiProp ?? createApi({ view, campaignId: () => campaignId }),
    [apiProp, view, campaignId],
  );
  const map = useMemo(() => activeMapOf(snapshot), [snapshot]);

  // The tokens on the map, and which of them this device may pick up. The server decides what really moves:
  // a tablet drags those its snapshot marks (the PCs, ADR-034), a phone only its own, and a TV nothing.
  const tokens = useMemo(() => {
    const parsed = tableTokensModuleSchema.safeParse(snapshot?.modules.tokens);
    return parsed.success ? parsed.data.tokens : [];
  }, [snapshot]);
  const model = useMemo(
    () =>
      map && {
        ...map,
        tokens: tokens.map((token) => ({
          ...token,
          movable: view === 'interactive' ? token.movable === true : view === 'player' && token.own,
        })),
      },
    [map, tokens, view],
  );

  // A phone chooses who it is playing before anything else. Other devices have no picker.
  const picker = useMemo(() => {
    if (view !== 'player') return null;
    const parsed = pickerCharactersModuleSchema.safeParse(snapshot?.modules.characters);
    return parsed.success ? parsed.data : null;
  }, [snapshot, view]);
  // The handouts granted to this phone's character. A payload with anything more than the contract allows is
  // ignored, like the map's. Only a phone has them; the hook sits here, above the early returns, so what the
  // phone has already seen survives the picker and the empty page.
  const handouts = useMemo(() => {
    if (view !== 'player') return null;
    const parsed = phoneHandoutsModuleSchema.safeParse(snapshot?.modules.handouts);
    return parsed.success ? parsed.data.handouts : null;
  }, [snapshot, view]);
  // What the GM put on this screen, over or in place of the map: only the tablet and a TV have one. The payload must
  // match the contract exactly, or only the map is drawn.
  const shown = useMemo(() => {
    if (view === 'player') return null;
    const parsed = screenHandoutsModuleSchema.safeParse(snapshot?.modules.handouts);
    return parsed.success ? parsed.data.shown : null;
  }, [snapshot, view]);
  // The characters no phone holds, for a screen's idle screen.
  const unheld = useMemo(() => {
    if (view === 'player') return [];
    const parsed = displayCharactersModuleSchema.safeParse(snapshot?.modules.characters);
    if (!parsed.success) return [];
    return parsed.data.characters.flatMap((character) =>
      character.held ? [] : [{ name: character.name, portrait: character.portrait }],
    );
  }, [snapshot, view]);
  const code = useJoinCode(api, view !== 'player' && map === null && status === 'connected');
  const inbox = useHandoutInbox(handouts, picker?.ownCharacterId ?? null);
  const undo = useUndoMove(tokens);
  const [choosing, setChoosing] = useState<'idle' | 'busy' | 'failed'>('idle');
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 3000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const choose = (characterId: string) => {
    setChoosing('busy');
    api.claimCharacter(characterId).then(
      () => setChoosing('idle'),
      () => setChoosing('failed'),
    );
  };
  const releaseCharacter = () => {
    api.releaseMyCharacter().catch(() => setNotice(t('tokens.unavailable')));
  };
  // The card leaves when the snapshot says so, here as on the GM's console.
  const backToMap = () => {
    api.closeShownHandout().catch(() => setNotice(t('tokens.unavailable')));
  };
  const move = (id: string, column: number, row: number) =>
    moveToken({ instanceId: id, column, row }).then((answer) => {
      if (!answer.ok) {
        setNotice(
          answer.code === 'SERVICE_UNAVAILABLE' ? t('tokens.unavailable') : t('tokens.refused'),
        );
      }
      return answer.ok;
    });
  /** A drop by a finger. On the tablet it can be undone for a while. */
  const onTokenMove = (id: string, column: number, row: number) => {
    const drop = view === 'interactive' ? undo.remember(id, { column, row }) : null;
    if (!drop) return move(id, column, row);
    return move(id, column, row).then((moved) => {
      if (!moved) undo.forget(drop);
      return moved;
    });
  };
  const offer = undo.offer;
  const offered = offer && {
    name: offer.token.name ?? offer.token.label,
    onUndo: () => {
      undo.forget(offer.drop);
      void move(offer.drop.id, offer.drop.from.column, offer.drop.from.row);
    },
  };

  // Only when there is someone to choose: a table that uses no characters shows its phones the map as before.
  if (picker && picker.characters.length > 0 && picker.ownCharacterId === null) {
    return (
      <CharacterPicker
        characters={picker.characters}
        onChoose={choose}
        busy={choosing === 'busy'}
        failed={choosing === 'failed'}
      />
    );
  }
  const own = picker?.characters.find((character) => character.id === picker.ownCharacterId);

  const noticeLine = notice && (
    <p
      role="status"
      className={cn(
        'pointer-events-none absolute inset-x-0 mx-auto w-fit rounded-md bg-background/90 px-4 py-2 text-center',
        // A character's phone has two buttons stacked at the bottom: the notice stays clear of them.
        own ? 'bottom-36' : 'bottom-24',
      )}
    >
      {notice}
    </p>
  );

  if (own) {
    return (
      <PhoneScreen
        key={own.id}
        name={own.name}
        portrait={own.portrait}
        handouts={handouts ?? NO_HANDOUTS}
        unread={inbox.unread}
        onRead={inbox.read}
        announcement={inbox.announcement}
        onLater={inbox.putOff}
        reading={inbox.reading}
        onCloseReading={inbox.close}
        onChangeCharacter={releaseCharacter}
        map={<PhoneMapTab map={model} onTokenMove={onTokenMove} createMapView={createMapView} />}
        connection={<ConnectionBar status={status} />}
        notice={noticeLine}
      />
    );
  }

  // The TV and the tablet are the Stage; only the tablet can be touched.
  if (view !== 'player') {
    return (
      <Stage
        view={view}
        hands={
          view === 'interactive'
            ? {
                onTokenMove,
                notice: noticeLine,
                undo: offered ?? undefined,
                onBackToMap: backToMap,
              }
            : undefined
        }
        map={model}
        shown={shown}
        idle={{ code, unheld }}
        status={status}
        createMapView={createMapView}
      />
    );
  }

  /** The map, or why there is none, and the classes of the box that holds it. */
  const mapScreen = (badge: ReactNode) => {
    if (!model) {
      return {
        className: 'relative flex flex-col items-center justify-center gap-6 p-6 text-center',
        content: (
          <>
            <h1 className="text-3xl font-semibold">{t(`view.${view}.title`)}</h1>
            <p className="max-w-md text-foreground-secondary">{t(`view.${view}.empty`)}</p>
            {badge}
          </>
        ),
      };
    }
    // The map cannot be drawn: the table is told so and nothing more (ADR-032).
    if (model.unavailable) {
      return {
        className: 'flex w-full flex-col items-center justify-center gap-4 p-8 text-center',
        content: (
          <>
            <p role="status" className="text-2xl font-semibold">
              {t('map.unavailable')}
            </p>
            {badge}
          </>
        ),
      };
    }
    return {
      className: 'relative w-full overflow-hidden',
      content: (
        <>
          <MapStage
            mode="table"
            map={model}
            onTokenMove={onTokenMove}
            ref={stage}
            label={t('map.label')}
            loadingText={t('map.loading')}
            errorText={t('map.error')}
            create={createMapView}
            className="absolute inset-0"
          />
          {/* The title the GM chose for the players; the map's own name is never sent to a table device. */}
          <h1
            className={
              model.caption
                ? 'pointer-events-none absolute inset-x-0 top-0 bg-background/70 p-3 text-center text-2xl font-semibold'
                : 'sr-only'
            }
          >
            {model.caption || t(`view.${view}.title`)}
          </h1>
          <Button
            size="touch"
            variant="secondary"
            className="absolute bottom-4 right-4"
            onClick={() => stage.current?.fit()}
          >
            {t('map.fit')}
          </Button>
          {noticeLine}
          {badge && <div className="pointer-events-none absolute right-4 top-4">{badge}</div>}
        </>
      ),
    };
  };

  const screen = mapScreen(<ConnectionBadge status={status} />);
  return (
    <main
      data-testid={`view-${view}`}
      className={cn(model ? 'h-dvh' : 'min-h-dvh', screen.className)}
    >
      {screen.content}
    </main>
  );
}
