import { describe, expect, it } from 'vitest';
import { MAX_ZOOM, MIN_ZOOM, screenToWorld, worldToScreen } from '../src/coordinates.js';
import {
  cellRectToWorld,
  constrainViewport,
  dragToCellRect,
  fitViewport,
  focusViewport,
  gridLines,
  isStillATap,
  pinchViewport,
  rectAt,
  stripeLines,
  wheelFactor,
} from '../src/view-math.js';

const grid = { originX: 10, originY: 20, cellSize: 50 };

describe('fitting a map in the view', () => {
  it('shows all of it, centred, limited by the tighter side', () => {
    const fit = fitViewport({ width: 1000, height: 500 }, { width: 500, height: 500 });
    expect(fit.zoom).toBe(0.5);
    expect(fit).toMatchObject({ panX: 0, panY: 125 });
    expect(worldToScreen(fit, { x: 0, y: 0 })).toEqual({ x: 0, y: 125 });
    expect(worldToScreen(fit, { x: 1000, y: 500 })).toEqual({ x: 500, y: 375 });
  });

  it('leaves the padding around it', () => {
    const fit = fitViewport({ width: 100, height: 100 }, { width: 300, height: 300 }, 50);
    expect(fit.zoom).toBe(2);
    expect(worldToScreen(fit, { x: 0, y: 0 })).toEqual({ x: 50, y: 50 });
  });

  it('copes with a view that has no size yet (a hidden tab) and keeps within the zoom limits', () => {
    const empty = fitViewport({ width: 100, height: 100 }, { width: 0, height: 0 });
    expect(Number.isFinite(empty.zoom) && Number.isFinite(empty.panX)).toBe(true);
    expect(empty.zoom).toBeGreaterThanOrEqual(MIN_ZOOM);
    expect(fitViewport({ width: 10, height: 10 }, { width: 5000, height: 5000 }).zoom).toBe(
      MAX_ZOOM,
    );
    expect(fitViewport({ width: 100000, height: 10 }, { width: 100, height: 100 }).zoom).toBe(
      MIN_ZOOM,
    );
  });
});

describe('keeping the map reachable', () => {
  const content = { width: 1000, height: 1000 };
  const view = { width: 400, height: 300 };

  it('leaves a sensible position alone', () => {
    const at = { zoom: 1, panX: -200, panY: -100 };
    expect(constrainViewport(at, content, view)).toEqual(at);
  });

  it('never lets the map be dragged completely out of view, in any direction', () => {
    for (const [panX, panY] of [
      [-99999, 0],
      [99999, 0],
      [0, -99999],
      [0, 99999],
      [-99999, 99999],
    ] as const) {
      const constrained = constrainViewport({ zoom: 1, panX, panY }, content, view, 80);
      expect(constrained.panX).toBeGreaterThanOrEqual(80 - 1000);
      expect(constrained.panX).toBeLessThanOrEqual(400 - 80);
      expect(constrained.panY).toBeGreaterThanOrEqual(80 - 1000);
      expect(constrained.panY).toBeLessThanOrEqual(300 - 80);
    }
  });

  it('a map smaller than the margin is kept entirely inside', () => {
    const constrained = constrainViewport(
      { zoom: 1, panX: 9999, panY: -9999 },
      { width: 30, height: 30 },
      view,
      80,
    );
    expect(constrained.panX).toBe(400 - 30);
    expect(constrained.panY).toBe(0);
  });
});

describe('a pinch', () => {
  const start = { zoom: 1, panX: 0, panY: 0 };

  it('keeps the point between the fingers under the fingers while zooming', () => {
    const before: [{ x: number; y: number }, { x: number; y: number }] = [
      { x: 100, y: 100 },
      { x: 200, y: 100 },
    ];
    const after: [{ x: number; y: number }, { x: number; y: number }] = [
      { x: 50, y: 100 },
      { x: 250, y: 100 },
    ];
    const next = pinchViewport(start, before, after);
    expect(next.zoom).toBe(2);
    // the world point that was under the middle of the fingers (150, 100) is under their new middle (150, 100)
    expect(screenToWorld(next, { x: 150, y: 100 })).toEqual({ x: 150, y: 100 });
  });

  it('moving both fingers together pans without changing the zoom', () => {
    const next = pinchViewport(
      start,
      [
        { x: 100, y: 100 },
        { x: 200, y: 100 },
      ],
      [
        { x: 130, y: 120 },
        { x: 230, y: 120 },
      ],
    );
    expect(next).toEqual({ zoom: 1, panX: 30, panY: 20 });
  });

  it('is limited to the zoom range, and ignores fingers that start on the same spot', () => {
    expect(
      pinchViewport(
        start,
        [
          { x: 0, y: 0 },
          { x: 1, y: 0 },
        ],
        [
          { x: 0, y: 0 },
          { x: 10000, y: 0 },
        ],
      ).zoom,
    ).toBe(MAX_ZOOM);
    const same = pinchViewport(
      start,
      [
        { x: 5, y: 5 },
        { x: 5, y: 5 },
      ],
      [
        { x: 0, y: 0 },
        { x: 50, y: 0 },
      ],
    );
    expect(same.zoom).toBe(1);
    expect(Number.isFinite(same.panX)).toBe(true);
  });
});

describe('the wheel', () => {
  it('zooms in when scrolling up, out when scrolling down, and one step undoes the opposite one', () => {
    expect(wheelFactor(-100)).toBeGreaterThan(1);
    expect(wheelFactor(100)).toBeLessThan(1);
    expect(wheelFactor(40) * wheelFactor(-40)).toBeCloseTo(1, 10);
  });

  it('is bounded, so one huge delta cannot throw the map away', () => {
    expect(wheelFactor(1e9)).toBe(wheelFactor(200));
    expect(wheelFactor(-1e9)).toBe(wheelFactor(-200));
  });
});

describe('squares and rectangles', () => {
  it('places a rectangle of squares in the world', () => {
    expect(cellRectToWorld(grid, { column: 2, row: 1, width: 3, height: 2 })).toEqual({
      x: 110,
      y: 70,
      width: 150,
      height: 100,
    });
  });

  it('draws the lines of the grid from its origin, one more than there are squares', () => {
    const lines = gridLines(grid, 3, 2);
    expect(lines.vertical).toEqual([10, 60, 110, 160]);
    expect(lines.horizontal).toEqual([20, 70, 120]);
    expect(lines).toMatchObject({ left: 10, right: 160, top: 20, bottom: 120 });
  });
});

describe('dragging out an area', () => {
  const columns = 10;
  const rows = 6;
  const drag = (from: [number, number], to: [number, number]) =>
    dragToCellRect(grid, columns, rows, { x: from[0], y: from[1] }, { x: to[0], y: to[1] });

  it('selects every square the rectangle touches, in either direction', () => {
    expect(drag([115, 75], [215, 125])).toEqual({ column: 2, row: 1, width: 3, height: 2 });
    expect(drag([215, 125], [115, 75])).toEqual({ column: 2, row: 1, width: 3, height: 2 });
  });

  it('a tap selects the one square under it', () => {
    expect(drag([115, 75], [115, 75])).toEqual({ column: 2, row: 1, width: 1, height: 1 });
  });

  it('a rectangle that starts exactly on a line includes the square it starts in, and stops before the next', () => {
    expect(drag([60, 70], [109, 119])).toEqual({ column: 1, row: 1, width: 1, height: 1 });
  });

  it('is clipped to the grid, never negative and never past the last square', () => {
    expect(drag([-500, -500], [30, 40])).toEqual({ column: 0, row: 0, width: 1, height: 1 });
    expect(drag([400, 250], [9999, 9999])).toEqual({ column: 7, row: 4, width: 3, height: 2 });
  });

  it('is nothing when it is entirely outside the grid', () => {
    expect(drag([-500, -500], [-100, -100])).toBeNull();
    expect(drag([9000, 9000], [9500, 9500])).toBeNull();
    expect(drag([0, 0], [5, 5])).toBeNull(); // the margin before the first square
  });
});

describe('what is under a tap', () => {
  const rooms = [
    { id: 'hall', x: 0, y: 0, width: 100, height: 100 },
    { id: 'annex', x: 100, y: 0, width: 50, height: 50 },
    { id: 'alcove', x: 60, y: 60, width: 60, height: 60 },
  ];

  it('is the rectangle holding the point', () => {
    expect(rectAt(rooms, { x: 10, y: 10 })?.id).toBe('hall');
    expect(rectAt(rooms, { x: 120, y: 20 })?.id).toBe('annex');
  });

  it('is the smaller one where two overlap, so that one lying inside another can still be reached', () => {
    expect(rectAt(rooms, { x: 70, y: 70 })?.id).toBe('alcove');
    expect(rectAt([...rooms].reverse(), { x: 70, y: 70 })?.id).toBe('alcove');
  });

  it('is the one listed last, the one drawn on top, between two of a size', () => {
    const twins = [
      { id: 'under', x: 0, y: 0, width: 10, height: 10 },
      { id: 'over', x: 0, y: 0, width: 10, height: 10 },
    ];
    expect(rectAt(twins, { x: 5, y: 5 })?.id).toBe('over');
  });

  it('counts a shared edge for one room only, and nothing outside them all', () => {
    expect(rectAt(rooms, { x: 100, y: 10 })?.id).toBe('annex');
    expect(rectAt(rooms, { x: 150, y: 10 })).toBeNull();
    expect(rectAt(rooms, { x: -1, y: 0 })).toBeNull();
    expect(rectAt([], { x: 0, y: 0 })).toBeNull();
  });
});

describe('telling a tap from a drag', () => {
  it('allows the little a finger or a mouse button moves on the way down', () => {
    expect(isStillATap({ x: 100, y: 100 }, { x: 100, y: 100 })).toBe(true);
    expect(isStillATap({ x: 100, y: 100 }, { x: 106, y: 105 })).toBe(true);
  });

  it('is a drag once the pointer has gone more than 10 screen pixels, in any direction', () => {
    expect(isStillATap({ x: 100, y: 100 }, { x: 111, y: 100 })).toBe(false);
    expect(isStillATap({ x: 100, y: 100 }, { x: 92, y: 92 })).toBe(false);
  });
});

describe('the stripes over a hidden area', () => {
  const rect = { x: 100, y: 50, width: 20, height: 10 };

  it('are parallel diagonals across it, one every gap', () => {
    expect(stripeLines(rect, 10)).toEqual([
      { from: { x: 110, y: 50 }, to: { x: 100, y: 60 } },
      { from: { x: 120, y: 50 }, to: { x: 110, y: 60 } },
    ]);
  });

  it('never leave the rectangle', () => {
    for (const { from, to } of stripeLines(rect, 3)) {
      for (const point of [from, to]) {
        expect(point.x).toBeGreaterThanOrEqual(100);
        expect(point.x).toBeLessThanOrEqual(120);
        expect(point.y).toBeGreaterThanOrEqual(50);
        expect(point.y).toBeLessThanOrEqual(60);
      }
      // Each one runs at 45 degrees.
      expect(from.x - to.x).toBeCloseTo(to.y - from.y);
    }
  });

  it('are none for a gap that would draw for ever', () => {
    expect(stripeLines(rect, 0)).toEqual([]);
    expect(stripeLines(rect, -5)).toEqual([]);
  });
});

describe('focusing on a token', () => {
  const content = { width: 420, height: 280 };
  const view = { width: 375, height: 560 };
  const spot = { x: 315, y: 175 };
  const fitted = fitViewport(content, view, 8);

  it('puts the point in the middle of the view, twice as close as the whole map', () => {
    const focused = focusViewport(spot, content, view, 70, 8);
    expect(focused.zoom).toBeCloseTo(fitted.zoom * 2);
    expect(worldToScreen(focused, spot).x).toBeCloseTo(view.width / 2);
    expect(worldToScreen(focused, spot).y).toBeCloseTo(view.height / 2);
  });

  it('zooms in far enough for a finger to take the token, however large the map', () => {
    const huge = { width: 7000, height: 4200 };
    expect(focusViewport(spot, huge, view, 70, 8).zoom).toBeCloseTo(44 / 70);
  });

  it('never zooms past the limit', () => {
    expect(focusViewport(spot, { width: 100, height: 100 }, view, 2, 0).zoom).toBe(MAX_ZOOM);
  });
});
