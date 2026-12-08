import { DomainError, validateGrid, type ErrorDetail, type MapGrid } from '@innboard/domain';

/** What the person has typed: text, because a half-typed number is not a number yet. */
export interface GridDraft {
  enabled: boolean;
  cellSize: string;
  offsetX: string;
  offsetY: string;
}

export type DraftRead =
  | { ok: true; grid: MapGrid; columns: number; rows: number; changed: boolean }
  | { ok: false; details: ErrorDetail[] };

export function draftOf(grid: MapGrid): GridDraft {
  return {
    enabled: grid.enabled,
    cellSize: String(grid.cellSize),
    offsetX: String(grid.offsetX),
    offsetY: String(grid.offsetY),
  };
}

const WHOLE = /^-?\d+$/;

/**
 * Turns the typed text into a grid, using the very rules the server applies (`validateGrid`), so the live
 * preview and the saved result can never disagree. Never throws: a refusal comes back as details the page
 * can translate.
 */
export function readDraft(
  draft: GridDraft,
  picture: { width: number; height: number },
  saved: MapGrid,
): DraftRead {
  const numbers = [draft.cellSize, draft.offsetX, draft.offsetY].map((text) => text.trim());
  if (!numbers.every((text) => WHOLE.test(text))) {
    return { ok: false, details: [{ field: 'grid', code: 'NOT_WHOLE' }] };
  }
  const grid: MapGrid = {
    enabled: draft.enabled,
    cellSize: Number(numbers[0]),
    offsetX: Number(numbers[1]),
    offsetY: Number(numbers[2]),
  };
  try {
    const { columns, rows } = validateGrid(picture.width, picture.height, grid);
    const changed =
      grid.enabled !== saved.enabled ||
      grid.cellSize !== saved.cellSize ||
      grid.offsetX !== saved.offsetX ||
      grid.offsetY !== saved.offsetY;
    return { ok: true, grid, columns, rows, changed };
  } catch (failure) {
    if (failure instanceof DomainError) return { ok: false, details: [...failure.details] };
    throw failure;
  }
}
