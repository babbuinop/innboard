import { describe, expect, it } from 'vitest';
import {
  activeMapRequestSchema,
  createAreaRequestSchema,
  createMapQuerySchema,
  gmMapsModuleSchema,
  patchAreaRequestSchema,
  patchMapRequestSchema,
  tableMapsModuleSchema,
} from '../src/maps.js';

const tableMap = {
  id: 'm-1',
  caption: 'The cellar',
  width: 1400,
  height: 1050,
  columns: 20,
  rows: 15,
  grid: { enabled: true, cellSize: 70, offsetX: 0, offsetY: 0 },
  imageUrl: '/api/v1/maps/m-1/image?k=abcdef012345',
  covers: [{ column: 3, row: 5, width: 4, height: 3 }],
  unavailable: false,
};

describe('what the table may receive', () => {
  it('accepts the active map, or nothing', () => {
    expect(tableMapsModuleSchema.safeParse({ map: tableMap }).success).toBe(true);
    expect(tableMapsModuleSchema.safeParse({ map: null }).success).toBe(true);
  });

  it('REFUSES any extra field: a name, an area name or identifier, a storage key, a list of other maps', () => {
    for (const extra of [
      { name: 'Vault of the lich' },
      { storageKey: 'images/x.png' },
      { areas: [] },
      { dungeonId: 'd' },
      { originalUrl: '/x' },
    ]) {
      expect(
        tableMapsModuleSchema.safeParse({ map: { ...tableMap, ...extra } }).success,
        JSON.stringify(extra),
      ).toBe(false);
    }
    expect(tableMapsModuleSchema.safeParse({ map: tableMap, dungeons: [] }).success).toBe(false);
    expect(
      tableMapsModuleSchema.safeParse({
        map: { ...tableMap, covers: [{ column: 1, row: 1, width: 1, height: 1, name: 'Vault' }] },
      }).success,
    ).toBe(false);
    expect(
      tableMapsModuleSchema.safeParse({
        map: { ...tableMap, covers: [{ column: 1, row: 1, width: 1, height: 1, id: 'a-1' }] },
      }).success,
    ).toBe(false);
  });
});

describe('what the GM may receive', () => {
  it('accepts every dungeon with its maps and areas', () => {
    const gm = {
      activeMapId: 'm-1',
      dungeons: [
        {
          id: 'd-1',
          name: 'Keep',
          position: 0,
          maps: [
            {
              id: 'm-1',
              name: 'Map 1',
              caption: '',
              position: 0,
              width: 1400,
              height: 1050,
              columns: 20,
              rows: 15,
              grid: { enabled: true, cellSize: 70, offsetX: 0, offsetY: 0 },
              source: 'IMAGE',
              hasPlayerVersion: false,
              large: false,
              areas: [
                { id: 'a-1', name: 'Vault', column: 0, row: 0, width: 1, height: 1, hidden: true },
              ],
              drawn: null,
              originalUrl: '/api/v1/maps/m-1/image?variant=original&k=abc',
              playerUrl: null,
              error: null,
            },
          ],
        },
      ],
    };
    expect(gmMapsModuleSchema.safeParse(gm).success).toBe(true);
  });
});

describe('requests', () => {
  it('refuse unknown fields, so a typo is an error and not a silent no-op', () => {
    expect(patchMapRequestSchema.safeParse({ nmae: 'x' }).success).toBe(false);
    expect(patchMapRequestSchema.safeParse({ grid: { cellSize: 70, colour: 'red' } }).success).toBe(
      false,
    );
    expect(
      createAreaRequestSchema.safeParse({
        name: 'a',
        column: 0,
        row: 0,
        width: 1,
        height: 1,
        id: 'forced',
      }).success,
    ).toBe(false);
    expect(
      createMapQuerySchema.safeParse({ name: 'x', dungeonId: 'd', campaignId: 'c' }).success,
    ).toBe(false);
  });

  it('accept a partial grid and a partial area', () => {
    expect(patchMapRequestSchema.safeParse({ grid: { offsetX: 12 } }).success).toBe(true);
    expect(patchAreaRequestSchema.safeParse({ hidden: false }).success).toBe(true);
    expect(patchAreaRequestSchema.safeParse({}).success).toBe(true);
  });

  it('require whole numbers for positions and sizes', () => {
    expect(
      createAreaRequestSchema.safeParse({ name: 'a', column: 0.5, row: 0, width: 1, height: 1 })
        .success,
    ).toBe(false);
    expect(patchMapRequestSchema.safeParse({ grid: { cellSize: '70' } }).success).toBe(false);
  });

  it('the active map is an id or null', () => {
    expect(activeMapRequestSchema.safeParse({ mapId: null }).success).toBe(true);
    expect(activeMapRequestSchema.safeParse({ mapId: 'm-1' }).success).toBe(true);
    expect(activeMapRequestSchema.safeParse({}).success).toBe(false);
    expect(activeMapRequestSchema.safeParse({ mapId: 5 }).success).toBe(false);
  });
});
