import {
  clampZoom,
  MAX_ZOOM,
  MIN_ZOOM,
  screenToWorld,
  type GridConfig,
  type Point,
  type Viewport,
} from './coordinates.js';

export interface Size {
  width: number;
  height: number;
}

/** A rectangle of whole squares. */
export interface CellRect {
  column: number;
  row: number;
  width: number;
  height: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * The viewport that shows all of `content` inside `view`, centred, with `padding` screen pixels around it.
 * Never zooms past the limits, and never produces NaN for an empty view (a hidden tab measures 0 x 0).
 */
export function fitViewport(content: Size, view: Size, padding = 0): Viewport {
  const availableWidth = Math.max(1, view.width - padding * 2);
  const availableHeight = Math.max(1, view.height - padding * 2);
  const zoom = clampZoom(
    Math.min(availableWidth / content.width, availableHeight / content.height),
    MIN_ZOOM,
    MAX_ZOOM,
  );
  return {
    zoom,
    panX: (view.width - content.width * zoom) / 2,
    panY: (view.height - content.height * zoom) / 2,
  };
}

/** On screen, the smallest square a finger can take a token from. */
const MIN_SQUARE = 44;

/**
 * The viewport with a world point of `content` in the middle of `view`: twice as close as the whole map (fitted
 * with `padding`), and never so far that a square of `cellSize` is too small for a finger.
 */
export function focusViewport(
  point: Point,
  content: Size,
  view: Size,
  cellSize: number,
  padding = 0,
): Viewport {
  const whole = fitViewport(content, view, padding);
  const zoom = clampZoom(Math.max(whole.zoom * 2, MIN_SQUARE / cellSize));
  return { zoom, panX: view.width / 2 - point.x * zoom, panY: view.height / 2 - point.y * zoom };
}

/**
 * Keeps the map from being lost: at least `keep` screen pixels of it must stay inside the view, however far
 * it is dragged. A map that is smaller than the view is simply kept inside it.
 */
export function constrainViewport(
  viewport: Viewport,
  content: Size,
  view: Size,
  keep = 80,
): Viewport {
  const width = content.width * viewport.zoom;
  const height = content.height * viewport.zoom;
  const keepX = Math.min(keep, width, view.width);
  const keepY = Math.min(keep, height, view.height);
  return {
    ...viewport,
    panX: Math.min(view.width - keepX, Math.max(keepX - width, viewport.panX)),
    panY: Math.min(view.height - keepY, Math.max(keepY - height, viewport.panY)),
  };
}

export function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function midpoint(a: Point, b: Point): Point {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

/**
 * Two fingers moved from `before` to `after`: the world point that was under the middle of the first pair
 * ends up under the middle of the second, scaled by how far the fingers spread. That is what a pinch is.
 */
export function pinchViewport(
  viewport: Viewport,
  before: [Point, Point],
  after: [Point, Point],
): Viewport {
  const startDistance = distance(before[0], before[1]);
  const factor = startDistance < 1 ? 1 : distance(after[0], after[1]) / startDistance;
  const zoom = clampZoom(viewport.zoom * factor);
  const anchor = screenToWorld(viewport, midpoint(before[0], before[1]));
  const centre = midpoint(after[0], after[1]);
  return { zoom, panX: centre.x - anchor.x * zoom, panY: centre.y - anchor.y * zoom };
}

/** The wheel (or a trackpad pinch) as a zoom factor: smooth, symmetric (up then down returns), and bounded. */
export function wheelFactor(deltaY: number): number {
  return Math.exp(-Math.max(-200, Math.min(200, deltaY)) * 0.0015);
}

/**
 * The rectangle holding a world point, or `null`. Where two overlap the smaller one wins, so that one lying wholly
 * inside another can still be reached; between two of a size, the one listed last, drawn on top.
 */
export function rectAt<T extends Rect>(rects: readonly T[], point: Point): T | null {
  let found: T | null = null;
  for (const rect of rects) {
    const inside =
      point.x >= rect.x &&
      point.x < rect.x + rect.width &&
      point.y >= rect.y &&
      point.y < rect.y + rect.height;
    if (inside && (!found || rect.width * rect.height <= found.width * found.height)) found = rect;
  }
  return found;
}

/** How far a pointer may wander between down and up, in screen pixels, and still be a tap: fingers are not steady. */
export const TAP_SLOP = 10;

/** Whether a pointer that went down at `from` and is now at `to` (screen pixels) has stayed where it was. */
export function isStillATap(from: Point, to: Point): boolean {
  return distance(from, to) <= TAP_SLOP;
}

/** The diagonals that stripe a rectangle, one every `gap` world units along its edges, none of them leaving it. */
export function stripeLines(rect: Rect, gap: number): Array<{ from: Point; to: Point }> {
  const lines: Array<{ from: Point; to: Point }> = [];
  if (!(gap > 0)) return lines;
  // Each line is the points whose distances from the left and from the top add up to `sum`.
  for (let sum = gap; sum < rect.width + rect.height; sum += gap) {
    const right = Math.min(rect.width, sum);
    const left = Math.max(0, sum - rect.height);
    lines.push({
      from: { x: rect.x + right, y: rect.y + sum - right },
      to: { x: rect.x + left, y: rect.y + sum - left },
    });
  }
  return lines;
}

/** The world rectangle a rectangle of squares covers. */
export function cellRectToWorld(grid: GridConfig, rect: CellRect): Rect {
  return {
    x: grid.originX + rect.column * grid.cellSize,
    y: grid.originY + rect.row * grid.cellSize,
    width: rect.width * grid.cellSize,
    height: rect.height * grid.cellSize,
  };
}

/**
 * What a drag from one world point to another selects: every square the rectangle touches, kept inside the
 * grid. A tap (no movement) selects the one square under it. `null` when the drag is entirely outside.
 */
export function dragToCellRect(
  grid: GridConfig,
  columns: number,
  rows: number,
  from: Point,
  to: Point,
): CellRect | null {
  const lowX = Math.min(from.x, to.x);
  const highX = Math.max(from.x, to.x);
  const lowY = Math.min(from.y, to.y);
  const highY = Math.max(from.y, to.y);
  const firstColumn = Math.floor((lowX - grid.originX) / grid.cellSize);
  const firstRow = Math.floor((lowY - grid.originY) / grid.cellSize);
  const lastColumn = Math.floor((highX - grid.originX) / grid.cellSize);
  const lastRow = Math.floor((highY - grid.originY) / grid.cellSize);

  const column = Math.max(0, firstColumn);
  const row = Math.max(0, firstRow);
  const endColumn = Math.min(columns - 1, lastColumn);
  const endRow = Math.min(rows - 1, lastRow);
  if (endColumn < column || endRow < row) return null;
  return { column, row, width: endColumn - column + 1, height: endRow - row + 1 };
}

/** Where to draw the lines of a grid: x positions of the vertical ones and y of the horizontal ones. */
export function gridLines(grid: GridConfig, columns: number, rows: number) {
  const vertical: number[] = [];
  const horizontal: number[] = [];
  for (let i = 0; i <= columns; i++) vertical.push(grid.originX + i * grid.cellSize);
  for (let i = 0; i <= rows; i++) horizontal.push(grid.originY + i * grid.cellSize);
  return {
    vertical,
    horizontal,
    top: grid.originY,
    bottom: grid.originY + rows * grid.cellSize,
    left: grid.originX,
    right: grid.originX + columns * grid.cellSize,
  };
}
