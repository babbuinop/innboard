/**
 * Coordinate systems (ARCHITECTURE §12). Persistent positions are stored in grid squares or world
 * units, never in screen pixels, so zooming and resizing never change saved data.
 *
 * - screen: pixels in the viewport
 * - world: map units independent of the viewport (pixels of the map image)
 * - grid: whole squares, counted from the calibrated origin
 */

export interface Point {
  x: number;
  y: number;
}

export interface Viewport {
  /** Screen position of the world origin. */
  panX: number;
  panY: number;
  /** Screen pixels per world unit. */
  zoom: number;
}

export interface GridConfig {
  /** World position of the top-left corner of the first square. */
  originX: number;
  originY: number;
  /** Side of a square, in world units. */
  cellSize: number;
}

export interface Cell {
  column: number;
  row: number;
}

export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 8;

export function worldToScreen(viewport: Viewport, world: Point): Point {
  return { x: world.x * viewport.zoom + viewport.panX, y: world.y * viewport.zoom + viewport.panY };
}

export function screenToWorld(viewport: Viewport, screen: Point): Point {
  return {
    x: (screen.x - viewport.panX) / viewport.zoom,
    y: (screen.y - viewport.panY) / viewport.zoom,
  };
}

/** The square containing a world point. Points before the origin give negative squares. */
export function worldToCell(grid: GridConfig, world: Point): Cell {
  return {
    column: Math.floor((world.x - grid.originX) / grid.cellSize),
    row: Math.floor((world.y - grid.originY) / grid.cellSize),
  };
}

/** The top-left corner of a square, in world units. */
export function cellToWorld(grid: GridConfig, cell: Cell): Point {
  return {
    x: grid.originX + cell.column * grid.cellSize,
    y: grid.originY + cell.row * grid.cellSize,
  };
}

export function cellCenter(grid: GridConfig, cell: Cell): Point {
  const corner = cellToWorld(grid, cell);
  return { x: corner.x + grid.cellSize / 2, y: corner.y + grid.cellSize / 2 };
}

export function clampZoom(zoom: number, min = MIN_ZOOM, max = MAX_ZOOM): number {
  return Math.min(max, Math.max(min, zoom));
}

/** Zooms by `factor` keeping the world point under `anchor` (a screen point) fixed, as a pinch or wheel does. */
export function zoomAt(
  viewport: Viewport,
  anchor: Point,
  factor: number,
  min = MIN_ZOOM,
  max = MAX_ZOOM,
): Viewport {
  const zoom = clampZoom(viewport.zoom * factor, min, max);
  const world = screenToWorld(viewport, anchor);
  return { zoom, panX: anchor.x - world.x * zoom, panY: anchor.y - world.y * zoom };
}

export function panBy(viewport: Viewport, dx: number, dy: number): Viewport {
  return { ...viewport, panX: viewport.panX + dx, panY: viewport.panY + dy };
}
