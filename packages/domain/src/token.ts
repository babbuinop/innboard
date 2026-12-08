import type { BaseEntity } from './entities.js';
import type { DeviceClass } from './enums.js';
import { DomainError } from './errors.js';
import type { Character } from './character.js';
import type { CharacterId, MapId, TokenDefinitionId, TokenInstanceId } from './ids.js';

export const TOKEN_NAME_MAX = 60;
export const TOKEN_GLYPH_MAX = 3;
export const MAX_INSTANCES_PER_REQUEST = 20;
export const MAX_INSTANCES_PER_MAP = 200;
export const DEFAULT_TOKEN_COLOR = '#b23a3a';

/** Colours given to player characters in turn, so neighbours on the map are easy to tell apart. */
export const PC_COLORS = [
  '#2f6fb3',
  '#2f9a5a',
  '#c9892b',
  '#8a4fb3',
  '#b3436b',
  '#2b9aa3',
  '#7a8a2f',
  '#b36a3a',
] as const;

const COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

/**
 * What identical tokens share (ADR-018). N goblins are one definition and N instances. It is position
 * only: hit points and initiative belong to the Encounter module.
 */
export interface TokenDefinition extends BaseEntity {
  id: TokenDefinitionId;

  name: string;
  /** Short text drawn on the token. */
  glyph: string;
  /** `#rrggbb`. */
  color: string;
  /** Set when the definition is a player character's token. */
  characterId: CharacterId | null;
  /** Whether the TV writes the name under every visible instance. Off by default; the GM's choice, per definition. */
  nameOnTv: boolean;
  /** The number the next instance gets. It only grows: numbers are never reused (ADR-026). */
  nextNumber: number;
}

/** One placement of a definition on a map, at a grid square. */
export interface TokenInstance extends BaseEntity {
  id: TokenInstanceId;
  definitionId: TokenDefinitionId;
  mapId: MapId;
  number: number;
  column: number;
  row: number;
  /** A hidden instance exists only for the GM. */
  hidden: boolean;
}

function invalid(field: string, code: string, params?: Record<string, number>): never {
  throw new DomainError('VALIDATION_ERROR', { details: [{ field, code, params }] });
}

function cleanName(value: unknown): string {
  if (typeof value !== 'string') return invalid('name', 'REQUIRED');
  const name = value.replace(/\s+/g, ' ').trim();
  if (name.length === 0) return invalid('name', 'REQUIRED');
  if ([...name].length > TOKEN_NAME_MAX)
    return invalid('name', 'TOO_LONG', { max: TOKEN_NAME_MAX });
  return name;
}

function cleanGlyph(value: unknown): string {
  if (typeof value !== 'string') return invalid('glyph', 'REQUIRED');
  const glyph = value.trim();
  if (glyph.length === 0) return invalid('glyph', 'REQUIRED');
  if ([...glyph].length > TOKEN_GLYPH_MAX)
    return invalid('glyph', 'TOO_LONG', { max: TOKEN_GLYPH_MAX });
  return glyph;
}

function cleanColor(value: unknown): string {
  if (typeof value !== 'string' || !COLOR_PATTERN.test(value)) return invalid('color', 'INVALID');
  return value.toLowerCase();
}

/** The first letter, upper case: what a token shows when the GM did not choose a glyph. */
export function defaultGlyph(name: string): string {
  const first = [...name.trim()][0] ?? '?';
  return first.toUpperCase();
}

export function createDefinition(
  input: { id: string; name: unknown; glyph?: unknown; color?: unknown; nameOnTv?: boolean },
  now: Date,
): TokenDefinition {
  const name = cleanName(input.name);
  const timestamp = now.toISOString();
  return {
    id: input.id,
    name,
    glyph: input.glyph === undefined ? defaultGlyph(name) : cleanGlyph(input.glyph),
    color: input.color === undefined ? DEFAULT_TOKEN_COLOR : cleanColor(input.color),
    characterId: null,
    nameOnTv: input.nameOnTv === true,
    nextNumber: 1,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

/**
 * The palette index for the next player character: the first colour no existing PC token uses, so a
 * deleted character never makes two neighbours alike. Only a full palette repeats (the count wraps).
 */
export function nextPcColorIndex(usedColors: readonly string[]): number {
  const used = new Set(usedColors.map((color) => color.toLowerCase()));
  const free = PC_COLORS.findIndex((color) => !used.has(color.toLowerCase()));
  return free === -1 ? usedColors.length : free;
}

/** The token of a player character: named after it, and coloured by `colorIndex` in the palette. */
export function createPcDefinition(
  input: { id: string; character: Character; colorIndex: number },
  now: Date,
): TokenDefinition {
  return {
    ...createDefinition(
      {
        id: input.id,
        name: input.character.name,
        color: PC_COLORS[input.colorIndex % PC_COLORS.length],
      },
      now,
    ),
    characterId: input.character.id,
  };
}

export function updateDefinition(
  definition: TokenDefinition,
  patch: { name?: unknown; glyph?: unknown; color?: unknown; nameOnTv?: unknown },
  now: Date,
): TokenDefinition {
  if (patch.nameOnTv !== undefined && typeof patch.nameOnTv !== 'boolean')
    return invalid('nameOnTv', 'INVALID');
  if (
    definition.characterId !== null &&
    patch.name !== undefined &&
    patch.name !== definition.name
  ) {
    // A PC is named by its character, so the two can never disagree. Sending the same name back
    // (a form that submits the whole definition) is not a rename.
    throw new DomainError('BUSINESS_RULE_VIOLATION', {
      details: [{ field: 'name', code: 'NAMED_BY_CHARACTER' }],
    });
  }
  return {
    ...definition,
    name: patch.name === undefined ? definition.name : cleanName(patch.name),
    glyph: patch.glyph === undefined ? definition.glyph : cleanGlyph(patch.glyph),
    color: patch.color === undefined ? definition.color : cleanColor(patch.color),
    nameOnTv: patch.nameOnTv === undefined ? definition.nameOnTv : patch.nameOnTv,
    updatedAt: now.toISOString(),
  };
}

/** Follows a character's rename. */
export function renameDefinitionAfterCharacter(
  definition: TokenDefinition,
  name: string,
  now: Date,
): TokenDefinition {
  return { ...definition, name, updatedAt: now.toISOString() };
}

/** "Goblin 3" for one of several; just the name for a player character. */
export function instanceLabel(definition: TokenDefinition, instance: TokenInstance): string {
  return definition.characterId !== null
    ? definition.name
    : `${definition.name} ${instance.number}`;
}

// ---- placing and moving ---------------------------------------------------------------------------

function whole(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value);
}

function outsideGrid(columns: number, rows: number): never {
  throw new DomainError('BUSINESS_RULE_VIOLATION', {
    details: [{ field: 'position', code: 'OUTSIDE_GRID', params: { columns, rows } }],
  });
}

export interface PlaceRequest {
  column: unknown;
  row: unknown;
  hidden?: boolean;
  count?: unknown;
}

/**
 * Makes `count` numbered instances of a definition, on consecutive squares in reading order from the
 * given one. Nothing is returned if any of them would leave the grid. The definition comes back with its
 * counter advanced; numbers are never reused.
 */
export function placeInstances(
  definition: TokenDefinition,
  request: PlaceRequest,
  context: {
    mapId: string;
    columns: number;
    rows: number;
    /** How many instances of this definition the map already has. */
    alreadyOnMap: number;
    /** Called once per instance, after the request has been checked. */
    nextId: () => string;
  },
  now: Date,
): { definition: TokenDefinition; instances: TokenInstance[] } {
  const count = request.count === undefined ? 1 : request.count;
  if (!whole(count) || count < 1 || count > MAX_INSTANCES_PER_REQUEST) {
    return invalid('count', 'INVALID', { max: MAX_INSTANCES_PER_REQUEST });
  }
  if (!whole(request.column) || !whole(request.row)) return invalid('position', 'INVALID');
  if (definition.characterId !== null) {
    if (count !== 1) return invalid('count', 'INVALID', { max: 1 });
    if (context.alreadyOnMap > 0) {
      throw new DomainError('CONFLICT', {
        details: [{ field: 'definitionId', code: 'PC_ALREADY_PLACED' }],
      });
    }
  }

  const timestamp = now.toISOString();
  const instances: TokenInstance[] = [];
  let column = request.column;
  let row = request.row;
  for (let index = 0; index < count; index++) {
    if (column < 0 || row < 0 || column >= context.columns || row >= context.rows)
      outsideGrid(context.columns, context.rows);
    instances.push({
      id: context.nextId(),
      definitionId: definition.id,
      mapId: context.mapId,
      number: definition.nextNumber + index,
      column,
      row,
      hidden: request.hidden ?? false,
      createdAt: timestamp,
      updatedAt: timestamp,
    });
    column += 1;
    if (column >= context.columns) {
      column = 0;
      row += 1;
    }
  }
  return {
    definition: { ...definition, nextNumber: definition.nextNumber + count, updatedAt: timestamp },
    instances,
  };
}

export function moveInstance(
  instance: TokenInstance,
  to: { column: unknown; row: unknown },
  grid: { columns: number; rows: number },
  now: Date,
): TokenInstance {
  if (!whole(to.column) || !whole(to.row)) return invalid('position', 'INVALID');
  if (to.column < 0 || to.row < 0 || to.column >= grid.columns || to.row >= grid.rows)
    outsideGrid(grid.columns, grid.rows);
  return { ...instance, column: to.column, row: to.row, updatedAt: now.toISOString() };
}

export function setInstanceHidden(
  instance: TokenInstance,
  hidden: boolean,
  now: Date,
): TokenInstance {
  return { ...instance, hidden, updatedAt: now.toISOString() };
}

/**
 * After a recalibration: a token that is now outside the grid is pulled to the nearest square, so no
 * piece is lost. Returns only the instances that changed.
 */
export function clampInstances(
  instances: readonly TokenInstance[],
  grid: { columns: number; rows: number },
  now: Date,
): TokenInstance[] {
  const changed: TokenInstance[] = [];
  for (const instance of instances) {
    const column = Math.min(instance.column, grid.columns - 1);
    const row = Math.min(instance.row, grid.rows - 1);
    if (column !== instance.column || row !== instance.row)
      changed.push({ ...instance, column, row, updatedAt: now.toISOString() });
  }
  return changed;
}

// ---- who may move what ----------------------------------------------------------------------------

/** Who asks to move a token. It is always built from the session, never from the request (ADR-026). */
export type TokenActor =
  { kind: 'GM' } | { kind: 'DEVICE'; deviceClass: DeviceClass; characterId: CharacterId | null };

/**
 * Decides whether an actor may move an instance, or throws. The caller passes `null` when the instance
 * does not exist.
 *
 * For anyone but the GM a hidden instance, an instance on a map the table is not showing, and an
 * instance that does not exist all answer `NOT_FOUND`, so none can be told from the others. A `DISPLAY`
 * is refused before the instance is looked at, so it learns nothing either.
 */
export function authorizeMove(
  actor: TokenActor,
  target: { definition: TokenDefinition; instance: TokenInstance } | null,
  activeMapId: string | null,
): { definition: TokenDefinition; instance: TokenInstance } {
  if (actor.kind === 'GM') {
    if (!target) throw new DomainError('NOT_FOUND');
    return target;
  }
  if (actor.deviceClass === 'DISPLAY') throw new DomainError('FORBIDDEN');
  if (!target || target.instance.hidden || target.instance.mapId !== activeMapId) {
    throw new DomainError('NOT_FOUND');
  }
  const { characterId } = target.definition;
  // The tablet moves any character's token; a phone only that of the character its device holds (ADR-034).
  if (
    characterId === null ||
    (actor.deviceClass === 'PLAYER' && characterId !== actor.characterId)
  ) {
    throw new DomainError('FORBIDDEN');
  }
  return target;
}
