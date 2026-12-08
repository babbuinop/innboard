import { describe, expect, it } from 'vitest';
import {
  cellCenter,
  cellToWorld,
  clampZoom,
  MAX_ZOOM,
  panBy,
  screenToWorld,
  worldToCell,
  worldToScreen,
  zoomAt,
  type GridConfig,
  type Viewport,
} from '../src/coordinates.js';

const viewport: Viewport = { panX: 40, panY: -20, zoom: 2 };
const grid: GridConfig = { originX: 30, originY: 10, cellSize: 50 };

describe('screen and world', () => {
  it('round-trips a point', () => {
    const world = { x: 123.5, y: -77 };
    const back = screenToWorld(viewport, worldToScreen(viewport, world));
    expect(back.x).toBeCloseTo(world.x);
    expect(back.y).toBeCloseTo(world.y);
  });

  it('maps the world origin to the pan offset', () => {
    expect(worldToScreen(viewport, { x: 0, y: 0 })).toEqual({ x: 40, y: -20 });
  });
});

describe('zoomAt', () => {
  it('keeps the world point under the anchor fixed', () => {
    const anchor = { x: 300, y: 200 };
    const before = screenToWorld(viewport, anchor);
    const zoomed = zoomAt(viewport, anchor, 1.5);
    const after = screenToWorld(zoomed, anchor);
    expect(zoomed.zoom).toBeCloseTo(3);
    expect(after.x).toBeCloseTo(before.x);
    expect(after.y).toBeCloseTo(before.y);
  });

  it('clamps the zoom and still keeps the anchor fixed', () => {
    const anchor = { x: 10, y: 10 };
    const zoomed = zoomAt({ panX: 0, panY: 0, zoom: 7 }, anchor, 10);
    expect(zoomed.zoom).toBe(MAX_ZOOM);
    expect(screenToWorld(zoomed, anchor).x).toBeCloseTo(10 / 7);
  });

  it('clamps explicitly', () => {
    expect(clampZoom(0.01)).toBe(0.1);
    expect(clampZoom(100)).toBe(MAX_ZOOM);
  });

  it('pans without changing the zoom', () => {
    expect(panBy(viewport, 5, 5)).toEqual({ panX: 45, panY: -15, zoom: 2 });
  });
});

describe('grid', () => {
  it('finds the square containing a world point', () => {
    expect(worldToCell(grid, { x: 30, y: 10 })).toEqual({ column: 0, row: 0 });
    expect(worldToCell(grid, { x: 79.9, y: 59.9 })).toEqual({ column: 0, row: 0 });
    expect(worldToCell(grid, { x: 80, y: 60 })).toEqual({ column: 1, row: 1 });
  });

  it('gives negative squares before the origin (floor, not truncation)', () => {
    expect(worldToCell(grid, { x: 29, y: 9 })).toEqual({ column: -1, row: -1 });
  });

  it('is the inverse of cellToWorld', () => {
    const cell = { column: 4, row: 7 };
    expect(worldToCell(grid, cellToWorld(grid, cell))).toEqual(cell);
  });

  it('centres a token in its square', () => {
    expect(cellCenter(grid, { column: 0, row: 0 })).toEqual({ x: 55, y: 35 });
  });

  it('does not depend on the viewport: zooming never moves a token square', () => {
    const world = { x: 400, y: 260 };
    const cell = worldToCell(grid, world);
    for (const zoom of [0.5, 1, 3]) {
      const view: Viewport = { panX: 12, panY: 34, zoom };
      const roundTrip = screenToWorld(view, worldToScreen(view, world));
      expect(worldToCell(grid, roundTrip)).toEqual(cell);
    }
  });
});
