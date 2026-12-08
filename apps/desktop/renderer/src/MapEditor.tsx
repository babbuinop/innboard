import { useId, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Maximize } from 'lucide-react';
import type { Api } from '@innboard/client';
import type { GmDrawn, GmMap, GmTokensModule } from '@innboard/contracts';
import { translateError } from '@innboard/i18n';
import { useTranslation } from '@innboard/i18n/react';
import type { CellRect, createMapView, MapModel } from '@innboard/map-engine';
import {
  Badge,
  Button,
  Input,
  Label,
  MapStage,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  type MapStageHandle,
} from '@innboard/ui';
import { Check } from './Check.js';
import { ConfirmButton } from './ConfirmButton.js';
import { draftOf, readDraft, type GridDraft } from './grid-draft.js';
import { needsCalibration, roomOn, sessionMapModel } from './map-model.js';
import { MapTokensPanel } from './MapTokensPanel.js';
import { MapHandOverlay, useGmMapHand } from './useGmMapHand.js';

export interface MapEditorProps {
  map: GmMap;
  /** Whether this is the map the table is showing. */
  onTable: boolean;
  onBack(): void;
  /** Every token and placement; the ones on this map are drawn, and the GM may drag any of them. */
  tokens?: GmTokensModule | null;
  api: Api;
  busy: boolean;
  act(action: () => Promise<unknown>): Promise<void>;
  createMapView?: typeof createMapView;
  /** Whether a copy placed from the Tokens tab is hidden from the table; kept from one map to the next. */
  hiddenNew: boolean;
  onHiddenNew(hidden: boolean): void;
}

const IMAGE_TYPES = 'image/png,image/jpeg';

type Tool = 'select' | 'draw';
type Tab = 'map' | 'grid' | 'areas' | 'tokens' | 'look';

/** The words that say how the keyboard works the map. */
const KEYS_ID = 'editor-map-keys';

interface Shown {
  grid: GmMap['grid'];
  columns: number;
  rows: number;
}

const sameShown = (a: Shown, b: Shown) =>
  a.columns === b.columns &&
  a.rows === b.rows &&
  a.grid.enabled === b.grid.enabled &&
  a.grid.cellSize === b.grid.cellSize &&
  a.grid.offsetX === b.grid.offsetX &&
  a.grid.offsetY === b.grid.offsetY;

/** A file input that does something with the file as soon as it is chosen, and is ready for the next one. */
function FilePicker({
  label,
  disabled,
  onFile,
}: {
  label: string;
  disabled: boolean;
  onFile(file: File): void;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type="file"
        accept={IMAGE_TYPES}
        disabled={disabled}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) onFile(file);
        }}
      />
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  disabled,
  numeric = false,
}: {
  label: string;
  value: string;
  onChange(value: string): void;
  disabled?: boolean;
  numeric?: boolean;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        value={value}
        inputMode={numeric ? 'numeric' : undefined}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}

/**
 * One map, full size (DESIGN_SYSTEM §9.3.1): the GM's map with a floating bar of tools over its top left and an
 * inspector of tabs at its right. Players' view is the map as the table would get it.
 */
export function MapEditor({
  map,
  onTable,
  onBack,
  tokens,
  api,
  busy,
  act,
  createMapView,
  hiddenNew,
  onHiddenNew,
}: MapEditorProps) {
  const { t } = useTranslation(['maps', 'errors']);
  const stage = useRef<MapStageHandle>(null);

  const [name, setName] = useState(map.name);
  const [caption, setCaption] = useState(map.caption);
  const [draft, setDraft] = useState<GridDraft>(() => draftOf(map.grid));
  const [showGrid, setShowGrid] = useState(true);
  const [tool, setTool] = useState<Tool>('select');
  const [tab, setTab] = useState<Tab>('areas');
  /** The area or room chosen, on the map or in the list. */
  const [chosen, setChosen] = useState<string | null>(null);
  const [playersView, setPlayersView] = useState(false);
  /** How many copies were typed for each token in the Tokens tab. */
  const [counts, setCounts] = useState<Record<string, string>>({});
  // A drawn map is drawn by the campaign's pack: it has no picture to replace, no player version and no areas to
  // draw on it (ADR-032). Its rooms, overlays and display options have their own places.
  const isDrawn = map.source === 'DRAWING';
  const drawing = tool === 'draw' && !isDrawn;

  // The grid being typed is shown on the map at once. While the numbers make no sense the map keeps showing
  // the last grid that did, and the reason is written under the fields.
  const read = readDraft(draft, map, map.grid);
  const [shown, setShown] = useState<Shown>({
    grid: map.grid,
    columns: map.columns,
    rows: map.rows,
  });
  if (read.ok && !sameShown(shown, read)) {
    setShown({ grid: read.grid, columns: read.columns, rows: read.rows });
  }
  const gridProblem = read.ok
    ? null
    : (translateError(t, 'BUSINESS_RULE_VIOLATION', read.details).fields.grid ?? null);

  const model = useMemo<MapModel>(
    () =>
      sessionMapModel(
        { ...map, grid: shown.grid, columns: shown.columns, rows: shown.rows },
        tokens ?? null,
        playersView,
      ),
    [map, shown, tokens, playersView],
  );

  /**
   * A finger on the map chooses on lift, before the browser takes the focus off a field. Leaving it first saves a
   * name still being typed, whose field is about to give way to the next area's.
   */
  const leaveField = () => {
    // Only a field: the map keeps the keyboard when Enter on it chooses a room.
    const active = document.activeElement;
    if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) active.blur();
  };
  const choose = (id: string) => {
    leaveField();
    setChosen(id);
    setTab('areas');
  };
  const drawn = (rect: CellRect) => {
    // One drag makes one area, chosen at once so it can be named.
    leaveField();
    setTool('select');
    setTab('areas');
    void act(async () =>
      setChosen(
        await api.createArea(map.id, {
          name: t('maps:areas.default', { n: map.areas.length + 1 }),
          ...rect,
          hidden: true,
        }),
      ),
    );
  };

  // While a typed grid is not applied the stage draws squares the server does not have: no token goes on them.
  const unapplied = !sameShown(shown, { grid: map.grid, columns: map.columns, rows: map.rows });
  /** The map tokens are dropped on: one that can be drawn, with the squares it has saved. */
  const droppable = map.error || unapplied ? null : map;
  const hands = useGmMapHand({
    map: droppable,
    model,
    tokens,
    stage,
    api,
    act,
    onSquare: (square) => {
      const room = roomOn(map, square);
      if (room) choose(room.id);
    },
    // A player character is placed during play: here it can be moved, never taken off.
    canTakeOff: (instanceId) => {
      const instance = tokens?.instances.find((i) => i.id === instanceId);
      return !tokens?.definitions.find((d) => d.id === instance?.definitionId)?.characterId;
    },
  });
  const { hand, takeFromMap } = hands;

  const identityChanged = name.trim() !== map.name || caption !== map.caption;
  const nameId = useId();
  const captionId = useId();

  const gridSection = (
    <section aria-labelledby="grid-title" className="flex flex-col gap-3">
      <h3 id="grid-title" className="text-lg font-semibold">
        {t('maps:grid.title')}
      </h3>
      <p className="text-sm text-foreground-secondary">{t('maps:grid.hint')}</p>
      <Check label={t('maps:grid.show')} checked={showGrid} onChange={setShowGrid} />
      <Check
        label={t('maps:grid.enabled')}
        checked={draft.enabled}
        disabled={busy}
        onChange={(enabled) => setDraft({ ...draft, enabled })}
      />
      <Field
        numeric
        label={t('maps:grid.cellSize')}
        value={draft.cellSize}
        disabled={busy}
        onChange={(cellSize) => setDraft({ ...draft, cellSize })}
      />
      <Field
        numeric
        label={t('maps:grid.offsetX')}
        value={draft.offsetX}
        disabled={busy}
        onChange={(offsetX) => setDraft({ ...draft, offsetX })}
      />
      <Field
        numeric
        label={t('maps:grid.offsetY')}
        value={draft.offsetY}
        disabled={busy}
        onChange={(offsetY) => setDraft({ ...draft, offsetY })}
      />
      {gridProblem ? (
        <p role="alert" className="text-sm text-destructive">
          {gridProblem}
        </p>
      ) : (
        <p className="text-sm text-foreground-secondary">
          {t('maps:grid.squares', { columns: shown.columns, rows: shown.rows })}
        </p>
      )}
      <p className="text-xs text-foreground-secondary">{t('maps:grid.clipNote')}</p>
      <div className="flex flex-wrap gap-2">
        <Button
          size="touch"
          disabled={busy || !read.ok || !read.changed}
          onClick={() => read.ok && void act(() => api.patchMap(map.id, { grid: read.grid }))}
        >
          {t('maps:grid.apply')}
        </Button>
        <Button size="touch" variant="outline" onClick={() => setDraft(draftOf(map.grid))}>
          {t('maps:grid.reset')}
        </Button>
      </div>
    </section>
  );

  const roomsTitle = isDrawn ? t('maps:tabs.rooms') : t('maps:tabs.areas');
  const panel = 'min-h-0 flex-1 overflow-y-auto p-4';

  return (
    <div className="flex min-h-0 flex-1 gap-3 p-3" data-testid="map-editor">
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <div
          role="group"
          aria-label={t('maps:editor.tools')}
          className="flex flex-wrap items-center gap-1 self-start rounded-xl border border-border bg-card p-1 shadow-lg"
        >
          <Button size="touch" variant="ghost" onClick={onBack}>
            <ArrowLeft className="size-4" aria-hidden="true" />
            {t('maps:editor.back')}
          </Button>
          <h2 className="min-w-0 break-words px-2 font-semibold">{map.name}</h2>
          {onTable && <Badge variant="success">{t('maps:map.onTable')}</Badge>}
          <Button
            size="touch"
            variant={drawing ? 'ghost' : 'secondary'}
            aria-pressed={!drawing}
            onClick={() => setTool('select')}
          >
            {t('maps:editor.select')}
          </Button>
          {!isDrawn && (
            <Button
              size="touch"
              variant={drawing ? 'secondary' : 'ghost'}
              aria-pressed={drawing}
              onClick={() => {
                // Nobody draws on the players' picture: what is drawn there would be blank at once.
                setPlayersView(false);
                setTool('draw');
              }}
            >
              {t('maps:areas.draw')}
            </Button>
          )}
          <Button
            size="touch"
            variant={playersView ? 'secondary' : 'ghost'}
            aria-pressed={playersView}
            onClick={() => {
              setTool('select');
              setPlayersView(!playersView);
            }}
          >
            {t('maps:editor.playersView')}
          </Button>
          <Button
            size="touch"
            variant="ghost"
            aria-label={t('maps:editor.fit')}
            onClick={() => stage.current?.fit()}
          >
            <Maximize className="size-4" aria-hidden="true" />
          </Button>
        </div>
        <div
          className="relative min-h-0 flex-1 overflow-hidden rounded-lg border border-border focus-visible:outline-2 focus-visible:outline-ring"
          // The keyboard's way to what a pointer does with the tokens: its keys go to the cursor, not to the page.
          {...(droppable && {
            ...hand.mapProps,
            tabIndex: 0,
            role: 'application',
            'aria-label': t('maps:session.keyboard'),
            'aria-describedby': KEYS_ID,
          })}
        >
          {map.error ? (
            // The GM sees what is wrong, in words; the table sees only "map not available" (ADR-032).
            <p role="alert" className="grid size-full place-items-center p-8 text-center text-sm">
              {translateError(t, map.error).message}
            </p>
          ) : (
            <>
              <MapStage
                mode="gm"
                map={model}
                ref={stage}
                label={t('table:map.label')}
                loadingText={t('maps:editor.loading')}
                errorText={t('maps:editor.error')}
                showGrid={showGrid}
                drawing={drawing}
                selectedAreaId={chosen}
                onAreaDrawn={drawn}
                onAreaTap={choose}
                spot={hand.spot}
                liftedTokenId={hand.liftedTokenId}
                onTokenLift={(id, pointer) => {
                  const held = droppable && takeFromMap(id);
                  if (!held) return;
                  leaveField();
                  setTab('tokens');
                  hand.lift(held, pointer);
                }}
                create={createMapView}
              />
              <p className="pointer-events-none absolute bottom-2 left-1/2 w-max max-w-full -translate-x-1/2 rounded-lg bg-card px-3 py-1 text-center text-sm text-foreground-secondary">
                {drawing ? t('maps:areas.drawing') : t('maps:editor.hint')}
              </p>
            </>
          )}
          <MapHandOverlay
            hands={hands}
            keysId={KEYS_ID}
            keys={t('maps:editor.keys')}
            topClass="top-4"
          />
        </div>
      </div>

      <aside
        aria-label={t('maps:editor.inspector')}
        className="flex w-80 shrink-0 flex-col overflow-hidden rounded-xl border border-border bg-card shadow-lg"
      >
        <Tabs
          value={tab}
          onValueChange={(value) => setTab(value as Tab)}
          className="flex min-h-0 flex-1 flex-col"
        >
          <TabsList className="m-1 shrink-0 auto-cols-auto">
            <TabsTrigger value="map">{t('maps:tabs.map')}</TabsTrigger>
            {/* A drawn map has no Grid tab: its calibration is with the rest of how it is displayed. */}
            {!isDrawn && (
              <TabsTrigger value="grid">
                {t('maps:tabs.grid')}
                {needsCalibration(map) && (
                  <>
                    <span className="size-2 rounded-full bg-warning" aria-hidden="true" />
                    <span className="sr-only">{t('maps:card.calibrate')}</span>
                  </>
                )}
              </TabsTrigger>
            )}
            <TabsTrigger value="areas">{roomsTitle}</TabsTrigger>
            <TabsTrigger value="tokens">{t('maps:tabs.tokens')}</TabsTrigger>
            <TabsTrigger value="look">
              {isDrawn ? t('maps:tabs.display') : t('maps:tabs.players')}
            </TabsTrigger>
          </TabsList>

          <TabsContent value="map" className={panel}>
            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-1">
                <Label htmlFor={nameId}>{t('maps:editor.nameLabel')}</Label>
                <Input
                  id={nameId}
                  value={name}
                  disabled={busy}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor={captionId}>{t('maps:editor.captionLabel')}</Label>
                <Input
                  id={captionId}
                  value={caption}
                  disabled={busy}
                  onChange={(e) => setCaption(e.target.value)}
                />
                <p className="text-xs text-foreground-secondary">{t('maps:map.captionHint')}</p>
              </div>
              <Button
                size="touch"
                disabled={busy || !identityChanged || name.trim() === ''}
                onClick={() => void act(() => api.patchMap(map.id, { name: name.trim(), caption }))}
              >
                {t('maps:editor.save')}
              </Button>
              <Button
                size="touch"
                variant="secondary"
                disabled={busy}
                onClick={() => void act(() => api.showMap(onTable ? null : map.id))}
              >
                {onTable ? t('maps:table.clear') : t('maps:map.show')}
              </Button>
              <p className="text-sm text-foreground-secondary">
                {t('maps:editor.size', { width: map.width, height: map.height })}
              </p>
              {!isDrawn && (
                <FilePicker
                  label={t('maps:editor.replace')}
                  disabled={busy}
                  onFile={(file) => void act(() => api.replaceImage(map.id, file))}
                />
              )}
              <ConfirmButton
                label={t('maps:map.delete')}
                question={t('maps:map.confirmDelete', { name: map.name })}
                disabled={busy}
                onConfirm={() => void act(() => api.deleteMap(map.id))}
              />
            </div>
          </TabsContent>

          {!isDrawn && (
            <TabsContent value="grid" className={panel}>
              {gridSection}
            </TabsContent>
          )}

          <TabsContent value="tokens" className={panel}>
            <MapTokensPanel
              tokens={tokens}
              map={map}
              unapplied={unapplied}
              api={api}
              busy={busy}
              act={act}
              hiddenNew={hiddenNew}
              onHiddenNew={onHiddenNew}
              counts={counts}
              onCount={(id, typed) => setCounts({ ...counts, [id]: typed })}
              onLift={hand.lift}
              onPickUp={hand.pickUp}
            />
          </TabsContent>

          <TabsContent value="areas" className={panel}>
            <RoomsPanel
              map={map}
              title={roomsTitle}
              chosen={chosen}
              onChoose={setChosen}
              api={api}
              busy={busy}
              act={act}
            />
          </TabsContent>

          <TabsContent value="look" className={panel}>
            {isDrawn ? (
              <div className="flex flex-col gap-6">
                {map.drawn && (
                  <DrawnDisplay map={map} drawn={map.drawn} api={api} busy={busy} act={act} />
                )}
                {gridSection}
              </div>
            ) : (
              <section aria-labelledby="player-title" className="flex flex-col gap-3">
                <h3 id="player-title" className="text-lg font-semibold">
                  {t('maps:player.title')}
                </h3>
                <p className="text-sm text-foreground-secondary">{t('maps:player.explain')}</p>
                {map.hasPlayerVersion ? (
                  <p className="text-sm">{t('maps:player.present')}</p>
                ) : (
                  <p role="note" className="rounded-md border border-warning p-3 text-sm">
                    {t('maps:player.missing')}
                  </p>
                )}
                {map.large && (
                  <p role="note" className="rounded-md border border-warning p-3 text-sm">
                    {t('maps:player.large')}
                  </p>
                )}
                <FilePicker
                  label={t('maps:player.upload')}
                  disabled={busy}
                  onFile={(file) => void act(() => api.setPlayerImage(map.id, file))}
                />
                {map.hasPlayerVersion && (
                  <ConfirmButton
                    label={t('maps:player.remove')}
                    question={t('maps:player.confirmRemove')}
                    disabled={busy}
                    onConfirm={() => void act(() => api.removePlayerImage(map.id))}
                  />
                )}
              </section>
            )}
          </TabsContent>
        </Tabs>
      </aside>
    </div>
  );
}

interface Room {
  id: string;
  name: string;
  hidden: boolean;
  /** Only an area drawn on a picture has a size to say. */
  size?: { width: number; height: number };
}

interface Actions {
  api: Api;
  busy: boolean;
  act(action: () => Promise<unknown>): Promise<void>;
}

/**
 * The areas drawn on a picture, or a drawing's own rooms: choose one here or on the map, then say whether it is
 * hidden at start; an area can also be named and deleted.
 */
function RoomsPanel({
  map,
  title,
  chosen,
  onChoose,
  api,
  busy,
  act,
}: Actions & {
  map: GmMap;
  title: string;
  chosen: string | null;
  onChoose(id: string): void;
}) {
  const { t } = useTranslation('maps');
  const isDrawn = map.source === 'DRAWING';
  const rooms: Room[] = isDrawn
    ? (map.drawn?.rooms ?? []).map((room) => ({
        id: room.id,
        name: room.label,
        hidden: !room.revealed,
      }))
    : map.areas.map((area) => ({
        id: area.id,
        name: area.name,
        hidden: area.hidden,
        size: { width: area.width, height: area.height },
      }));
  const room = rooms.find((candidate) => candidate.id === chosen);

  return (
    <section aria-labelledby="rooms-title" className="flex flex-col gap-3">
      <h3 id="rooms-title" className="text-lg font-semibold">
        {title}
      </h3>
      <p className="text-sm text-foreground-secondary">
        {isDrawn ? t('drawn.roomsHint') : t('areas.hint')}
      </p>
      {rooms.length === 0 ? (
        <p className="text-sm text-foreground-secondary">
          {isDrawn ? t('drawn.noRooms') : t('areas.empty')}
        </p>
      ) : (
        <>
          {room ? (
            <div
              // By area only: a saved name must not rebuild the card, or a tap under way on it is lost.
              key={room.id}
              role="group"
              aria-label={isDrawn ? t('areas.chosenRoom') : t('areas.chosen')}
              className="flex flex-col gap-2 rounded-lg border border-primary p-3"
            >
              {isDrawn ? (
                <p className="break-words font-semibold">{room.name}</p>
              ) : (
                // A name saved, here or elsewhere, starts the field again with it.
                <AreaName
                  key={`${room.id}:${room.name}`}
                  area={room}
                  api={api}
                  busy={busy}
                  act={act}
                />
              )}
              <Check
                label={t('areas.hiddenAtStart')}
                checked={room.hidden}
                disabled={busy}
                onChange={(hidden) =>
                  void act(() =>
                    isDrawn
                      ? api.patchDrawn(map.id, { revealed: { [room.id]: !hidden } })
                      : api.patchArea(room.id, { hidden }),
                  )
                }
              />
              {!isDrawn && (
                <ConfirmButton
                  label={t('areas.delete')}
                  question={t('areas.confirmDelete', { name: room.name })}
                  disabled={busy}
                  onConfirm={() => void act(() => api.deleteArea(room.id))}
                />
              )}
            </div>
          ) : (
            <p className="text-sm text-foreground-secondary">
              {isDrawn ? t('drawn.chooseRoom') : t('areas.choose')}
            </p>
          )}
          <ul className="flex flex-col gap-1">
            {rooms.map((entry) => (
              <li key={entry.id}>
                <Button
                  size="touch"
                  variant={entry.id === chosen ? 'secondary' : 'ghost'}
                  aria-pressed={entry.id === chosen}
                  className="h-auto w-full justify-start whitespace-normal px-2 py-2 text-left text-sm"
                  onClick={() => onChoose(entry.id)}
                >
                  <span className="min-w-0 flex-1 break-words">{entry.name}</span>
                  {entry.size && (
                    <span className="text-xs text-foreground-secondary">
                      {t('areas.squares', entry.size)}
                    </span>
                  )}
                  <Badge variant={entry.hidden ? 'warning' : 'success'}>
                    {entry.hidden ? t('areas.hidden') : t('areas.revealed')}
                  </Badge>
                </Button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

/** An area's name, saved when the typing is over and only if it changed. */
function AreaName({ area, api, busy, act }: Actions & { area: Room }) {
  const { t } = useTranslation('maps');
  const [name, setName] = useState(area.name);
  // What was last sent: Enter saves, and the blur that may follow it must not send the same name again.
  const sent = useRef<string | null>(null);
  const commit = () => {
    const next = name.trim();
    if (!next || next === area.name) return setName(area.name);
    if (next === sent.current) return;
    sent.current = next;
    // Not through `act`, which holds up the console while it runs: the tap that ended the typing would land on a
    // control just switched off. A refusal still goes to the usual banner.
    api.patchArea(area.id, { name: next }).catch((failure: unknown) => {
      sent.current = null;
      setName(area.name);
      void act(() => Promise.reject(failure));
    });
  };
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        commit();
      }}
    >
      <Input
        aria-label={t('areas.name')}
        value={name}
        disabled={busy}
        onChange={(event) => setName(event.target.value)}
        onBlur={commit}
      />
    </form>
  );
}

/** A drawn map's overlays and display options (ADR-032). */
function DrawnDisplay({ map, drawn, api, busy, act }: Actions & { map: GmMap; drawn: GmDrawn }) {
  const { t } = useTranslation('maps');
  return (
    <>
      <section aria-labelledby="overlays-title" className="flex flex-col gap-3">
        <h3 id="overlays-title" className="text-lg font-semibold">
          {t('overlays.title')}
        </h3>
        <p className="text-sm text-foreground-secondary">{t('overlays.hint')}</p>
        {drawn.overlays.length === 0 ? (
          <p className="text-sm text-foreground-secondary">{t('drawn.noRooms')}</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {drawn.overlays.map((overlay) => (
              <li key={overlay.id} className="flex flex-wrap items-center gap-2">
                <span className="min-w-0 flex-1">{overlay.label}</span>
                <Badge variant={overlay.on ? 'success' : 'secondary'}>
                  {overlay.on ? t('overlays.on') : t('overlays.off')}
                </Badge>
                <Button
                  size="touch"
                  variant="outline"
                  disabled={busy}
                  onClick={() =>
                    void act(() =>
                      api.patchDrawn(map.id, { overlays: { [overlay.id]: !overlay.on } }),
                    )
                  }
                >
                  {overlay.on ? t('overlays.switchOff') : t('overlays.switchOn')}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="options-title" className="flex flex-col gap-3">
        <h3 id="options-title" className="text-lg font-semibold">
          {t('options.title')}
        </h3>
        <p className="text-sm text-foreground-secondary">{t('options.hint')}</p>
        {(
          [
            ['grid', t('options.grid')],
            ['coords', t('options.coords')],
            ['lights', t('options.lights')],
          ] as const
        ).map(([option, label]) => (
          <Check
            key={option}
            label={label}
            checked={drawn.options[option]}
            disabled={busy}
            onChange={(on) => void act(() => api.patchDrawn(map.id, { options: { [option]: on } }))}
          />
        ))}
      </section>
    </>
  );
}
