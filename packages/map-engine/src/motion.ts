import type { Cell, Point } from './coordinates.js';
import type { TokenSpot } from './token-math.js';
import type { CellRect } from './view-math.js';

/** Slow enough to be followed from across the room. */
export const GLIDE_MS = 700;
export const FADE_MS = 900;

/** The part of a map's picture whose changes are worth seeing happen. */
export interface Scene {
  id?: string;
  tokens: readonly TokenSpot[];
  covers: readonly CellRect[];
}

export interface Changes {
  /** Tokens now on another square, with the one they left. */
  moved: Array<{ id: string; from: Cell }>;
  /** Covers that are gone: what was under them has just been revealed. */
  uncovered: CellRect[];
}

const sameRect = (a: CellRect, b: CellRect) =>
  a.column === b.column && a.row === b.row && a.width === b.width && a.height === b.height;

/** What changed between two pictures of the same map. Another map is not a change: nothing on it has moved. */
export function changesOnMap(before: Scene | null, after: Scene): Changes {
  if (before?.id === undefined || before.id !== after.id) return { moved: [], uncovered: [] };
  const was = new Map(before.tokens.map((token) => [token.id, token]));
  const moved = after.tokens.flatMap((token) => {
    const old = was.get(token.id);
    return old && (old.column !== token.column || old.row !== token.row)
      ? [{ id: token.id, from: { column: old.column, row: old.row } }]
      : [];
  });
  const uncovered = before.covers.filter(
    (cover) => !after.covers.some((kept) => sameRect(cover, kept)),
  );
  return { moved, uncovered };
}

/** How far along an animation is, from 0 to 1. */
export function progress(startedAt: number, duration: number, now: number): number {
  return Math.min(1, Math.max(0, (now - startedAt) / duration));
}

export function easeOut(t: number): number {
  return 1 - (1 - t) ** 3;
}

export function pointBetween(from: Point, to: Point, t: number): Point {
  return { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
}
