import { cellCenter, worldToCell, type Cell, type GridConfig, type Point } from './coordinates.js';

/** What the pure geometry needs to know about a token: where it stands. */
export interface TokenSpot {
  id: string;
  column: number;
  row: number;
}

/** A token is a disc a little smaller than its square, so neighbours do not touch. */
const FILL = 0.42;

export interface Circle {
  x: number;
  y: number;
  radius: number;
}

/** Where a token is drawn: the centre of its square, in world units. */
export function tokenCircle(grid: GridConfig, token: Cell): Circle {
  const center = cellCenter(grid, token);
  return { ...center, radius: grid.cellSize * FILL };
}

/** A ring cut into `count` dashes with gaps between them: each one's start and end angle, in radians. */
export function dashArcs(count: number): Array<[from: number, to: number]> {
  const step = (Math.PI * 2) / count;
  return Array.from({ length: count }, (_, i) => [i * step, (i + 0.6) * step]);
}

/**
 * Where a token's name goes: the middle of its top edge. It starts at the bottom of the disc and is kept inside the
 * map, so a fitted screen never cuts it: with no room underneath (the last row) it goes above the disc, and at a
 * side it moves inwards.
 */
export function nameSpot(
  disc: Circle,
  name: { width: number; height: number },
  map: { width: number; height: number },
): Point {
  const half = name.width / 2;
  const x =
    name.width > map.width ? map.width / 2 : Math.min(Math.max(disc.x, half), map.width - half);
  const lowest = map.height - name.height;
  const under = disc.y + disc.radius;
  const above = disc.y - disc.radius - name.height;
  if (under <= lowest) return { x, y: under };
  return { x, y: above >= 0 ? above : lowest };
}

/**
 * The token under a world point, or `null`. The whole square counts, not only the disc, so a finger
 * that lands near the edge still picks it up. When tokens share a square the one drawn last (on top) wins.
 */
export function tokenAt<T extends TokenSpot>(
  grid: GridConfig,
  tokens: readonly T[],
  world: Point,
): T | null {
  const cell = worldToCell(grid, world);
  for (let index = tokens.length - 1; index >= 0; index--) {
    const token = tokens[index]!;
    if (token.column === cell.column && token.row === cell.row) return token;
  }
  return null;
}

/** The square of the grid under a world point, or `null` off it: unlike a drop on the table, nothing is the nearest. */
export function squareAt(
  grid: GridConfig,
  world: Point,
  columns: number,
  rows: number,
): Cell | null {
  const cell = worldToCell(grid, world);
  const inside = cell.column >= 0 && cell.row >= 0 && cell.column < columns && cell.row < rows;
  return inside ? cell : null;
}

/**
 * The square a dragged token is dropped on. A drop outside the map lands on the nearest square instead of
 * being lost, so a finger that slips off the edge still puts the token on the map.
 */
export function dropCell(grid: GridConfig, world: Point, columns: number, rows: number): Cell {
  const cell = worldToCell(grid, world);
  return {
    column: Math.min(Math.max(cell.column, 0), Math.max(columns - 1, 0)),
    row: Math.min(Math.max(cell.row, 0), Math.max(rows - 1, 0)),
  };
}
