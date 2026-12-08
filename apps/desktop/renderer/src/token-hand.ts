/*
 * A token in the GM's hand (DESIGN_SYSTEM §11.2): what is held, and what letting go of it asks of the server. Pure
 * rules, so that a drag and the keyboard ask for the same things.
 */
import type { GmTokenDefinition, GmTokenInstance } from '@innboard/contracts';
import type { Cell } from '@innboard/map-engine';

/** How the held token looks. */
export interface TokenLook {
  glyph: string;
  color: string;
}

/** What the GM has in hand: a new token of a definition, or one that is already on the map. */
export type HeldToken = TokenLook & { name: string } & (
    | { kind: 'new'; definitionId: string; hidden: boolean; count: number }
    | { kind: 'onMap'; instanceId: string; at: Cell; liftedFrom: 'map' | 'pane' }
  );

export type TokenDrop =
  | { type: 'place'; definitionId: string; hidden: boolean; count: number; square: Cell }
  | { type: 'move'; instanceId: string; square: Cell }
  | { type: 'takeOff'; instanceId: string };

/**
 * What letting go over a square, or anywhere that is not the map (`null`), asks for; `null` asks for nothing. Only a
 * token lifted from the map comes off it that way: one dragged out of the pane and let go off the map stays put.
 */
export function dropOutcome(held: HeldToken, square: Cell | null): TokenDrop | null {
  if (held.kind === 'new') {
    const { definitionId, hidden, count } = held;
    return square && { type: 'place', definitionId, hidden, count, square };
  }
  const { instanceId, at, liftedFrom } = held;
  if (!square) return liftedFrom === 'map' ? { type: 'takeOff', instanceId } : null;
  if (square.column === at.column && square.row === at.row) return null;
  return { type: 'move', instanceId, square };
}

const STEPS: Readonly<Record<string, Cell>> = {
  ArrowLeft: { column: -1, row: 0 },
  ArrowRight: { column: 1, row: 0 },
  ArrowUp: { column: 0, row: -1 },
  ArrowDown: { column: 0, row: 1 },
};

export const isArrow = (key: string): boolean => key in STEPS;

/** The keyboard's cursor one square along an arrow, kept on the map. */
export function stepSquare(from: Cell, key: string, columns: number, rows: number): Cell {
  const step = STEPS[key] ?? { column: 0, row: 0 };
  return {
    column: Math.min(Math.max(from.column + step.column, 0), Math.max(columns - 1, 0)),
    row: Math.min(Math.max(from.row + step.row, 0), Math.max(rows - 1, 0)),
  };
}

/** Where the keyboard's cursor appears when nothing says otherwise: the middle of the map. */
export function middleSquare(columns: number, rows: number): Cell {
  return {
    column: Math.max(0, Math.floor((columns - 1) / 2)),
    row: Math.max(0, Math.floor((rows - 1) / 2)),
  };
}

/** The first square with nothing on it, in reading order; `null` when there is none. */
export function firstFreeSquare(
  columns: number,
  rows: number,
  taken: ReadonlyArray<Cell>,
): Cell | null {
  const used = new Set(taken.map(({ column, row }) => `${column},${row}`));
  for (let row = 0; row < rows; row++)
    for (let column = 0; column < columns; column++)
      if (!used.has(`${column},${row}`)) return { column, row };
  return null;
}

/** New copies of a definition (one, unless asked for more), as they are taken from beside the map. */
export function heldNew(
  definition: Pick<GmTokenDefinition, 'id' | 'name' | 'glyph' | 'color'>,
  hidden: boolean,
  count = 1,
): HeldToken {
  const { id: definitionId, name, glyph, color } = definition;
  return { kind: 'new', definitionId, hidden, count, name, glyph, color };
}

/** A token that is on the map, taken from the map itself or from the pane. */
export function heldOnMap(
  definition: Pick<GmTokenDefinition, 'glyph' | 'color'>,
  instance: Pick<GmTokenInstance, 'id' | 'label' | 'column' | 'row'>,
  liftedFrom: 'map' | 'pane',
): HeldToken {
  const { id: instanceId, label: name, column, row } = instance;
  const { glyph, color } = definition;
  return { kind: 'onMap', instanceId, at: { column, row }, liftedFrom, name, glyph, color };
}
