import { describe, expect, it } from 'vitest';
import {
  createDrawnMap,
  createImageMap,
  defaultDrawnSettings,
  spawnOnGrid,
  updateDrawnSettings,
} from '../src/map.js';
import { DomainError } from '../src/errors.js';

const now = new Date('2026-11-28T10:00:00.000Z');
const base = {
  id: 'm-1',
  dungeonId: 'd-1',
  position: 0,
  name: 'The tower',
  caption: 'Ground floor',
  drawingRef: 'fictional/rooms',
  width: 1660,
  height: 880,
  cellSize: 40,
};

const refusal = (work: () => unknown): DomainError => {
  try {
    work();
  } catch (error) {
    if (error instanceof DomainError) return error;
    throw error;
  }
  throw new Error('It was not refused.');
};

describe('the spawn square on a calibrated grid', () => {
  const grid = (cellSize: number, offsetX = 0, offsetY = 0) => ({
    enabled: true,
    cellSize,
    offsetX,
    offsetY,
  });
  const on = (cellSize: number, offsetX = 0, offsetY = 0) =>
    spawnOnGrid([4, 5], 40, { width: 1660, height: 880, grid: grid(cellSize, offsetX, offsetY) });

  it('is the spawn square itself on the grid the drawing proposed', () => {
    expect(on(40)).toEqual({ column: 4, row: 5 });
  });

  it('is the square holding the same spot of the picture on a coarser, finer or shifted grid', () => {
    expect(on(80)).toEqual({ column: 2, row: 2 });
    expect(on(20)).toEqual({ column: 9, row: 11 });
    expect(on(40, 20, 0)).toEqual({ column: 4, row: 5 });
    expect(on(40, 60, 0)).toEqual({ column: 3, row: 5 });
  });

  it('stays inside the grid when the grid leaves the spot out', () => {
    expect(spawnOnGrid([40, 20], 40, { width: 1660, height: 880, grid: grid(400) })).toEqual({
      column: 3,
      row: 1,
    });
    expect(on(40, 400, 0).column).toBe(0);
  });
});

describe('a drawn map', () => {
  it('names its drawing, has no picture and starts with nothing revealed or switched on', () => {
    const map = createDrawnMap(base, now);
    expect(map.source).toBe('DRAWING');
    expect(map.drawingRef).toBe('fictional/rooms');
    expect(map.backgroundAssetId).toBeNull();
    expect(map.playerAssetId).toBeNull();
    expect(map.drawn).toEqual(defaultDrawnSettings());
    expect(map.drawn).toEqual({
      revealed: {},
      overlays: {},
      options: { grid: true, coords: true, lights: true },
    });
    expect(map.grid).toEqual({ enabled: true, cellSize: 40, offsetX: 0, offsetY: 0 });
  });

  it('requires a drawing reference', () => {
    for (const drawingRef of ['', '   ', undefined, 7]) {
      const error = refusal(() => createDrawnMap({ ...base, drawingRef } as never, now));
      expect(error.code).toBe('VALIDATION_ERROR');
      expect(error.details).toEqual([{ field: 'drawingRef', code: 'REQUIRED' }]);
    }
  });

  it('keeps the settings it is given and refuses ones that are not booleans', () => {
    const map = createDrawnMap(
      {
        ...base,
        settings: {
          revealed: { hall: true },
          overlays: { barricade: true },
          options: { grid: false, coords: true, lights: true },
        },
      },
      now,
    );
    expect(map.drawn?.revealed).toEqual({ hall: true });
    expect(map.drawn?.options.grid).toBe(false);
    const error = refusal(() =>
      createDrawnMap({ ...base, settings: { revealed: { hall: 'yes' } } } as never, now),
    );
    expect(error.code).toBe('VALIDATION_ERROR');
  });

  it('is not what an image map is: an image map has no drawing settings', () => {
    const image = createImageMap(
      {
        id: 'm-2',
        dungeonId: 'd-1',
        position: 1,
        name: 'Cellar',
        assetId: 'a-1',
        width: 700,
        height: 700,
      },
      now,
    );
    expect(image.source).toBe('IMAGE');
    expect(image.drawn).toBeNull();
    expect(image.drawingRef).toBeNull();
  });
});

describe('changing what the GM has set on a drawn map', () => {
  const known = { rooms: ['hall', 'annex', 'vault'], overlays: ['barricade'] };
  const drawn = () => createDrawnMap(base, now);
  const later = new Date('2026-11-28T11:00:00.000Z');

  it('reveals a room, switches an overlay and an option, and leaves the rest as it was', () => {
    const next = updateDrawnSettings(
      drawn(),
      { revealed: { hall: true }, overlays: { barricade: true }, options: { lights: false } },
      known,
      later,
    );
    expect(next.drawn).toEqual({
      revealed: { hall: true },
      overlays: { barricade: true },
      options: { grid: true, coords: true, lights: false },
    });
    expect(next.updatedAt).toBe(later.toISOString());
    const again = updateDrawnSettings(
      next,
      { revealed: { annex: true, hall: false } },
      known,
      later,
    );
    expect(again.drawn?.revealed).toEqual({ hall: false, annex: true });
    expect(again.drawn?.overlays).toEqual({ barricade: true });
  });

  it('does not change the map it was given', () => {
    const map = drawn();
    updateDrawnSettings(map, { revealed: { hall: true } }, known, later);
    expect(map.drawn).toEqual(defaultDrawnSettings());
  });

  it('refuses a room, an overlay or an option the drawing does not have, and a value that is not on or off', () => {
    const cases: Array<[unknown, string]> = [
      [{ revealed: { cellar: true } }, 'revealed'],
      [{ overlays: { portcullis: true } }, 'overlays'],
      [{ options: { fog: true } }, 'options'],
      [{ revealed: { hall: 'yes' } }, 'revealed'],
      [{ options: { grid: 1 } }, 'options'],
      [{ overlays: { hall: true } }, 'overlays'], // a room id is not an overlay id
    ];
    for (const [patch, field] of cases) {
      const error = refusal(() => updateDrawnSettings(drawn(), patch as never, known, later));
      expect(error.code, JSON.stringify(patch)).toBe('VALIDATION_ERROR');
      expect(error.details?.[0]?.field, JSON.stringify(patch)).toBe(field);
    }
  });

  it('refuses an image map: it has areas, not rooms, overlays or options', () => {
    const image = createImageMap(
      {
        id: 'i-1',
        dungeonId: 'd-1',
        position: 0,
        name: 'Cellar',
        assetId: 'a',
        width: 700,
        height: 420,
      },
      now,
    );
    for (const patch of [
      { revealed: { hall: true } },
      { overlays: { barricade: true } },
      { options: { grid: false } },
    ]) {
      const error = refusal(() => updateDrawnSettings(image, patch, known, later));
      expect(error.code).toBe('BUSINESS_RULE_VIOLATION');
      expect(error.details?.[0]?.code).toBe('NOT_A_DRAWN_MAP');
    }
  });
});
