// The GM console runs under a Content-Security-Policy with no eval (apps/desktop/vite.config.ts). Pixi builds
// its shader code with `new Function` unless this module is loaded: without it the map never starts there.
import 'pixi.js/unsafe-eval';
import { Application, Container, Graphics, Sprite, Text, Texture } from 'pixi.js';
import {
  panBy,
  zoomAt,
  type Cell,
  type GridConfig,
  type Point,
  type Viewport,
  screenToWorld,
} from './coordinates.js';
import {
  changesOnMap,
  easeOut,
  FADE_MS,
  GLIDE_MS,
  pointBetween,
  progress,
  type Scene,
} from './motion.js';
import { emptyLayer } from './layers.js';
import { dashArcs, dropCell, nameSpot, squareAt, tokenAt, tokenCircle } from './token-math.js';
import {
  cellRectToWorld,
  constrainViewport,
  dragToCellRect,
  fitViewport,
  focusViewport,
  gridLines,
  isStillATap,
  pinchViewport,
  rectAt,
  stripeLines,
  wheelFactor,
  type CellRect,
  type Rect,
} from './view-math.js';

/** A piece on the map. The page decides which may be moved; the server decides which actually can. */
export interface TokenModel {
  id: string;
  label: string;
  glyph: string;
  /** `#rrggbb`. */
  color: string;
  /** Written under the disc, outlined so that it reads on any floor. A token without one shows its glyph only. */
  name?: string;
  column: number;
  row: number;
  /** A phone's own token is ringed so its player can find it. */
  own?: boolean;
  /** The GM sees hidden tokens faint with a dashed ring; the table never receives them at all. */
  hidden?: boolean;
  /** May a finger or the mouse pick this one up? */
  movable?: boolean;
}

/** What the view needs to draw a map. The server decides what a viewer may have; this only draws it. */
export interface MapModel {
  /** Tells one map from another, so that only a change on the same map is animated. */
  id?: string;
  imageUrl: string;
  width: number;
  height: number;
  grid: { enabled: boolean; cellSize: number; offsetX: number; offsetY: number };
  columns: number;
  rows: number;
  /** The table: anonymous rectangles that hide what is not revealed yet. They are opaque. */
  covers?: readonly CellRect[];
  /** The GM: every area, with its name, shown as an outline (and dimmed while still hidden). */
  areas?: ReadonlyArray<CellRect & { id: string; name: string; hidden: boolean }>;
  /** The tokens on this map, in drawing order. */
  tokens?: readonly TokenModel[];
  /** The GM: places that answer a tap, in world units, such as the rooms to reveal. Never drawn. */
  tapTargets?: ReadonlyArray<Rect & { id: string }>;
}

export type MapViewState = 'empty' | 'loading' | 'ready' | 'error';

/** The finger, pen or mouse that went down on a token, and where it is in the window. */
export interface LiftPointer {
  pointerId: number;
  clientX: number;
  clientY: number;
}

/** A token on screen: its disc with the glyph, and its name apart, above every disc. */
interface DrawnToken {
  disc: Container;
  radius: number;
  name: Text | null;
}

export interface MapViewOptions {
  /** `gm` draws areas and may draw new ones; `table` draws covers only. */
  mode: 'gm' | 'table';
  showGrid?: boolean;
  /** Nobody pans or zooms: the whole map is always fitted (a TV). */
  fixed?: boolean;
  /**
   * Changes to the same map are seen happening: a moved token glides to its square and what is revealed fades in.
   * A system that asks for reduced motion gets them at once.
   */
  animate?: boolean;
  /** While a token is dragged with `onTokenMove`, the square it will land on is highlighted (the tablet). */
  showLanding?: boolean;
  onAreaDrawn?(rect: CellRect): void;
  /**
   * A token was dropped on another square. The token stays where it was dropped until the server's picture
   * arrives. Return `false` (or a promise of it) when the move was refused and the token must go back.
   */
  onTokenMove?(id: string, column: number, row: number): void | boolean | Promise<boolean | void>;
  /**
   * A pointer went down on a movable token. With this, the page takes the drag from there, so that the token can be
   * let go anywhere in the window (the GM console): the view neither moves it nor pans for that pointer, and
   * `onTokenMove` is not called.
   */
  onTokenLift?(id: string, pointer: LiftPointer): void;
  onStateChange?(state: MapViewState): void;
  /**
   * One of the map's `tapTargets` was clicked or tapped. A drag that starts on it moves the map instead, and a
   * token on it is picked up instead.
   */
  onAreaTap?(id: string): void;
}

export interface MapView {
  setMap(model: MapModel | null): void;
  setShowGrid(show: boolean): void;
  /** While on, one finger or the mouse draws a rectangle of squares instead of moving the map (GM only). */
  setDrawing(on: boolean): void;
  setSelectedArea(id: string | null): void;
  /** Highlights a square: where a token in the page's hand would go. */
  setSpot(square: Cell | null): void;
  /** The token the page holds, drawn faint on its square until it is let go. */
  setLiftedToken(id: string | null): void;
  /**
   * The square under a point of the window; `null` when that is not the map (off the grid, or with something else of
   * the page lying over it); `undefined` when the view cannot tell yet, so that nothing is taken for "off the map".
   */
  squareAt(point: Point): Cell | null | undefined;
  /**
   * A token the page moved is shown on its new square until the server's picture agrees, or `outcome` says no.
   */
  holdMove(id: string, square: Cell, outcome: Promise<boolean | void>): void;
  /** Shows the whole map again. */
  fit(): void;
  /** Centres and zooms on the token marked `own`; nothing happens when the map has none. */
  findOwn(): void;
  readonly state: MapViewState;
  destroy(): void;
}

/** How much of a token in the page's hand still shows on the square it was lifted from. */
const LIFTED_ALPHA = 0.35;
/** Screen pixels left around the whole map. */
const FIT_PADDING = 8;
/** A move nobody answered for this long goes back to where the server says the token is. */
const PENDING_MOVE_MS = 5000;

function colorOf(hex: string): number {
  const value = /^#[0-9a-f]{6}$/i.test(hex) ? Number.parseInt(hex.slice(1), 16) : 0x8a8a8a;
  return value;
}

/** Safari fails on very large canvases: a high-density screen is drawn at most twice as sharp. */
const MAX_DENSITY = 2;
/** A name is drawn as sharp as it is shown, up to this many pixels for each of the map's own. */
const MAX_NAME_RESOLUTION = 4;

/**
 * The map's colours and face, read from the page's tokens (DESIGN_SYSTEM §16.6), so a theme or a design variant
 * reaches the canvas too. A token the page does not define comes out grey rather than failing.
 */
function paletteOf(element: HTMLElement) {
  const style = getComputedStyle(element);
  const token = (name: string) => style.getPropertyValue(name).trim();
  const color = (name: string) => colorOf(token(name));
  return {
    background: color('--background'),
    cover: color('--map-cover'),
    grid: color('--map-grid'),
    outline: color('--primary'),
    selected: color('--info'),
    spot: color('--glow'),
    ownRing: color('--primary'),
    letters: color('--map-letters'),
    lettersOutline: color('--map-letters-outline'),
    glyph: color('--map-glyph'),
    glyphOutline: color('--map-glyph-outline'),
    font: token('--font-body') || 'Georgia, serif',
  };
}
type Palette = ReturnType<typeof paletteOf>;

/**
 * Letters with an outline of the opposite tone, which read on any floor (names) or any disc (glyphs). One weight:
 * never a fake bold.
 */
function outlined(paint: Palette, fontSize: number, stroke: number, onDisc = false) {
  return {
    fontSize,
    fill: onDisc ? paint.glyph : paint.letters,
    stroke: {
      color: onDisc ? paint.glyphOutline : paint.lettersOutline,
      width: stroke,
      join: 'round' as const,
    },
    fontFamily: paint.font,
  };
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('The map image could not be loaded.'));
    image.src = url;
  });
}

/**
 * The map on screen: pan, zoom and pinch, the calibrated grid, covers over what is hidden (table) or
 * outlines of areas (GM). It draws on demand, not every frame, so a TV or a tablet stays cool.
 * Rendering needs a real browser (WebGL): it is verified end to end in WebKit, and the geometry it uses
 * is unit-tested in `view-math.ts`.
 */
export async function createMapView(host: HTMLElement, options: MapViewOptions): Promise<MapView> {
  let paint = paletteOf(host);
  const application = new Application();
  await application.init({
    background: paint.background,
    resizeTo: host,
    antialias: true,
    autoDensity: true,
    resolution: Math.min(window.devicePixelRatio || 1, MAX_DENSITY),
    preference: 'webgl',
    autoStart: false,
  });
  const canvas = application.canvas;
  canvas.style.display = 'block';
  canvas.style.touchAction = 'none';
  canvas.style.userSelect = 'none';
  host.appendChild(canvas);

  const world = new Container();
  const overlay = new Graphics();
  const draft = new Graphics();
  const labels = new Container();
  /** Covers on their way out: what was under them fades into view. */
  const veils = new Container();
  const tokenLayer = new Container();
  /** The highlighted square, above the tokens so that it shows on an occupied one too. */
  const spotLayer = new Graphics();
  application.stage.addChild(world);

  let model: MapModel | null = null;
  let sprite: Sprite | null = null;
  let viewport: Viewport = { zoom: 1, panX: 0, panY: 0 };
  let movedByUser = false;
  let showGrid = options.showGrid ?? true;
  let drawing = false;
  let selectedArea: string | null = null;
  let spot: Cell | null = null;
  /** Where the token being dragged would land, highlighted like the page's own square. */
  let landing: Cell | null = null;
  let lifted: string | null = null;
  let state: MapViewState = 'empty';
  let loadToken = 0;
  let destroyed = false;
  let frame = 0;
  /** Squares a token was dropped on, held until the server's picture shows it there (or says no). */
  const pendingMoves = new Map<string, { column: number; row: number; timer: number }>();
  /** The token under a finger or the mouse, and where it is in the world right now. */
  let dragging: { id: string; world: Point; from: { column: number; row: number } } | null = null;
  /** Each token's drawing, so that a glide can move it without drawing everything again. */
  const tokenNodes = new Map<string, DrawnToken>();
  /** The zoom the names were drawn for. */
  let namesZoom = 0;
  /** Tokens on their way to the square they are on now, from the point they started at. */
  const glides = new Map<string, { from: Point; startedAt: number }>();
  let fades: Array<{ startedAt: number; step(t: number): void; done(): void }> = [];
  // Counted on the page, a seam for the end-to-end tests: a canvas cannot be asked whether something moved.
  let glidesStarted = 0;
  let fadesStarted = 0;

  const setState = (next: MapViewState) => {
    state = next;
    host.dataset.mapState = next;
    options.onStateChange?.(next);
  };
  setState('empty');

  const size = () => ({ width: host.clientWidth, height: host.clientHeight });
  const gridConfig = (): GridConfig | null =>
    model
      ? { originX: model.grid.offsetX, originY: model.grid.offsetY, cellSize: model.grid.cellSize }
      : null;

  function invalidate() {
    if (destroyed || frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (destroyed) return;
      const moving = step(performance.now());
      application.render();
      if (moving) invalidate();
    });
  }

  // ---- motion: frames are asked for only while something is still moving -----------------------------------

  /** Asked at every change, so the system's setting counts as soon as it is switched. */
  const inMotion = () =>
    options.animate === true && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const scene = (): Scene | null =>
    model && { id: model.id, tokens: shownTokens(), covers: model.covers ?? [] };

  /** Where a token is right now on its way to `target`. */
  function gliding(id: string, target: Point, now: number): Point {
    const glide = glides.get(id);
    if (!glide) return target;
    return pointBetween(glide.from, target, easeOut(progress(glide.startedAt, GLIDE_MS, now)));
  }

  /** Moves every animation to `now`. Says whether any is still going. */
  function step(now: number): boolean {
    const grid = gridConfig();
    const targets = new Map(shownTokens().map((token) => [token.id, token]));
    for (const [id, glide] of glides) {
      const token = targets.get(id);
      const drawn = tokenNodes.get(id);
      if (grid && token && drawn && dragging?.id !== id)
        placeToken(drawn, gliding(id, tokenCircle(grid, token), now));
      if (!token || progress(glide.startedAt, GLIDE_MS, now) >= 1) glides.delete(id);
    }
    fades = fades.filter((fade) => {
      const t = progress(fade.startedAt, FADE_MS, now);
      fade.step(t);
      if (t < 1) return true;
      fade.done();
      return false;
    });
    const moving = glides.size > 0 || fades.length > 0;
    host.dataset.moving = String(moving);
    return moving;
  }

  function startFade(show: (t: number) => void, done: () => void) {
    show(0);
    fades.push({ startedAt: performance.now(), step: show, done });
    fadesStarted += 1;
    host.dataset.fades = String(fadesStarted);
    host.dataset.moving = 'true';
  }

  /** Ends every animation where it was going. */
  function settleMotion() {
    glides.clear();
    for (const fade of fades) fade.done();
    fades = [];
    host.dataset.moving = 'false';
  }

  /** Called with the new picture in place and the old tokens still drawn: they are where a glide starts. */
  function startChanges(before: Scene | null) {
    const after = scene();
    const grid = gridConfig();
    if (!inMotion() || !after || !grid) return;
    const changes = changesOnMap(before, after);
    const now = performance.now();
    for (const { id, from } of changes.moved) {
      const node = tokenNodes.get(id)?.disc;
      // From where it is drawn, so a token moved again while gliding does not jump.
      const start = node ? { x: node.position.x, y: node.position.y } : tokenCircle(grid, from);
      glides.set(id, { from: start, startedAt: now });
      glidesStarted += 1;
      host.dataset.glides = String(glidesStarted);
      host.dataset.moving = 'true';
    }
    for (const cover of changes.uncovered) {
      const rect = cellRectToWorld(grid, cover);
      const veil = new Graphics()
        .rect(rect.x, rect.y, rect.width, rect.height)
        .fill({ color: paint.cover, alpha: 1 });
      veils.addChild(veil);
      startFade(
        (t) => (veil.alpha = 1 - t),
        () => veil.destroy(),
      );
    }
  }

  /** The tokens as they are drawn: the model's, with any square a dropped token is waiting on. */
  function shownTokens(): TokenModel[] {
    return (model?.tokens ?? []).map((token) => {
      const waiting = pendingMoves.get(token.id);
      return waiting ? { ...token, column: waiting.column, row: waiting.row } : token;
    });
  }

  function drawTokens() {
    emptyLayer(tokenLayer);
    tokenNodes.clear();
    const grid = gridConfig();
    const tokens = shownTokens();
    host.dataset.tokenCount = String(tokens.length);
    // Seams for the end-to-end tests: a canvas cannot be asked which token is drawn faint.
    host.dataset.lifted = lifted ?? '';
    if (!model || !grid) return;
    const now = performance.now();
    // Names go above every disc, so a token on the square below never covers the name above it.
    const names: Text[] = [];
    namesZoom = viewport.zoom;
    for (const token of tokens) {
      const disc = tokenCircle(grid, token);
      const at = dragging?.id === token.id ? dragging.world : gliding(token.id, disc, now);
      const dim = token.hidden === true;
      const shape = new Graphics();
      shape.circle(0, 0, disc.radius).fill({ color: colorOf(token.color), alpha: dim ? 0.45 : 1 });
      const ring = {
        color: token.own ? paint.ownRing : 0xffffff,
        alpha: dim ? 0.6 : 0.95,
        width: Math.max(2, grid.cellSize * (token.own ? 0.09 : 0.04)),
      };
      // A hidden token is faint and its ring is dashed, so that it is not told apart by its shade alone.
      if (dim) {
        for (const [from, to] of dashArcs(12))
          shape
            .moveTo(Math.cos(from) * disc.radius, Math.sin(from) * disc.radius)
            .arc(0, 0, disc.radius, from, to)
            .stroke(ring);
      } else shape.circle(0, 0, disc.radius).stroke(ring);
      const glyph = new Text({
        text: token.glyph,
        style: outlined(
          paint,
          Math.max(8, grid.cellSize * 0.5),
          Math.max(1, grid.cellSize * 0.06),
          true,
        ),
      });
      glyph.anchor.set(0.5);
      const textAlpha = dim ? 0.6 : 1;
      glyph.alpha = textAlpha;
      const node = new Container();
      node.addChild(shape, glyph);
      const held = lifted === token.id;
      if (held) node.alpha = LIFTED_ALPHA;
      tokenLayer.addChild(node);
      const name = token.name ? drawName(token.name, grid.cellSize) : null;
      if (name) {
        name.alpha = held ? LIFTED_ALPHA : textAlpha;
        names.push(name);
      }
      const drawn = { disc: node, radius: disc.radius, name };
      placeToken(drawn, at);
      tokenNodes.set(token.id, drawn);
    }
    if (names.length > 0) tokenLayer.addChild(...names);
  }

  function drawName(name: string, cellSize: number): Text {
    const text = new Text({
      text: name,
      style: outlined(paint, Math.max(10, cellSize * 0.34), Math.max(2, cellSize * 0.08)),
      resolution: Math.min(
        Math.max(viewport.zoom * application.renderer.resolution, 1),
        MAX_NAME_RESOLUTION,
      ),
    });
    text.anchor.set(0.5, 0);
    return text;
  }

  /** Puts a token's disc at a point and its name where it belongs from there, also on the way of a glide. */
  function placeToken({ disc, radius, name }: DrawnToken, at: Point) {
    disc.position.set(at.x, at.y);
    if (!name || !model) return;
    const spot = nameSpot({ x: at.x, y: at.y, radius }, name, model);
    name.position.set(spot.x, spot.y);
  }

  function drawOverlay() {
    drawTokens();
    overlay.clear();
    for (const child of labels.removeChildren()) child.destroy();
    const grid = gridConfig();
    if (!model || !grid) return;

    // Covers hide what the GM has not revealed. Opaque: the player picture is already a different file, and
    // this is the second guard, so it must really hide.
    for (const cover of model.covers ?? []) {
      const rect = cellRectToWorld(grid, cover);
      overlay.rect(rect.x, rect.y, rect.width, rect.height).fill({ color: paint.cover, alpha: 1 });
    }

    if (showGrid && model.grid.enabled) {
      const lines = gridLines(grid, model.columns, model.rows);
      for (const x of lines.vertical) overlay.moveTo(x, lines.top).lineTo(x, lines.bottom);
      for (const y of lines.horizontal) overlay.moveTo(lines.left, y).lineTo(lines.right, y);
      overlay.stroke({ color: paint.grid, alpha: 0.35, width: 1, pixelLine: true });
    }

    const line = 2 / viewport.zoom;
    for (const area of model.areas ?? []) {
      const rect = cellRectToWorld(grid, area);
      const selected = area.id === selectedArea;
      if (area.hidden) {
        // Dimmed and striped: the GM sees what is under it, and sees at once that the players do not.
        overlay.rect(rect.x, rect.y, rect.width, rect.height).fill({ color: paint.cover, alpha: 0.55 });
        const gap = Math.max(grid.cellSize / 3, 12 / viewport.zoom);
        for (const { from, to } of stripeLines(rect, gap))
          overlay.moveTo(from.x, from.y).lineTo(to.x, to.y);
        // Stripes in the grid's ink (cream on night, ink on paper), so they stand out over the cover in both themes.
        overlay.stroke({ color: paint.grid, alpha: 0.5, width: line });
      }
      overlay.rect(rect.x, rect.y, rect.width, rect.height).stroke({
        color: selected ? paint.selected : paint.outline,
        alpha: area.hidden ? 1 : 0.7,
        width: selected ? line * 2 : line,
      });
      const label = new Text({
        text: area.name,
        style: outlined(paint, 14, 3),
      });
      label.position.set(rect.x + 4 / viewport.zoom, rect.y + 2 / viewport.zoom);
      label.scale.set(1 / viewport.zoom);
      labels.addChild(label);
    }
  }

  function drawSpot() {
    spotLayer.clear();
    const grid = gridConfig();
    const lit = landing ?? spot;
    host.dataset.spot = lit ? `${lit.column},${lit.row}` : '';
    if (!grid || !lit) return;
    const rect = cellRectToWorld(grid, { ...lit, width: 1, height: 1 });
    spotLayer
      .rect(rect.x, rect.y, rect.width, rect.height)
      .fill({ color: paint.spot, alpha: 0.25 })
      .stroke({ color: paint.spot, width: 3 / viewport.zoom });
  }

  function apply() {
    const constrained = model ? constrainViewport(viewport, model, size()) : viewport;
    viewport = constrained;
    world.position.set(viewport.panX, viewport.panY);
    world.scale.set(viewport.zoom);
    // A seam for the end-to-end tests, which need to know where a square is on screen to drag a token.
    host.dataset.viewport = JSON.stringify(viewport);
    // Outlines and labels keep their size on screen, so they are drawn again as the zoom changes. Names are drawn
    // again to stay sharp at the new size.
    if (model?.areas?.length) drawOverlay();
    else if (namesZoom !== viewport.zoom && model?.tokens?.some((token) => token.name))
      drawTokens();
    drawSpot();
    invalidate();
  }

  function fit() {
    if (!model) return;
    viewport = fitViewport(model, size(), FIT_PADDING);
    movedByUser = false;
    apply();
  }

  function findOwn() {
    const grid = gridConfig();
    const own = shownTokens().find((token) => token.own);
    if (!model || !grid || !own) return;
    const point = tokenCircle(grid, own);
    viewport = focusViewport(point, model, size(), grid.cellSize, FIT_PADDING);
    // Kept as the player left it when the screen changes size.
    movedByUser = true;
    apply();
  }

  function drawDraft(rect: CellRect | null) {
    draft.clear();
    const grid = gridConfig();
    if (rect && grid) {
      const world_ = cellRectToWorld(grid, rect);
      draft
        .rect(world_.x, world_.y, world_.width, world_.height)
        .fill({ color: paint.selected, alpha: 0.25 })
        .stroke({ color: paint.selected, width: 2 / viewport.zoom });
    }
    invalidate();
  }

  // ---- pointers: one finger or the mouse pans (or draws); two fingers pinch; the wheel zooms ------------
  const pointers = new Map<number, Point>();
  let pinchFrom: [Point, Point] | null = null;
  let drawFrom: Point | null = null;
  let drawRect: CellRect | null = null;
  /** A pointer that went down on a tap target and has not moved off the spot yet. */
  let tap: { pointerId: number; from: Point; id: string } | null = null;

  const at = (event: PointerEvent): Point => {
    const box = canvas.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  };

  /**
   * Hands a token under the pointer to the page, which takes the drag from here: this pointer then neither pans the
   * map nor taps a room.
   */
  function liftToken(event: PointerEvent): boolean {
    const grid = gridConfig();
    if (!options.onTokenLift || !grid || drawing || pointers.size > 0) return false;
    const hit = tokenAt(grid, shownTokens(), screenToWorld(viewport, at(event)));
    if (!hit?.movable) return false;
    // A mouse dragged on over the page would otherwise select what it passes.
    event.preventDefault();
    const { pointerId, clientX, clientY } = event;
    options.onTokenLift(hit.id, { pointerId, clientX, clientY });
    return true;
  }

  function onPointerDown(event: PointerEvent) {
    if (!model || (event.pointerType === 'mouse' && event.button !== 0)) return;
    if (liftToken(event)) return;
    canvas.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, at(event));
    if (pointers.size === 2) {
      // A second finger turns whatever was happening into a pinch, and a token in hand is put back.
      tap = null;
      drawFrom = null;
      drawRect = null;
      drawDraft(null);
      if (dragging) finishDrag(false);
      const [a, b] = [...pointers.values()] as [Point, Point];
      pinchFrom = [a, b];
    } else if (pointers.size === 1 && drawing && options.mode === 'gm') {
      drawFrom = screenToWorld(viewport, at(event));
    } else if (pointers.size === 1 && !drawing && options.onTokenMove) {
      // A finger that lands on a token the page lets it move picks the token up instead of the map.
      const grid = gridConfig();
      const world = screenToWorld(viewport, at(event));
      const hit = grid ? tokenAt(grid, shownTokens(), world) : null;
      if (hit?.movable) {
        dragging = { id: hit.id, world, from: { column: hit.column, row: hit.row } };
        showLandingSquare();
        drawTokens();
        invalidate();
      }
    }
    if (pointers.size === 1 && !drawing && !dragging && options.onAreaTap) {
      const from = at(event);
      const target = rectAt(model.tapTargets ?? [], screenToWorld(viewport, from));
      if (target) tap = { pointerId: event.pointerId, from, id: target.id };
    }
  }

  function release(id: string) {
    const waiting = pendingMoves.get(id);
    if (!waiting) return;
    window.clearTimeout(waiting.timer);
    pendingMoves.delete(id);
    drawTokens();
    invalidate();
  }

  /** Highlights the square under the token in hand, or none when there is no token in hand. */
  function showLandingSquare() {
    if (!options.showLanding) return;
    const grid = gridConfig();
    landing =
      dragging && model && grid ? dropCell(grid, dragging.world, model.columns, model.rows) : null;
    drawSpot();
  }

  /** A token is let go: dropped on a square (and the page told), or put back when the gesture was cancelled. */
  function finishDrag(drop: boolean) {
    const held = dragging;
    dragging = null;
    showLandingSquare();
    const grid = gridConfig();
    if (!held || !model || !grid) {
      drawTokens();
      invalidate();
      return;
    }
    const cell = dropCell(grid, held.world, model.columns, model.rows);
    if (!drop || (cell.column === held.from.column && cell.row === held.from.row)) {
      drawTokens();
      invalidate();
      return;
    }
    hold(held.id, cell);
    try {
      const outcome = options.onTokenMove?.(held.id, cell.column, cell.row);
      if (outcome instanceof Promise) watch(held.id, outcome);
      else if (outcome === false) release(held.id);
    } catch {
      release(held.id);
    }
  }

  /** A dropped token stays where it was put until the server's picture shows it there, or says no. */
  function hold(id: string, cell: Cell) {
    const earlier = pendingMoves.get(id);
    if (earlier) window.clearTimeout(earlier.timer);
    pendingMoves.set(id, {
      ...cell,
      timer: window.setTimeout(() => release(id), PENDING_MOVE_MS),
    });
    drawTokens();
    invalidate();
  }

  /** Puts a held token back if the move it waits on is refused. */
  function watch(id: string, outcome: Promise<boolean | void>) {
    outcome.then(
      (moved) => {
        if (moved === false) release(id);
      },
      () => release(id),
    );
  }

  /** Squares held for a dropped token end as soon as the server's picture agrees (or the token is gone). */
  function settlePending() {
    for (const [id, waiting] of pendingMoves) {
      const token = model?.tokens?.find((candidate) => candidate.id === id);
      if (!token || (token.column === waiting.column && token.row === waiting.row)) {
        window.clearTimeout(waiting.timer);
        pendingMoves.delete(id);
      }
    }
  }

  function onPointerMove(event: PointerEvent) {
    const previous = pointers.get(event.pointerId);
    if (!previous || !model) return;
    const current = at(event);
    pointers.set(event.pointerId, current);

    if (dragging && pointers.size === 1) {
      dragging = { ...dragging, world: screenToWorld(viewport, current) };
      showLandingSquare();
      drawTokens();
      invalidate();
      return;
    }

    // The map holds still while this may yet be a tap; once the pointer has gone further it is a drag.
    if (tap) {
      if (isStillATap(tap.from, current)) return;
      tap = null;
    }

    if (pointers.size >= 2 && pinchFrom) {
      const [a, b] = [...pointers.values()] as [Point, Point];
      viewport = pinchViewport(viewport, pinchFrom, [a, b]);
      pinchFrom = [a, b];
      movedByUser = true;
      apply();
    } else if (drawFrom) {
      const grid = gridConfig();
      if (grid) {
        drawRect = dragToCellRect(
          grid,
          model.columns,
          model.rows,
          drawFrom,
          screenToWorld(viewport, current),
        );
        drawDraft(drawRect);
      }
    } else {
      viewport = panBy(viewport, current.x - previous.x, current.y - previous.y);
      movedByUser = true;
      apply();
    }
  }

  function onPointerEnd(event: PointerEvent) {
    if (!pointers.delete(event.pointerId)) return;
    if (pointers.size < 2) pinchFrom = null;
    if (tap && tap.pointerId === event.pointerId) {
      const { id, from } = tap;
      tap = null;
      if (event.type !== 'pointercancel' && isStillATap(from, at(event))) options.onAreaTap?.(id);
    }
    if (dragging && pointers.size === 0) finishDrag(event.type !== 'pointercancel');
    if (drawFrom && pointers.size === 0) {
      const finished = drawRect;
      drawFrom = null;
      drawRect = null;
      drawDraft(null);
      if (finished) options.onAreaDrawn?.(finished);
    }
  }

  function onWheel(event: WheelEvent) {
    if (!model) return;
    event.preventDefault();
    const box = canvas.getBoundingClientRect();
    viewport = zoomAt(
      viewport,
      { x: event.clientX - box.left, y: event.clientY - box.top },
      wheelFactor(event.deltaY),
    );
    movedByUser = true;
    apply();
  }

  // A fixed view listens to nobody, so it is never moved and the resize below always fits the whole map.
  if (!options.fixed) {
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerEnd);
    canvas.addEventListener('pointercancel', onPointerEnd);
    canvas.addEventListener('wheel', onWheel, { passive: false });
  }

  // The screen turned, a panel opened, the window grew: a view nobody has moved keeps showing everything.
  const observer = new ResizeObserver(() => {
    if (destroyed) return;
    application.resize();
    if (movedByUser) apply();
    else fit();
  });
  observer.observe(host);

  // The theme or the variant changed, or the bundled face arrived: read the colours again and draw with them.
  function repaint() {
    if (destroyed) return;
    paint = paletteOf(host);
    application.renderer.background.color = paint.background;
    drawOverlay();
    drawSpot();
    invalidate();
  }
  const looks = new MutationObserver(repaint);
  looks.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme', 'data-variant'],
  });
  void document.fonts?.ready.then(repaint);

  async function show(next: MapModel | null) {
    const token = ++loadToken;
    const sameImage =
      next !== null && model !== null && next.imageUrl === model.imageUrl && sprite !== null;

    if (next === null) {
      settleMotion();
      model = null;
      sprite?.destroy();
      sprite = null;
      world.removeChildren();
      overlay.clear();
      spotLayer.clear();
      host.dataset.mapId = '';
      host.dataset.tokenCount = '0';
      setState('empty');
      invalidate();
      return;
    }

    if (sameImage) {
      // Only the calibration, the covers, the areas or the tokens changed: the picture and the position stay.
      const before = scene();
      model = next;
      settlePending();
      startChanges(before);
      drawOverlay();
      drawSpot();
      invalidate();
      return;
    }

    const sameMap = sprite !== null && next?.id !== undefined && next.id === model?.id;
    // The same map with a new picture (a drawn map, redrawn): the new one fades in over the old, which stays.
    const redraw = inMotion() && sameMap;
    // The GM works on the map: a redraw of it (a room revealed) neither blanks it nor moves their view.
    const keep = redraw || (options.mode === 'gm' && sameMap);
    if (!keep) setState('loading');
    try {
      const image = await loadImage(next.imageUrl);
      if (token !== loadToken || destroyed) return;
      const texture = Texture.from(image);
      const previous = sprite;
      if (!redraw) previous?.destroy();
      sprite = new Sprite(texture);
      // A picture may be rasterised larger than the map it shows: a drawn map's SVG is, so that it stays sharp when a
      // screen zooms in. The map's own size decides how big it is in the world, as it does for every picture.
      if (image.naturalWidth > 0 && image.naturalHeight > 0)
        sprite.scale.set(next.width / image.naturalWidth, next.height / image.naturalHeight);
      const before = scene();
      model = next;
      if (redraw && previous) {
        const drawn = sprite;
        world.addChildAt(drawn, world.getChildIndex(overlay));
        startFade(
          (t) => (drawn.alpha = t),
          () => previous.destroy(),
        );
      } else {
        settleMotion();
        world.removeChildren();
        // Tokens sit above the covers: a token is shown or hidden by its own flag, not by what is under it.
        world.addChild(sprite, overlay, veils, tokenLayer, spotLayer, draft, labels);
      }
      settlePending();
      startChanges(before);
      drawOverlay();
      // A view somebody has moved stays where it is when the same map is only drawn again.
      if (keep && movedByUser) apply();
      else fit();
      setState('ready');
    } catch {
      if (token === loadToken && !destroyed) setState('error');
    }
  }

  return {
    setMap(next) {
      void show(next);
    },
    setShowGrid(show) {
      showGrid = show;
      drawOverlay();
      invalidate();
    },
    setDrawing(on) {
      drawing = on;
      canvas.style.cursor = on ? 'crosshair' : options.fixed ? 'default' : 'grab';
      if (!on) {
        drawFrom = null;
        drawRect = null;
        drawDraft(null);
      }
    },
    setSelectedArea(id) {
      selectedArea = id;
      drawOverlay();
      invalidate();
    },
    setSpot(square) {
      spot = square;
      drawSpot();
      invalidate();
    },
    setLiftedToken(id) {
      lifted = id;
      drawTokens();
      invalidate();
    },
    squareAt(point) {
      const grid = gridConfig();
      if (!model || !grid || state !== 'ready') return undefined;
      // A pane, the dock or a button over the map is not the map.
      if (document.elementFromPoint(point.x, point.y) !== canvas) return null;
      const box = canvas.getBoundingClientRect();
      const world = screenToWorld(viewport, { x: point.x - box.left, y: point.y - box.top });
      return squareAt(grid, world, model.columns, model.rows);
    },
    holdMove(id, square, outcome) {
      hold(id, square);
      watch(id, outcome);
    },
    fit,
    findOwn,
    get state() {
      return state;
    },
    destroy() {
      destroyed = true;
      loadToken++;
      for (const waiting of pendingMoves.values()) window.clearTimeout(waiting.timer);
      pendingMoves.clear();
      if (frame) cancelAnimationFrame(frame);
      observer.disconnect();
      looks.disconnect();
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerEnd);
      canvas.removeEventListener('pointercancel', onPointerEnd);
      canvas.removeEventListener('wheel', onWheel);
      application.destroy(true, { children: true, texture: true });
    },
  };
}
