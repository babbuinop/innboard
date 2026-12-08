import { describe, expect, it } from 'vitest';
import { dashArcs, dropCell, nameSpot, squareAt, tokenAt, tokenCircle } from '../src/token-math.js';

// 70 px squares, the first one starting at (35, 14): an offset grid, like a calibrated scan.
const grid = { originX: 35, originY: 14, cellSize: 70 };

describe('tokenCircle', () => {
  it('is centred on its square and a little smaller than it', () => {
    expect(tokenCircle(grid, { column: 0, row: 0 })).toEqual({ x: 70, y: 49, radius: 70 * 0.42 });
    expect(tokenCircle(grid, { column: 2, row: 1 })).toMatchObject({ x: 210, y: 119 });
  });
});

describe('dashArcs', () => {
  it('cuts a ring into equal dashes with a gap after each, all the way round', () => {
    const arcs = dashArcs(4);
    expect(arcs).toHaveLength(4);
    const quarter = Math.PI / 2;
    arcs.forEach(([from, to], i) => {
      expect(from).toBeCloseTo(i * quarter);
      expect(to - from).toBeGreaterThan(0);
      expect(to - from).toBeLessThan(quarter);
    });
  });
});

describe('nameSpot', () => {
  // A map of 420 x 280, and a name 60 wide and 30 high.
  const map = { width: 420, height: 280 };
  const name = { width: 60, height: 30 };
  const disc = (x: number, y: number) => ({ x, y, radius: 29 });

  it("is centred under its token's disc", () => {
    expect(nameSpot(disc(105, 105), name, map)).toEqual({ x: 105, y: 134 });
  });

  it('goes above the disc when there is no room underneath, so it never covers its own token', () => {
    expect(nameSpot(disc(105, 245), name, map)).toEqual({ x: 105, y: 186 });
    // The last place it fits underneath, to the pixel.
    expect(nameSpot(disc(105, 221), name, map)).toEqual({ x: 105, y: 250 });
  });

  it('stays at the bottom of a map too low to hold it above or below', () => {
    expect(nameSpot(disc(35, 35), name, { width: 420, height: 70 })).toEqual({ x: 35, y: 40 });
  });

  it('stays inside the map at either side, so a fitted screen never cuts it', () => {
    expect(nameSpot(disc(10, 105), name, map)).toEqual({ x: 30, y: 134 });
    expect(nameSpot(disc(415, 105), name, map)).toEqual({ x: 390, y: 134 });
  });

  it('is centred on the map when it is wider than the map itself', () => {
    expect(nameSpot(disc(105, 105), { width: 500, height: 30 }, map).x).toBe(210);
  });
});

describe('tokenAt', () => {
  const tokens = [
    { id: 'a', column: 1, row: 1 },
    { id: 'b', column: 3, row: 2 },
  ];

  it('picks the token whose square holds the point, wherever in the square it lands', () => {
    // Square (1, 1) spans x 105..175 and y 84..154.
    for (const point of [
      { x: 106, y: 85 },
      { x: 174, y: 153 },
      { x: 140, y: 119 },
    ]) {
      expect(tokenAt(grid, tokens, point)?.id).toBe('a');
    }
  });

  it('picks nothing from an empty square, from outside the grid, or from the next square over', () => {
    expect(tokenAt(grid, tokens, { x: 70, y: 49 })).toBeNull();
    expect(tokenAt(grid, tokens, { x: -500, y: -500 })).toBeNull();
    expect(tokenAt(grid, tokens, { x: 176, y: 119 })).toBeNull();
    expect(tokenAt(grid, tokens, { x: 140, y: 83 })).toBeNull();
  });

  it('prefers the token drawn last when two share a square', () => {
    const stacked = [
      { id: 'under', column: 1, row: 1 },
      { id: 'over', column: 1, row: 1 },
    ];
    expect(tokenAt(grid, stacked, { x: 140, y: 119 })?.id).toBe('over');
  });
});

describe('squareAt', () => {
  // A grid of 10 x 6 squares of 70 px from (35, 14): it ends at (735, 434).
  it('is the square under the point, from the first to the last', () => {
    expect(squareAt(grid, { x: 35, y: 14 }, 10, 6)).toEqual({ column: 0, row: 0 });
    expect(squareAt(grid, { x: 140, y: 119 }, 10, 6)).toEqual({ column: 1, row: 1 });
    expect(squareAt(grid, { x: 734, y: 433 }, 10, 6)).toEqual({ column: 9, row: 5 });
  });

  it('is nothing off the grid, on any side: no square is the nearest one', () => {
    for (const point of [
      { x: 34, y: 119 },
      { x: 140, y: 13 },
      { x: 735, y: 119 },
      { x: 140, y: 434 },
    ]) {
      expect(squareAt(grid, point, 10, 6), `at ${point.x}, ${point.y}`).toBeNull();
    }
  });
});

describe('dropCell', () => {
  it('is the square under the point', () => {
    expect(dropCell(grid, { x: 140, y: 119 }, 10, 6)).toEqual({ column: 1, row: 1 });
  });

  it('puts a token dropped off the edge on the nearest square instead of losing it', () => {
    expect(dropCell(grid, { x: -400, y: 5000 }, 10, 6)).toEqual({ column: 0, row: 5 });
    expect(dropCell(grid, { x: 99999, y: -3 }, 10, 6)).toEqual({ column: 9, row: 0 });
  });

  it('copes with a map that has no squares', () => {
    expect(dropCell(grid, { x: 140, y: 119 }, 0, 0)).toEqual({ column: 0, row: 0 });
  });
});
