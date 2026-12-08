import { describe, expect, it } from 'vitest';
import {
  createDrawnMapRequestSchema,
  gmMapSchema,
  patchDrawnRequestSchema,
  tableMapSchema,
} from '../src/maps.js';

const grid = { enabled: true, cellSize: 40, offsetX: 0, offsetY: 0 };

describe('the contracts of a drawn map', () => {
  it('lets the GM see which kind of map each one is', () => {
    const map = {
      id: 'm-1',
      name: 'Tower',
      caption: 'Ground floor',
      position: 0,
      width: 1660,
      height: 880,
      columns: 41,
      rows: 22,
      grid,
      source: 'DRAWING',
      hasPlayerVersion: false,
      large: false,
      areas: [],
      drawn: {
        rooms: [
          {
            id: 'hall',
            label: 'Entrance hall',
            revealed: true,
            rects: [{ x: 80, y: 80, width: 200, height: 120 }],
          },
        ],
        overlays: [{ id: 'barricade', label: 'Barricade', on: false }],
        options: { grid: true, coords: true, lights: false },
      },
      originalUrl: '/api/v1/campaigns/c/maps/m-1/drawing.svg?k=0123456789abcdef',
      playerUrl: null,
      error: null,
    };
    expect(gmMapSchema.parse(map).source).toBe('DRAWING');
    expect(gmMapSchema.safeParse({ ...map, source: 'PHOTO' }).success).toBe(false);
    expect(gmMapSchema.safeParse({ ...map, source: undefined }).success).toBe(false);
  });

  it('still refuses anything extra on what the table receives, drawn map or not', () => {
    const table = {
      id: 'm-1',
      caption: 'Ground floor',
      width: 1660,
      height: 880,
      columns: 41,
      rows: 22,
      grid,
      imageUrl: '/api/v1/campaigns/c/maps/m-1/drawing.svg?k=0123456789abcdef',
      covers: [],
      unavailable: false,
    };
    expect(tableMapSchema.safeParse(table).success).toBe(true);
    for (const extra of [
      { drawingRef: 'x' },
      { overlays: {} },
      { revealed: {} },
      { source: 'DRAWING' },
      { rects: [] },
    ])
      expect(tableMapSchema.safeParse({ ...table, ...extra }).success).toBe(false);
  });

  it('creates a drawn map from a drawing id, a name and a caption, and from nothing else', () => {
    const ok = { name: 'Tower', caption: 'Ground floor', dungeonId: 'd-1', drawingRef: 'a/b' };
    expect(createDrawnMapRequestSchema.safeParse(ok).success).toBe(true);
    expect(
      createDrawnMapRequestSchema.safeParse({
        ...ok,
        settings: {
          revealed: { hall: true },
          options: { grid: true, coords: false, lights: true },
        },
      }).success,
    ).toBe(true);
    for (const bad of [
      { ...ok, drawingRef: '' },
      { ...ok, extra: 1 },
      { ...ok, settings: { revealed: { hall: 'yes' } } },
      { name: 'x', dungeonId: 'd-1' },
    ])
      expect(createDrawnMapRequestSchema.safeParse(bad).success).toBe(false);
  });
});

describe('the command that switches a drawn map', () => {
  it('takes rooms, overlays and options, each optional, and nothing else', () => {
    for (const ok of [
      {},
      { revealed: { hall: true } },
      { overlays: { barricade: false } },
      { options: { lights: false } },
      {
        revealed: { hall: true },
        overlays: { barricade: true },
        options: { grid: false, coords: true, lights: true },
      },
    ])
      expect(patchDrawnRequestSchema.safeParse(ok).success, JSON.stringify(ok)).toBe(true);
    for (const bad of [
      { revealed: { hall: 'yes' } },
      { overlays: [true] },
      { options: { fog: true } },
      { options: { grid: 1 } },
      { name: 'Renamed' },
    ])
      expect(patchDrawnRequestSchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
  });

  it('gives the table nothing of it: its map has no rooms, overlays or options', () => {
    const table = {
      id: 'm-1',
      caption: 'c',
      width: 1,
      height: 1,
      columns: 1,
      rows: 1,
      grid: { enabled: true, cellSize: 1, offsetX: 0, offsetY: 0 },
      imageUrl: '/x',
      covers: [],
    };
    for (const extra of [{ drawn: {} }, { rooms: [] }, { overlays: [] }, { options: {} }])
      expect(tableMapSchema.safeParse({ ...table, ...extra }).success).toBe(false);
  });
});
