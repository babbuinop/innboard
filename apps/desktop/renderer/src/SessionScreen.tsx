import { useMemo, useRef, type ReactNode } from 'react';
import type { Api } from '@innboard/client';
import type { GmDevicesModule, GmMapsModule, GmTokensModule } from '@innboard/contracts';
import { translateError } from '@innboard/i18n';
import { useTranslation } from '@innboard/i18n/react';
import type { createMapView } from '@innboard/map-engine';
import { Badge, Button, MapStage, type MapStageHandle } from '@innboard/ui';
import { FloatingPane } from './FloatingPane.js';
import { areaToggle, roomOn, sessionMapModel } from './map-model.js';
import { fitPane, frontPane, PANE_IDS, placePane, togglePane, type PaneId } from './pane-layout.js';
import { SessionControls } from './SessionControls.js';
import { SessionDock } from './SessionDock.js';
import type { TableViewChoice } from './TablePane.js';
import { TokensPane } from './TokensPane.js';
import type { PaneLayoutState } from './usePaneLayout.js';
import { MapHandOverlay, useGmMapHand } from './useGmMapHand.js';

/** The words that say how the keyboard works the map. */
const KEYS_ID = 'session-map-keys';

export interface SessionScreenProps {
  devices: GmDevicesModule | null;
  maps: GmMapsModule | null;
  tokens: GmTokensModule | null;
  api: Api;
  busy: boolean;
  act(action: () => Promise<unknown>): Promise<void>;
  /** Where the floating panes are; kept by the console, so it outlasts a visit to Planning. */
  panes: PaneLayoutState;
  /** What each pane holds; the Tokens and PCs pane is this screen's, which has the map its tokens are dragged to. */
  contents: Record<Exclude<PaneId, 'tokens'>, ReactNode>;
  /** How the GM looks at the map, chosen in the Table pane. */
  view: TableViewChoice;
  /** The map being edited, chosen in the Table pane: console-only, so it is not what the table shows (null: the one on it). */
  editingId: string | null;
  /** Whether a token placed from the pane is hidden from the table; kept by the console, like the view. */
  hiddenNew: boolean;
  onHiddenNew(hidden: boolean): void;
  onCover(): void;
  onEnd(): void;
  /** Open TV window; absent where the console cannot open one (ADR-033). */
  onOpenTv?: () => void;
  /** For tests: drawing needs WebGL, which a test browser may not have. */
  createMapView?: typeof createMapView;
}

/**
 * Session mode (DESIGN_SYSTEM §9.4.1): the map on the table is the whole window, the GM's own view of it. The
 * session controls, the floating panes and their dock are over it.
 */
export function SessionScreen({
  devices,
  maps,
  tokens,
  api,
  busy,
  act,
  panes: { layout, view: windowSize, change },
  contents,
  view,
  editingId,
  hiddenNew,
  onHiddenNew,
  onCover,
  onEnd,
  onOpenTv,
  createMapView,
}: SessionScreenProps) {
  const { t } = useTranslation(['maps', 'errors', 'table', 'common']);
  const titles: Record<PaneId, string> = {
    table: t('common:session.panes.table'),
    tokens: t('common:session.panes.tokens'),
    handouts: t('common:session.panes.handouts'),
    devices: t('common:session.panes.devices'),
    script: t('common:session.panes.script'),
    note: t('common:session.panes.note'),
    sessionNotes: t('common:session.panes.sessionNotes'),
  };
  const waiting = devices?.devices.filter((device) => device.status === 'WAITING').length ?? 0;
  const find = (id: string | null | undefined) =>
    maps?.dungeons.flatMap((dungeon) => dungeon.maps).find((map) => map.id === id) ?? null;
  const active = find(maps?.activeMapId);
  /** The map this screen works on: the one being edited, which is the one on the table until another is chosen. */
  const onTable = find(editingId) ?? active;
  const shown = onTable !== null && onTable.id === active?.id;
  // Built only when what it shows changes: moving a pane renders this screen again, and must not redraw the map.
  const model = useMemo(
    () => (onTable && !onTable.error ? sessionMapModel(onTable, tokens, view.playerView) : null),
    [onTable, tokens, view.playerView],
  );

  /** The map a token can be dropped on: the one on the table, once it can be drawn. */
  const droppable = onTable && !onTable.error ? onTable : null;
  const stage = useRef<MapStageHandle>(null);
  const toggleRoom = (id: string) => {
    const change = onTable && areaToggle(api, onTable, id);
    if (change) void act(change);
  };
  const hands = useGmMapHand({
    map: droppable,
    model,
    tokens,
    stage,
    api,
    act,
    onSquare: (square) => {
      const room = onTable && roomOn(onTable, square);
      if (room) toggleRoom(room.id);
    },
  });
  const { hand, takeFromMap } = hands;
  const paneContents: Record<PaneId, ReactNode> = {
    ...contents,
    tokens: (
      <TokensPane
        tokens={tokens}
        mapId={onTable?.id ?? null}
        droppable={droppable !== null}
        api={api}
        busy={busy}
        act={act}
        hiddenNew={hiddenNew}
        onHiddenNew={onHiddenNew}
        onLift={hand.lift}
        onPickUp={hand.pickUp}
      />
    ),
  };

  return (
    <main className="absolute inset-0" data-testid="session-mode">
      <div
        className="group absolute inset-0 focus-visible:outline-none"
        data-testid="session-map"
        data-tour="session-map"
        // The keyboard's way to what a pointer does on the map: its keys go to the cursor, not to the page.
        {...(droppable && {
          ...hand.mapProps,
          tabIndex: 0,
          role: 'application',
          'aria-label': t('maps:session.keyboard'),
          'aria-describedby': KEYS_ID,
        })}
      >
        {onTable?.error ? (
          // The GM sees what is wrong, in words; the table sees only "map not available" (ADR-032).
          <p role="alert" className="grid size-full place-items-center p-8 text-center">
            {translateError(t, onTable.error).message}
          </p>
        ) : onTable ? (
          <MapStage
            ref={stage}
            mode="gm"
            map={model}
            showGrid={view.grid}
            label={t('table:map.label')}
            loadingText={t('maps:editor.loading')}
            errorText={t('maps:editor.error')}
            spot={hand.spot}
            liftedTokenId={hand.liftedTokenId}
            onTokenLift={(id, pointer) => {
              const held = takeFromMap(id);
              if (held) hand.lift(held, pointer);
            }}
            onAreaTap={toggleRoom}
            create={createMapView}
          />
        ) : (
          maps && (
            <p className="grid size-full place-items-center p-8 text-center text-foreground-secondary">
              {t('maps:session.nothing')}
            </p>
          )
        )}
        {/* Seen when the map has the keyboard: an outline over it, which the drawing would otherwise cover. */}
        <div className="pointer-events-none absolute inset-0 hidden border-2 border-ring group-focus-visible:block" />
      </div>
      <MapHandOverlay
        hands={hands}
        keysId={KEYS_ID}
        keys={t('maps:session.cursor.keys')}
        topClass="top-24"
      />
      <div
        className="absolute left-20 top-4 z-30 flex items-center gap-2 rounded-xl border border-border bg-card p-1 pl-3 shadow-lg"
        data-testid="table-badge"
      >
        <Badge variant={active ? 'success' : 'secondary'}>
          {active ? t('maps:session.tableIs', { name: active.name }) : t('maps:session.tableEmpty')}
        </Badge>
        {onTable && (
          <Button
            size="touch"
            variant={shown ? 'secondary' : 'default'}
            aria-pressed={shown}
            disabled={busy}
            data-testid="show-on-table"
            onClick={() => void act(() => api.showMap(shown ? null : onTable.id))}
          >
            {t('maps:map.show')}
          </Button>
        )}
      </div>
      <SessionControls
        devices={devices}
        busy={busy}
        onCover={onCover}
        onEnd={onEnd}
        onOpenTv={onOpenTv}
      />
      {/* Always in the same order in the page: the one in front is a matter of depth, so no drag is interrupted. */}
      {PANE_IDS.filter((id) => layout.open.includes(id)).map((id) => (
        <FloatingPane
          key={id}
          id={id}
          title={titles[id]}
          rect={fitPane(layout.rects[id], windowSize)}
          view={windowSize}
          zIndex={10 + layout.order.indexOf(id)}
          onFront={() => change((current) => frontPane(current, id))}
          onClose={() => change((current) => togglePane(current, id))}
          onPlace={(rect) => change((current) => placePane(current, id, rect))}
        >
          {paneContents[id]}
        </FloatingPane>
      ))}
      <SessionDock
        open={layout.open}
        titles={titles}
        waiting={waiting}
        onToggle={(id) => change((current) => togglePane(current, id))}
      />
    </main>
  );
}
