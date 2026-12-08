import { describe, expect, it } from 'vitest';
import {
  clipAreasToGrid,
  coverOf,
  createArea,
  createDungeon,
  createImageMap,
  gridDimensions,
  initialGrid,
  updateArea,
  updateMap,
  validateGrid,
  type GameMap,
} from '../src/map.js';
import { DomainError } from '../src/errors.js';

const now = new Date('2026-11-23T15:00:00.000Z');
const later = new Date('2026-11-23T16:00:00.000Z');

function failure(run: () => unknown): DomainError {
  try {
    run();
  } catch (error) {
    if (error instanceof DomainError) return error;
    throw error;
  }
  throw new Error('expected a DomainError');
}

const aMap = (over: Partial<Parameters<typeof createImageMap>[0]> = {}): GameMap =>
  createImageMap(
    {
      id: 'm-1',
      dungeonId: 'd-1',
      position: 0,
      name: 'Map 1',
      assetId: 'a-1',
      width: 1400,
      height: 1050,
      ...over,
    },
    now,
  );

describe('the grid', () => {
  it('starts at 70 px squares at the corner, and derives the squares, never stores them', () => {
    const map = aMap();
    expect(map.grid).toEqual({ enabled: true, cellSize: 70, offsetX: 0, offsetY: 0 });
    expect(gridDimensions(map.width, map.height, map.grid)).toEqual({ columns: 20, rows: 15 });
    expect(Object.keys(map)).not.toContain('columns');
  });

  it('starts smaller on a tiny image so there is still a grid', () => {
    expect(initialGrid(100, 80).cellSize).toBe(40);
  });

  it('counts only whole squares after the offset', () => {
    expect(
      gridDimensions(1000, 700, { enabled: true, cellSize: 70, offsetX: 30, offsetY: 0 }),
    ).toEqual({ columns: 13, rows: 10 });
  });

  it('refuses a calibration that makes no sense, saying why, with stable codes', () => {
    const grid = { enabled: true, cellSize: 70, offsetX: 0, offsetY: 0 };
    const refuse = (patch: object, width = 1400, height = 1050) =>
      failure(() => validateGrid(width, height, { ...grid, ...patch }));
    expect(refuse({ cellSize: 7 }).details[0]).toMatchObject({
      code: 'CELL_SIZE_RANGE',
      params: { min: 8, max: 1050 },
    });
    expect(refuse({ cellSize: 1100 }).details[0]?.code).toBe('CELL_SIZE_RANGE');
    expect(refuse({ offsetX: -1 }).details[0]?.code).toBe('ORIGIN_OUTSIDE');
    expect(refuse({ offsetY: 1050 }).details[0]?.code).toBe('ORIGIN_OUTSIDE');
    expect(refuse({ cellSize: 8 }, 2000, 2000).details[0]).toMatchObject({
      code: 'GRID_RANGE',
      params: { columns: 250 },
    });
    expect(refuse({ cellSize: 70.5 }).details[0]?.code).toBe('NOT_WHOLE');
    expect(refuse({ cellSize: Number.NaN }).code).toBe('VALIDATION_ERROR');
    expect(refuse({ cellSize: 'big' }).code).toBe('VALIDATION_ERROR');
  });

  it('accepts the edges of the range', () => {
    const grid = { enabled: true, offsetX: 0, offsetY: 0 };
    expect(validateGrid(1600, 1600, { ...grid, cellSize: 8 })).toEqual({ columns: 200, rows: 200 });
    expect(validateGrid(100, 100, { ...grid, cellSize: 100 })).toEqual({ columns: 1, rows: 1 });
  });
});

describe('maps and dungeons', () => {
  it('creates a dungeon with a clean name and no campaign', () => {
    expect(createDungeon({ id: 'd-1', name: '  The Keep ', position: 2 }, now)).toMatchObject({
      name: 'The Keep',
      position: 2,
    });
  });

  it('creates a map with a GM-only name and a separate player-facing caption', () => {
    const map = aMap({ name: ' Vault of the lich ', caption: 'The cellar' });
    expect(map).toMatchObject({
      name: 'Vault of the lich',
      caption: 'The cellar',
      source: 'IMAGE',
      playerAssetId: null,
    });
    expect(aMap().caption).toBe('');
  });

  it('bounds the names', () => {
    expect(failure(() => aMap({ name: '' })).details).toEqual([
      { field: 'name', code: 'REQUIRED' },
    ]);
    expect(failure(() => aMap({ name: 'x'.repeat(81) })).details[0]).toMatchObject({
      field: 'name',
      code: 'TOO_LONG',
    });
    expect(failure(() => aMap({ caption: 'x'.repeat(81) })).details[0]).toMatchObject({
      field: 'caption',
      code: 'TOO_LONG',
    });
    expect(failure(() => createDungeon({ id: 'd', name: '   ', position: 0 }, now)).code).toBe(
      'VALIDATION_ERROR',
    );
  });

  it('updates without touching what was not asked, and records when', () => {
    const map = aMap();
    const next = updateMap(map, { caption: 'New', grid: { cellSize: 100, offsetX: 10 } }, later);
    expect(next).toMatchObject({
      name: 'Map 1',
      caption: 'New',
      grid: { enabled: true, cellSize: 100, offsetX: 10, offsetY: 0 },
      updatedAt: later.toISOString(),
    });
    expect(map.caption).toBe('');
  });

  it('refuses a bad calibration in a patch and leaves the map as it was', () => {
    const map = aMap();
    expect(failure(() => updateMap(map, { grid: { cellSize: 3 } }, later)).code).toBe(
      'BUSINESS_RULE_VIOLATION',
    );
    expect(map.grid.cellSize).toBe(70);
  });
});

describe('areas', () => {
  const map = aMap(); // 20 x 15 squares

  it('creates a hidden area by default, inside the grid', () => {
    const area = createArea(
      { id: 'a-1', mapId: 'm-1', name: 'Vault', column: 3, row: 5, width: 4, height: 3 },
      map,
      now,
    );
    expect(area).toMatchObject({
      name: 'Vault',
      hidden: true,
      column: 3,
      row: 5,
      width: 4,
      height: 3,
    });
  });

  it('refuses an area outside the grid or with a nonsense size', () => {
    const make = (rect: object) =>
      failure(() =>
        createArea(
          { id: 'a', mapId: 'm', name: 'x', column: 0, row: 0, width: 1, height: 1, ...rect },
          map,
          now,
        ),
      );
    expect(make({ column: 18, width: 3 }).details[0]).toMatchObject({
      code: 'OUTSIDE_GRID',
      params: { columns: 20, rows: 15 },
    });
    expect(make({ row: 14, height: 2 }).code).toBe('BUSINESS_RULE_VIOLATION');
    for (const bad of [
      { width: 0 },
      { height: -1 },
      { column: -1 },
      { width: 1.5 },
      { row: Number.NaN },
    ])
      expect(make(bad).code, JSON.stringify(bad)).toBe('VALIDATION_ERROR');
    expect(make({ name: '' }).code).toBe('VALIDATION_ERROR');
  });

  it('updates an area and keeps it inside the grid', () => {
    const area = createArea(
      { id: 'a-1', mapId: 'm-1', name: 'Vault', column: 0, row: 0, width: 2, height: 2 },
      map,
      now,
    );
    expect(updateArea(area, { hidden: false, width: 5 }, map, later)).toMatchObject({
      hidden: false,
      width: 5,
      name: 'Vault',
    });
    expect(failure(() => updateArea(area, { column: 19, width: 5 }, map, later)).code).toBe(
      'BUSINESS_RULE_VIOLATION',
    );
  });

  it('turns a hidden area into a cover that names nothing', () => {
    const area = createArea(
      { id: 'a-1', mapId: 'm-1', name: 'Secret vault', column: 3, row: 5, width: 4, height: 3 },
      map,
      now,
    );
    const cover = coverOf(area);
    expect(cover).toEqual({ column: 3, row: 5, width: 4, height: 3 });
    expect(JSON.stringify(cover)).not.toMatch(/Secret|vault|a-1|m-1/);
  });

  it('clips areas to a smaller grid and drops the ones that no longer fit', () => {
    const at = (id: string, column: number, row: number, width: number, height: number) =>
      createArea({ id, mapId: 'm-1', name: id, column, row, width, height }, map, now);
    const { kept, removedIds } = clipAreasToGrid(
      [at('inside', 0, 0, 2, 2), at('edge', 8, 3, 5, 2), at('gone', 12, 12, 2, 2)],
      10,
      10,
      later,
    );
    expect(removedIds).toEqual(['gone']);
    expect(kept.map((a) => [a.id, a.width, a.height])).toEqual([
      ['inside', 2, 2],
      ['edge', 2, 2],
    ]);
    expect(kept[1]!.updatedAt).toBe(later.toISOString());
    expect(kept[0]!.updatedAt).toBe(now.toISOString());
  });
});
