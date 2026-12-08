import { stat } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { PackError } from './errors.js';
import { drawingKit } from './kit.js';
import { FH, FW, S } from './primitives.js';
import { renderLevel } from './render.js';
import type {
  Drawing,
  DrawnMapState,
  DrawingTexts,
  Floor,
  OverlayInfo,
  RenderedDrawing,
  Viewer,
} from './types.js';

/** A rectangle in drawing units, in the picture as it is rendered. */
export interface PictureRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface AreaInfo {
  id: string;
  label: string;
  /** Where the room is in the picture, one rectangle for each of its floors. */
  rects: PictureRect[];
}

/** What the GM's panels need to know about a drawing, without drawing it. */
/** GM-only: it carries room and overlay labels. Never forward it to a table device. */
export interface DrawingInfo {
  id: string;
  /** The grid the drawing proposes: columns, rows, and the size of one square in drawing units. */
  columns: number;
  rows: number;
  squareSize: number;
  /** The size of the GM's picture, in drawing units: its viewBox is `0 0 width height`. */
  width: number;
  height: number;
  /** The square new tokens appear on: column, row. */
  spawn: [number, number];
  areas: AreaInfo[];
  overlays: OverlayInfo[];
}

export interface LoadedPack {
  /** The ids of the drawings the pack provides, in the order it lists them. */
  drawingIds(): string[];
  /** Throws a `DRAWING_UNAVAILABLE` error for an unknown or malformed drawing. */
  describe(id: string): DrawingInfo;
  /** Throws a `DRAWING_UNAVAILABLE` error for an unknown drawing or one whose code throws. */
  render(id: string, state: DrawnMapState, viewer: Viewer, texts: DrawingTexts): RenderedDrawing;
}

export interface LoadPackOptions {
  /** The entry module inside the pack folder. Defaults to `index.js`. */
  entry?: string;
}

let loads = 0;

/**
 * Loads a campaign's pack code: the entry module of the pack folder must export `drawings({ draw })`
 * (as its default export or by that name), the contract unchanged. Any failure becomes a
 * `PACK_UNAVAILABLE` error; a bad drawing only fails when that drawing is asked for.
 *
 * Pack code is as trusted as the GM's own files and runs in this process (ADR-032). Call this when a campaign
 * opens, never in the middle of a session: reopening the campaign loads the edited file again.
 */
export async function loadPack(folder: string, options: LoadPackOptions = {}): Promise<LoadedPack> {
  const entry = path.resolve(folder, options.entry ?? 'index.js');
  let table: unknown;
  try {
    if (!(await stat(entry)).isFile()) throw new Error('the pack entry is not a file');
    // A new query string per load: reopening the campaign must run the edited file, not the module cache's copy.
    const module: unknown = await import(
      /* @vite-ignore */ `${pathToFileURL(entry).href}?load=${++loads}`
    );
    const factory = pickFactory(module);
    table = await factory({ draw: drawingKit() });
  } catch (cause) {
    throw new PackError('PACK_UNAVAILABLE', 'The campaign pack could not be loaded', { cause });
  }
  if (typeof table !== 'object' || table === null || Array.isArray(table)) {
    throw new PackError(
      'PACK_UNAVAILABLE',
      'The campaign pack did not return its drawings as an object',
    );
  }
  const drawings = new Map(Object.entries(table as Record<string, unknown>));

  const drawingOf = (id: string): Drawing => {
    const drawing = drawings.get(id);
    if (!isDrawing(drawing))
      throw new PackError('DRAWING_UNAVAILABLE', 'The drawing is missing or malformed');
    return drawing;
  };

  return {
    drawingIds: () => [...drawings.keys()],
    describe(id) {
      const d = drawingOf(id);
      try {
        return {
          id,
          // Fixed by the toolkit for every drawing today (FW, FH, S); the drawing may propose its own later.
          columns: FW,
          rows: FH,
          squareSize: S,
          width: FW * S + 1.5 * S,
          height: FH * S + 2 * S,
          spawn: d.spawn,
          areas: d.regions.map((r) => ({
            id: r.id,
            label: d.labels?.[r.id] ?? r.id,
            rects: pictureRects(r.floors),
          })),
          overlays: (d.reveals ?? []).map((o) => ({ id: o.id, label: o.label })),
        };
      } catch (cause) {
        throw new PackError('DRAWING_UNAVAILABLE', 'The drawing is malformed', { cause });
      }
    },
    render(id, state, viewer, texts) {
      const d = drawingOf(id);
      const dictionary: Record<string, string> = {
        'maps.stairUp': texts.stairUp,
        'maps.stairDown': texts.stairDown,
        'maps.gridCaption': texts.gridCaption,
        'maps.ariaLabel': texts.ariaLabel,
      };
      try {
        return renderLevel(d, state, viewer, (key) => dictionary[key] ?? key);
      } catch (cause) {
        throw new PackError('DRAWING_UNAVAILABLE', 'The drawing could not be rendered', { cause });
      }
    },
  };
}

/**
 * Floors, in the drawing's squares, as rectangles of the picture: the level is drawn one square in from the
 * picture's corner (`renderLevel`). A floor that is not made of numbers covers nothing.
 */
function pictureRects(floors: Floor[]): PictureRect[] {
  return floors
    .map(([column, row, width, height]) => ({
      x: (column + 1) * S,
      y: (row + 1) * S,
      width: width * S,
      height: height * S,
    }))
    .filter((rect) => Object.values(rect).every(Number.isFinite));
}

type Factory = (sdk: { draw: ReturnType<typeof drawingKit> }) => unknown;

function pickFactory(module: unknown): Factory {
  const m = module as { default?: unknown; drawings?: unknown };
  const factory = typeof m.default === 'function' ? m.default : m.drawings;
  if (typeof factory !== 'function')
    throw new Error('the pack entry exports no drawings() function');
  return factory as Factory;
}

function isDrawing(value: unknown): value is Drawing {
  if (typeof value !== 'object' || value === null) return false;
  const d = value as Partial<Drawing>;
  return (
    Array.isArray(d.regions) &&
    Array.isArray(d.connections) &&
    typeof d.draw === 'object' &&
    d.draw !== null &&
    typeof d.layers === 'function' &&
    typeof d.seed === 'number' &&
    Array.isArray(d.spawn)
  );
}
