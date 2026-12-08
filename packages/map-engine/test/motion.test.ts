import { describe, expect, it } from 'vitest';
import { changesOnMap, easeOut, progress, pointBetween, type Scene } from '../src/motion.js';

const room = { column: 6, row: 2, width: 4, height: 3 };
const hall = { column: 0, row: 0, width: 2, height: 2 };
const scene = (over: Partial<Scene> = {}): Scene => ({
  id: 'm-1',
  tokens: [
    { id: 'a', column: 1, row: 1 },
    { id: 'b', column: 4, row: 4 },
  ],
  covers: [room, hall],
  ...over,
});

describe('what changed on the map, for people watching to see happen', () => {
  it('names each token that moved, with the square it left', () => {
    const after = scene({
      tokens: [
        { id: 'a', column: 3, row: 1 },
        { id: 'b', column: 4, row: 4 },
      ],
    });
    expect(changesOnMap(scene(), after)).toEqual({
      moved: [{ id: 'a', from: { column: 1, row: 1 } }],
      uncovered: [],
    });
  });

  it('sees a move along a row or along a column', () => {
    const after = scene({ tokens: [{ id: 'b', column: 4, row: 5 }] });
    expect(changesOnMap(scene(), after).moved).toEqual([{ id: 'b', from: { column: 4, row: 4 } }]);
  });

  it('does not move a token that has just appeared', () => {
    const after = scene({ tokens: [{ id: 'new', column: 2, row: 2 }] });
    expect(changesOnMap(scene(), after).moved).toEqual([]);
  });

  it('names each room that was revealed: a cover that is gone', () => {
    expect(changesOnMap(scene(), scene({ covers: [{ ...hall }] })).uncovered).toEqual([room]);
  });

  it('takes a cover that changed in any measure as another cover', () => {
    for (const changed of [{ column: 5 }, { row: 1 }, { width: 3 }, { height: 2 }]) {
      const after = scene({ covers: [{ ...room, ...changed }, hall] });
      expect(changesOnMap(scene(), after).uncovered).toEqual([room]);
    }
  });

  it('finds nothing to animate on another map, on the first one, or on maps that cannot be told apart', () => {
    const elsewhere = scene({ id: 'm-2', tokens: [{ id: 'a', column: 9, row: 9 }], covers: [] });
    const nothing = { moved: [], uncovered: [] };
    expect(changesOnMap(scene(), elsewhere)).toEqual(nothing);
    expect(changesOnMap(null, scene())).toEqual(nothing);
    expect(changesOnMap(scene({ id: undefined }), scene({ id: undefined, covers: [] }))).toEqual(
      nothing,
    );
  });
});

describe('an animation over time', () => {
  it('runs from 0 to 1 over its duration and stays there', () => {
    expect(progress(1000, 500, 900)).toBe(0);
    expect(progress(1000, 500, 1000)).toBe(0);
    expect(progress(1000, 500, 1250)).toBe(0.5);
    expect(progress(1000, 500, 1500)).toBe(1);
    expect(progress(1000, 500, 9000)).toBe(1);
  });

  it('starts quickly and settles gently, ending exactly where it should', () => {
    expect(easeOut(0)).toBe(0);
    expect(easeOut(1)).toBe(1);
    expect(easeOut(0.5)).toBeGreaterThan(0.5);
    expect(easeOut(0.25)).toBeLessThan(easeOut(0.75));
  });

  it('places a gliding token between where it was and where it is going', () => {
    const from = { x: 10, y: 20 };
    const to = { x: 30, y: 60 };
    expect(pointBetween(from, to, 0)).toEqual(from);
    expect(pointBetween(from, to, 0.5)).toEqual({ x: 20, y: 40 });
    expect(pointBetween(from, to, 1)).toEqual(to);
  });
});
