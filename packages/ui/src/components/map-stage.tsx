import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import {
  createMapView,
  type Cell,
  type CellRect,
  type LiftPointer,
  type MapModel,
  type MapView,
  type MapViewState,
} from '@innboard/map-engine';
import { cn } from '../lib/utils.js';

export interface MapStageHandle {
  /** Shows the whole map again. */
  fit(): void;
  /** Centres and zooms on the token marked `own`. */
  findOwn(): void;
  /** The square under a point of the window; `null` where that is not the map, `undefined` while it cannot tell. */
  squareAt(point: { x: number; y: number }): Cell | null | undefined;
  /** Shows a token the page moved on its new square, until the map agrees or `outcome` says no. */
  holdMove(id: string, square: Cell, outcome: Promise<boolean | void>): void;
}

export interface MapStageProps {
  /** `gm` draws areas and may draw new ones; `table` draws only what a player may see. */
  mode: 'gm' | 'table';
  map: MapModel | null;
  /** Names the region for people using a screen reader. Always translated by the page. */
  label: string;
  showGrid?: boolean;
  drawing?: boolean;
  /** Nobody pans or zooms: the whole map is always fitted (a TV). */
  fixed?: boolean;
  /** Changes to the map are seen happening, unless the system asks for reduced motion. */
  animate?: boolean;
  /** While a token is dragged, the square it will land on is highlighted. */
  showLanding?: boolean;
  selectedAreaId?: string | null;
  /** A square to highlight. */
  spot?: Cell | null;
  /** A token the page holds, drawn faint on its square. */
  liftedTokenId?: string | null;
  loadingText?: string;
  errorText?: string;
  onAreaDrawn?(rect: CellRect): void;
  /** A token was dropped on a square. Return `false` (or a promise of it) when the move was refused. */
  onTokenMove?(id: string, column: number, row: number): void | boolean | Promise<boolean | void>;
  /**
   * A pointer went down on a movable token, and the page takes the drag from there (instead of `onTokenMove`).
   * Whether it was given when the view was made decides which of the two the view does.
   */
  onTokenLift?(id: string, pointer: LiftPointer): void;
  onStateChange?(state: MapViewState): void;
  /** One of the map's tap targets (an area) was clicked or tapped. */
  onAreaTap?(id: string): void;
  ref?: Ref<MapStageHandle>;
  className?: string;
  /** For tests: the map view needs WebGL, which a test browser may not have. */
  create?: typeof createMapView;
}

/**
 * The PixiJS map inside a React page (DESIGN_SYSTEM §16). It owns the lifetime of the view: one is created
 * when the stage appears (or its mode changes) and always removed, even if it finished starting after the
 * stage was gone, so no WebGL context is leaked. Everything else is given to the live view as it changes.
 */
export function MapStage({
  mode,
  map,
  label,
  showGrid = true,
  drawing = false,
  fixed = false,
  animate = false,
  showLanding = false,
  selectedAreaId = null,
  spot = null,
  liftedTokenId = null,
  loadingText,
  errorText,
  onAreaDrawn,
  onTokenMove,
  onTokenLift,
  onStateChange,
  onAreaTap,
  ref,
  className,
  create = createMapView,
}: MapStageProps) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<MapView | null>(null);
  const [state, setState] = useState<MapViewState>('empty');
  // Why the view could not start, kept on the page for whoever has to find out (a developer, a bug report).
  const [failure, setFailure] = useState<string | null>(null);

  // What the view should be showing, kept where the effects below can always read the latest of it.
  const current = {
    map,
    showGrid,
    drawing,
    selectedAreaId,
    spot,
    liftedTokenId,
    onAreaDrawn,
    onTokenMove,
    onTokenLift,
    onStateChange,
    onAreaTap,
  };
  const latest = useRef(current);
  // Declared first, so every effect below sees the props of this render.
  useEffect(() => {
    latest.current = current;
  });

  useImperativeHandle(
    ref,
    () => ({
      fit: () => view.current?.fit(),
      findOwn: () => view.current?.findOwn(),
      squareAt: (point) => view.current?.squareAt(point),
      holdMove: (id, square, outcome) => view.current?.holdMove(id, square, outcome),
    }),
    [],
  );

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    let gone = false;
    let started: MapView | null = null;

    create(element, {
      mode,
      fixed,
      animate,
      showLanding,
      showGrid: latest.current.showGrid,
      onAreaDrawn: (rect) => latest.current.onAreaDrawn?.(rect),
      onTokenMove: (id, column, row) => latest.current.onTokenMove?.(id, column, row),
      ...(latest.current.onTokenLift
        ? { onTokenLift: (id, pointer) => latest.current.onTokenLift?.(id, pointer) }
        : {}),
      onAreaTap: (id) => latest.current.onAreaTap?.(id),
      onStateChange: (next) => {
        if (gone) return;
        setState(next);
        latest.current.onStateChange?.(next);
      },
    }).then(
      (created) => {
        if (gone) {
          created.destroy();
          return;
        }
        started = created;
        view.current = created;
        const wanted = latest.current;
        created.setShowGrid(wanted.showGrid);
        created.setDrawing(wanted.drawing);
        created.setSelectedArea(wanted.selectedAreaId);
        created.setSpot(wanted.spot);
        created.setLiftedToken(wanted.liftedTokenId);
        created.setMap(wanted.map);
      },
      (reason: unknown) => {
        if (gone) return;
        setFailure(reason instanceof Error ? reason.message : String(reason));
        setState('error');
      },
    );

    return () => {
      gone = true;
      view.current = null;
      started?.destroy();
    };
  }, [mode, fixed, animate, showLanding, create]);

  useEffect(() => void view.current?.setMap(map), [map]);
  useEffect(() => void view.current?.setShowGrid(showGrid), [showGrid]);
  useEffect(() => void view.current?.setDrawing(drawing), [drawing]);
  useEffect(() => void view.current?.setSelectedArea(selectedAreaId), [selectedAreaId]);
  useEffect(() => void view.current?.setLiftedToken(liftedTokenId), [liftedTokenId]);
  // By its square, not by the object: a page may make a new one at every render.
  const column = spot?.column ?? null;
  const row = spot?.row ?? null;
  useEffect(() => {
    view.current?.setSpot(column === null || row === null ? null : { column, row });
  }, [column, row]);

  return (
    <div
      role="region"
      aria-label={label}
      data-map-error={failure ?? undefined}
      className={cn('relative size-full overflow-hidden bg-background', className)}
    >
      <div ref={host} className="absolute inset-0" data-testid="map-host" />
      {state === 'loading' && loadingText && (
        <p className="pointer-events-none absolute inset-x-0 top-4 text-center text-sm text-foreground-secondary">
          {loadingText}
        </p>
      )}
      {state === 'error' && errorText && (
        <p role="alert" className="absolute inset-x-0 top-4 text-center text-sm text-destructive">
          {errorText}
        </p>
      )}
    </div>
  );
}
