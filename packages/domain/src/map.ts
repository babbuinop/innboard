import type { BaseEntity } from './entities.js';
import type { MapSource } from './enums.js';
import { DomainError, type ErrorDetail } from './errors.js';
import type { AssetId, DungeonId, MapAreaId, MapId } from './ids.js';

export const MAP_NAME_MAX = 80;
export const MAP_CAPTION_MAX = 80;
export const AREA_NAME_MAX = 60;
export const MIN_CELL_SIZE = 8;
export const MAX_GRID_SIDE = 200;
export const DEFAULT_CELL_SIZE = 70;

export interface Dungeon extends BaseEntity {
  id: DungeonId;

  name: string;
  position: number;
}

export interface MapGrid {
  enabled: boolean;
  /** The side of a square, in pixels of the image. */
  cellSize: number;
  /** The top-left corner of the first square, in pixels of the image. */
  offsetX: number;
  offsetY: number;
}

/** What a drawn map shows beyond its drawing: grid, coordinates and lighting, switched by the GM. */
export interface DisplayOptions {
  grid: boolean;
  coords: boolean;
  lights: boolean;
}

/**
 * What the GM has set on a drawn map (ADR-032). Keys are ids the drawing gives its rooms and overlays. A room that
 * is absent counts as hidden and an overlay that is absent counts as off: a new room never shows by accident.
 */
export interface DrawnSettings {
  /** Room id → revealed to the table. */
  revealed: Record<string, boolean>;
  /** Overlay id → switched on. */
  overlays: Record<string, boolean>;
  options: DisplayOptions;
}

export const defaultDrawnSettings = (): DrawnSettings => ({
  revealed: {},
  overlays: {},
  options: { grid: true, coords: true, lights: true },
});

export interface GameMap extends BaseEntity {
  id: MapId;
  dungeonId: DungeonId;
  position: number;
  /** GM only: it may spoil. */
  name: string;
  /** What the table sees as the title. */
  caption: string;
  source: MapSource;
  backgroundAssetId: AssetId | null;
  playerAssetId: AssetId | null;
  drawingRef: string | null;
  /** A drawn map's settings; `null` on an image map, which has none. */
  drawn: DrawnSettings | null;
  width: number;
  height: number;
  grid: MapGrid;
}

export interface MapArea extends BaseEntity {
  id: MapAreaId;
  mapId: MapId;
  /** GM only. */
  name: string;
  column: number;
  row: number;
  width: number;
  height: number;
  hidden: boolean;
}

/** What a non-GM device receives of a hidden area: where it is, never what or who it is. */
export interface Cover {
  column: number;
  row: number;
  width: number;
  height: number;
}

export const coverOf = (area: MapArea): Cover => ({
  column: area.column,
  row: area.row,
  width: area.width,
  height: area.height,
});

function invalid(details: ErrorDetail[]): never {
  throw new DomainError('VALIDATION_ERROR', { details });
}

function cleanName(value: unknown, field: string, max: number, required: boolean): string {
  if (typeof value !== 'string') return invalid([{ field, code: 'REQUIRED' }]);
  const name = value.trim();
  if (required && name.length === 0) return invalid([{ field, code: 'REQUIRED' }]);
  if (name.length > max) return invalid([{ field, code: 'TOO_LONG', params: { max } }]);
  return name;
}

// ---- the grid -----------------------------------------------------------------------------------

export function gridDimensions(
  width: number,
  height: number,
  grid: MapGrid,
): { columns: number; rows: number } {
  return {
    columns: Math.floor((width - grid.offsetX) / grid.cellSize),
    rows: Math.floor((height - grid.offsetY) / grid.cellSize),
  };
}

/**
 * The square a drawing's spawn square falls on once the map is calibrated: the square holding the centre of the
 * spawn square's spot in the picture, kept inside the grid. With the grid the drawing proposed it is the spawn square itself.
 */
export function spawnOnGrid(
  spawn: readonly [number, number],
  squareSize: number,
  map: Pick<GameMap, 'width' | 'height' | 'grid'>,
): { column: number; row: number } {
  const { columns, rows } = gridDimensions(map.width, map.height, map.grid);
  const at = (square: number, offset: number, count: number): number =>
    Math.max(
      0,
      Math.min(count - 1, Math.floor(((square + 0.5) * squareSize - offset) / map.grid.cellSize)),
    );
  return {
    column: at(spawn[0], map.grid.offsetX, columns),
    row: at(spawn[1], map.grid.offsetY, rows),
  };
}

/** A grid to start from: 70 px squares (the usual tabletop map), at the top-left corner. */
export function initialGrid(width: number, height: number): MapGrid {
  return {
    enabled: true,
    cellSize: Math.min(DEFAULT_CELL_SIZE, Math.floor(Math.min(width, height) / 2)),
    offsetX: 0,
    offsetY: 0,
  };
}

/**
 * Checks a calibration against the image and returns the number of squares it gives. A calibration that
 * makes no sense is refused with `BUSINESS_RULE_VIOLATION`, and the caller changes nothing.
 */
export function validateGrid(
  width: number,
  height: number,
  grid: MapGrid,
): { columns: number; rows: number } {
  const finite = (value: unknown) => typeof value === 'number' && Number.isFinite(value);
  if (
    !finite(grid.cellSize) ||
    !finite(grid.offsetX) ||
    !finite(grid.offsetY) ||
    typeof grid.enabled !== 'boolean'
  ) {
    throw new DomainError('VALIDATION_ERROR', { details: [{ field: 'grid', code: 'INVALID' }] });
  }
  const refuse = (code: string, params?: Record<string, number>): never => {
    throw new DomainError('BUSINESS_RULE_VIOLATION', {
      details: [{ field: 'grid', code, params }],
    });
  };
  if (
    !Number.isInteger(grid.cellSize) ||
    !Number.isInteger(grid.offsetX) ||
    !Number.isInteger(grid.offsetY)
  )
    refuse('NOT_WHOLE');
  const shorter = Math.min(width, height);
  if (grid.cellSize < MIN_CELL_SIZE || grid.cellSize > shorter)
    refuse('CELL_SIZE_RANGE', { min: MIN_CELL_SIZE, max: shorter });
  if (grid.offsetX < 0 || grid.offsetY < 0 || grid.offsetX >= width || grid.offsetY >= height)
    refuse('ORIGIN_OUTSIDE');
  const dimensions = gridDimensions(width, height, grid);
  const { columns, rows } = dimensions;
  if (columns < 1 || rows < 1 || columns > MAX_GRID_SIDE || rows > MAX_GRID_SIDE)
    refuse('GRID_RANGE', { columns, rows, max: MAX_GRID_SIDE });
  return dimensions;
}

// ---- dungeons and maps --------------------------------------------------------------------------

export function createDungeon(
  input: { id: string; name: string; position: number },
  now: Date,
): Dungeon {
  const timestamp = now.toISOString();
  return {
    id: input.id,
    name: cleanName(input.name, 'name', MAP_NAME_MAX, true),
    position: input.position,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

export function renameDungeon(
  dungeon: Dungeon,
  patch: { name?: unknown; position?: unknown },
  now: Date,
): Dungeon {
  return {
    ...dungeon,
    name:
      patch.name === undefined ? dungeon.name : cleanName(patch.name, 'name', MAP_NAME_MAX, true),
    position:
      typeof patch.position === 'number' && Number.isInteger(patch.position)
        ? patch.position
        : dungeon.position,
    updatedAt: now.toISOString(),
  };
}

export interface NewImageMap {
  id: string;
  dungeonId: string;
  position: number;
  name: unknown;
  caption?: unknown;
  assetId: string;
  width: number;
  height: number;
}

export function createImageMap(input: NewImageMap, now: Date): GameMap {
  const timestamp = now.toISOString();
  const grid = initialGrid(input.width, input.height);
  validateGrid(input.width, input.height, grid);
  return {
    id: input.id,
    dungeonId: input.dungeonId,
    position: input.position,
    name: cleanName(input.name, 'name', MAP_NAME_MAX, true),
    caption:
      input.caption === undefined || input.caption === null
        ? ''
        : cleanName(input.caption, 'caption', MAP_CAPTION_MAX, false),
    source: 'IMAGE',
    backgroundAssetId: input.assetId,
    playerAssetId: null,
    drawingRef: null,
    drawn: null,
    width: input.width,
    height: input.height,
    grid,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

export interface NewDrawnMap {
  id: string;
  dungeonId: string;
  position: number;
  name: unknown;
  caption?: unknown;
  drawingRef: unknown;
  /** The size of the drawing's picture, and the side of one of its squares, in drawing units. */
  width: number;
  height: number;
  cellSize: number;
  settings?: Partial<DrawnSettings>;
}

const booleanRecord = (value: unknown, field: string): Record<string, boolean> => {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    return invalid([{ field, code: 'INVALID' }]);
  const out: Record<string, boolean> = {};
  for (const [key, flag] of Object.entries(value)) {
    if (typeof flag !== 'boolean') return invalid([{ field, code: 'INVALID' }]);
    out[key] = flag;
  }
  return out;
};

/** Settings as stored or given: whole, with booleans only. Anything else is refused. */
export function cleanDrawnSettings(value: Partial<DrawnSettings> | undefined): DrawnSettings {
  const defaults = defaultDrawnSettings();
  if (value === undefined) return defaults;
  const options = value.options ?? defaults.options;
  if (
    typeof options !== 'object' ||
    options === null ||
    typeof options.grid !== 'boolean' ||
    typeof options.coords !== 'boolean' ||
    typeof options.lights !== 'boolean'
  )
    return invalid([{ field: 'options', code: 'INVALID' }]);
  return {
    revealed: value.revealed === undefined ? {} : booleanRecord(value.revealed, 'revealed'),
    overlays: value.overlays === undefined ? {} : booleanRecord(value.overlays, 'overlays'),
    options: { grid: options.grid, coords: options.coords, lights: options.lights },
  };
}

export const DRAWING_REF_MAX = 200;

/**
 * A map drawn by the campaign's pack code (ADR-032): it names its drawing, has no picture and no player
 * version, and carries the settings the GM changes. Its grid starts from the drawing and can be calibrated.
 */
export function createDrawnMap(input: NewDrawnMap, now: Date): GameMap {
  const timestamp = now.toISOString();
  const drawingRef = cleanName(input.drawingRef, 'drawingRef', DRAWING_REF_MAX, true);
  const grid: MapGrid = { enabled: true, cellSize: input.cellSize, offsetX: 0, offsetY: 0 };
  validateGrid(input.width, input.height, grid);
  return {
    id: input.id,
    dungeonId: input.dungeonId,
    position: input.position,
    name: cleanName(input.name, 'name', MAP_NAME_MAX, true),
    caption:
      input.caption === undefined || input.caption === null
        ? ''
        : cleanName(input.caption, 'caption', MAP_CAPTION_MAX, false),
    source: 'DRAWING',
    backgroundAssetId: null,
    playerAssetId: null,
    drawingRef,
    drawn: cleanDrawnSettings(input.settings),
    width: input.width,
    height: input.height,
    grid,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

export interface MapPatch {
  name?: unknown;
  caption?: unknown;
  dungeonId?: string;
  position?: number;
  grid?: Partial<MapGrid>;
}

/** Applies a patch, validating each field. Nothing is returned half-applied: it throws or it is whole. */
export function updateMap(map: GameMap, patch: MapPatch, now: Date): GameMap {
  const grid = patch.grid ? { ...map.grid, ...patch.grid } : map.grid;
  if (patch.grid) validateGrid(map.width, map.height, grid);
  return {
    ...map,
    name: patch.name === undefined ? map.name : cleanName(patch.name, 'name', MAP_NAME_MAX, true),
    caption:
      patch.caption === undefined
        ? map.caption
        : cleanName(patch.caption, 'caption', MAP_CAPTION_MAX, false),
    dungeonId: patch.dungeonId ?? map.dungeonId,
    position: patch.position ?? map.position,
    grid,
    updatedAt: now.toISOString(),
  };
}

/** What the GM changes on a drawn map in one command: rooms, overlays and display options, each by id. */
export interface DrawnPatch {
  revealed?: Record<string, boolean>;
  overlays?: Record<string, boolean>;
  options?: Partial<DisplayOptions>;
}

/** The ids the map's drawing has, which a patch may name. */
export interface DrawingIds {
  rooms: readonly string[];
  overlays: readonly string[];
}

const OPTION_IDS: ReadonlyArray<keyof DisplayOptions> = ['grid', 'coords', 'lights'];

/**
 * Reveals or hides rooms, switches overlays and display options on a drawn map (ADR-032). Every id must be one the
 * drawing has and every value a boolean: otherwise nothing is applied. Rooms, overlays and options belong to a drawn
 * map only: an image map has areas instead.
 */
export function updateDrawnSettings(
  map: GameMap,
  patch: DrawnPatch,
  ids: DrawingIds,
  now: Date,
): GameMap {
  if (map.source !== 'DRAWING' || !map.drawn)
    throw new DomainError('BUSINESS_RULE_VIOLATION', { details: [{ code: 'NOT_A_DRAWN_MAP' }] });

  const flags = (
    field: 'revealed' | 'overlays',
    given: Record<string, boolean> | undefined,
    allowed: readonly string[],
  ): Record<string, boolean> => {
    if (given === undefined) return map.drawn![field];
    if (typeof given !== 'object' || given === null || Array.isArray(given))
      return invalid([{ field, code: 'INVALID' }]);
    for (const [id, value] of Object.entries(given)) {
      if (!allowed.includes(id)) return invalid([{ field, code: 'UNKNOWN', params: { id } }]);
      if (typeof value !== 'boolean') return invalid([{ field, code: 'INVALID' }]);
    }
    return { ...map.drawn![field], ...given };
  };

  const options = { ...map.drawn.options };
  if (patch.options !== undefined) {
    if (typeof patch.options !== 'object' || patch.options === null)
      return invalid([{ field: 'options', code: 'INVALID' }]);
    for (const [id, value] of Object.entries(patch.options)) {
      if (!OPTION_IDS.includes(id as keyof DisplayOptions))
        return invalid([{ field: 'options', code: 'UNKNOWN', params: { id } }]);
      if (typeof value !== 'boolean') return invalid([{ field: 'options', code: 'INVALID' }]);
      options[id as keyof DisplayOptions] = value;
    }
  }

  return {
    ...map,
    drawn: {
      revealed: flags('revealed', patch.revealed, ids.rooms),
      overlays: flags('overlays', patch.overlays, ids.overlays),
      options,
    },
    updatedAt: now.toISOString(),
  };
}

// ---- areas ----------------------------------------------------------------------------------------

export interface AreaRect {
  column: number;
  row: number;
  width: number;
  height: number;
}

function checkRect(rect: AreaRect, columns: number, rows: number): void {
  const whole = [rect.column, rect.row, rect.width, rect.height].every((value) =>
    Number.isInteger(value),
  );
  if (!whole || rect.width < 1 || rect.height < 1 || rect.column < 0 || rect.row < 0) {
    throw new DomainError('VALIDATION_ERROR', { details: [{ field: 'area', code: 'INVALID' }] });
  }
  if (rect.column + rect.width > columns || rect.row + rect.height > rows) {
    throw new DomainError('BUSINESS_RULE_VIOLATION', {
      details: [{ field: 'area', code: 'OUTSIDE_GRID', params: { columns, rows } }],
    });
  }
}

export function createArea(
  input: AreaRect & { id: string; mapId: string; name: unknown; hidden?: boolean },
  map: GameMap,
  now: Date,
): MapArea {
  const { columns, rows } = gridDimensions(map.width, map.height, map.grid);
  checkRect(input, columns, rows);
  const timestamp = now.toISOString();
  return {
    id: input.id,
    mapId: input.mapId,
    name: cleanName(input.name, 'name', AREA_NAME_MAX, true),
    column: input.column,
    row: input.row,
    width: input.width,
    height: input.height,
    hidden: input.hidden ?? true,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

export function updateArea(
  area: MapArea,
  patch: Partial<AreaRect> & { name?: unknown; hidden?: unknown },
  map: GameMap,
  now: Date,
): MapArea {
  const next: MapArea = {
    ...area,
    name: patch.name === undefined ? area.name : cleanName(patch.name, 'name', AREA_NAME_MAX, true),
    column: patch.column ?? area.column,
    row: patch.row ?? area.row,
    width: patch.width ?? area.width,
    height: patch.height ?? area.height,
    hidden: typeof patch.hidden === 'boolean' ? patch.hidden : area.hidden,
    updatedAt: now.toISOString(),
  };
  const { columns, rows } = gridDimensions(map.width, map.height, map.grid);
  checkRect(next, columns, rows);
  return next;
}

/**
 * After a recalibration: each area is clipped to the new grid, and one that no longer fits at all is
 * removed. Returns what to keep (with its new size) and what to delete.
 */
export function clipAreasToGrid(
  areas: readonly MapArea[],
  columns: number,
  rows: number,
  now: Date,
): { kept: MapArea[]; removedIds: string[] } {
  const kept: MapArea[] = [];
  const removedIds: string[] = [];
  for (const area of areas) {
    const width = Math.min(area.width, columns - area.column);
    const height = Math.min(area.height, rows - area.row);
    if (area.column >= columns || area.row >= rows || width < 1 || height < 1) {
      removedIds.push(area.id);
    } else if (width !== area.width || height !== area.height) {
      kept.push({ ...area, width, height, updatedAt: now.toISOString() });
    } else {
      kept.push(area);
    }
  }
  return { kept, removedIds };
}
