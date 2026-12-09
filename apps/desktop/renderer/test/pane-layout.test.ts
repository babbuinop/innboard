import { describe, expect, it } from 'vitest';
import {
  defaultPaneLayout,
  fitPane,
  frontPane,
  parseStoredLayout,
  serializeLayout,
  PANE_IDS,
  PANE_MARGINS,
  PANE_MIN,
  placePane,
  resizePane,
  togglePane,
} from '../src/pane-layout.js';

/*
 * Where Session mode's floating panes may be (DESIGN_SYSTEM §9.4.1): always wholly on screen, clear of the dock
 * below and of the session controls above, whatever was dragged and however small the window got.
 */

const IPAD = { width: 1024, height: 768 };
/** The lowest a pane may reach, and the highest, on that window. */
const FLOOR = 768 - PANE_MARGINS.bottom;
const CEILING = PANE_MARGINS.top;

describe('keeping a pane on screen', () => {
  const pane = { x: 100, y: 200, width: 360, height: 300 };

  it('leaves alone a pane that is on screen', () => {
    expect(fitPane(pane, IPAD)).toEqual(pane);
  });

  it('pulls back a pane dragged off any side', () => {
    expect(fitPane({ ...pane, x: -500 }, IPAD)).toMatchObject({ x: 0, y: 200 });
    expect(fitPane({ ...pane, x: 5000 }, IPAD)).toMatchObject({ x: 1024 - 360, y: 200 });
    expect(fitPane({ ...pane, y: -500 }, IPAD)).toMatchObject({ x: 100, y: CEILING });
  });

  it('never lets a pane cover the dock', () => {
    const low = fitPane({ ...pane, y: 5000 }, IPAD);
    expect(low.y + low.height!).toBe(FLOOR);
  });

  it('keeps room for a pane with no height of its own to show its least, above the dock', () => {
    expect(fitPane({ x: 100, y: 5000, width: 360 }, IPAD)).toEqual({
      x: 100,
      y: FLOOR - PANE_MIN.height,
      width: 360,
    });
  });

  it('pulls back and shrinks a pane when the window shrinks', () => {
    const small = { width: 320, height: 400 };
    const fitted = fitPane({ x: 600, y: 500, width: 500, height: 600 }, small);
    expect(fitted).toEqual({
      x: 0,
      y: CEILING,
      width: 320,
      height: 400 - PANE_MARGINS.bottom - CEILING,
    });
  });

  it('gives a pane its smallest size back, never less', () => {
    expect(fitPane({ x: 10, y: 100, width: 10, height: 10 }, IPAD)).toMatchObject(PANE_MIN);
  });
});

describe('resizing a pane by its corner', () => {
  const pane = { x: 100, y: 200, width: 360, height: 300 };

  it('grows and shrinks it with the pointer, from where it stands', () => {
    expect(resizePane(pane, { x: 40, y: -50 }, IPAD)).toEqual({ ...pane, width: 400, height: 250 });
  });

  it('stops at the edge of the window and at the dock, without moving it', () => {
    expect(resizePane(pane, { x: 5000, y: 5000 }, IPAD)).toEqual({
      ...pane,
      width: 1024 - 100,
      height: FLOOR - 200,
    });
  });

  it('stops at the smallest size', () => {
    expect(resizePane(pane, { x: -5000, y: -5000 }, IPAD)).toEqual({ ...pane, ...PANE_MIN });
  });
});

describe('which panes are open, and which is in front', () => {
  const layout = defaultPaneLayout(IPAD);
  const front = (l: typeof layout) => l.order.at(-1);

  it('starts with the Table and the Tokens panes, wholly on screen and not over each other', () => {
    expect([...layout.open].sort()).toEqual(['table', 'tokens']);
    expect(front(layout)).toBe('table');
    for (const id of PANE_IDS)
      expect(fitPane(layout.rects[id], IPAD), id).toEqual(layout.rects[id]);
    const { table, tokens } = layout.rects;
    expect(table.y + table.height!).toBeLessThanOrEqual(tokens.y);
  });

  it('opens a pane in front, beside the others, and closes only that one', () => {
    const opened = togglePane(layout, 'devices');
    expect([...opened.open].sort()).toEqual(['devices', 'table', 'tokens']);
    expect(front(opened)).toBe('devices');
    const all = togglePane(opened, 'handouts');
    expect(all.open).toHaveLength(4);
    expect([...togglePane(all, 'table').open].sort()).toEqual(['devices', 'handouts', 'tokens']);
  });

  it('brings the pane touched last to the front, keeping the others in their order', () => {
    const touched = frontPane(frontPane(layout, 'handouts'), 'tokens');
    expect(touched.order.slice(-3)).toEqual(['table', 'handouts', 'tokens']);
    expect([...touched.order].sort()).toEqual([...PANE_IDS].sort());
    expect(frontPane(touched, 'tokens')).toBe(touched);
  });

  it('keeps where a pane was put', () => {
    const rect = { x: 1, y: 100, width: 300, height: 250 };
    const placed = placePane(layout, 'tokens', rect);
    expect(placed.rects.tokens).toEqual(rect);
    expect(placed.rects.table).toEqual(layout.rects.table);
  });
});

/** The stored layout as plain JSON, for a test to break one part of. */
interface StoredLayout {
  open: unknown;
  order: unknown;
  rects: Record<string, Record<string, unknown>>;
}

describe('the layout as it is kept on disk', () => {
  const kept = {
    ...defaultPaneLayout(IPAD),
    open: ['handouts'] as const,
    order: ['table', 'tokens', 'devices', 'script', 'note', 'sessionNotes', 'handouts'] as const,
  };

  it('comes back as it went out @check-21', () => {
    expect(parseStoredLayout(serializeLayout(kept))).toEqual(kept);
  });

  it('is nothing when nothing was kept, or what was kept cannot be read', () => {
    expect(parseStoredLayout(null)).toBeNull();
    expect(parseStoredLayout('')).toBeNull();
    expect(parseStoredLayout('{"version":1,"layout":')).toBeNull();
    expect(parseStoredLayout('[]')).toBeNull();
    expect(parseStoredLayout('{"version":2,"layout":{}}')).toBeNull();
  });

  it('is nothing when a pane is missing, unknown, repeated or has a rectangle that is not numbers', () => {
    const stored = JSON.parse(serializeLayout(kept));
    const broken = (change: (layout: StoredLayout) => void) => {
      const copy = structuredClone(stored);
      change(copy.layout);
      return parseStoredLayout(JSON.stringify(copy));
    };
    expect(broken((l) => (l.open = ['nothing']))).toBeNull();
    expect(broken((l) => (l.open = ['table', 'table']))).toBeNull();
    expect(broken((l) => (l.order = ['table']))).toBeNull();
    expect(broken((l) => delete l.rects.devices)).toBeNull();
    expect(broken((l) => (l.rects.table!.x = 'left'))).toBeNull();
    expect(broken((l) => (l.rects.table!.width = null))).toBeNull();
    expect(broken((l) => (l.rects.table!.height = 'tall'))).toBeNull();
    expect(broken(() => undefined)).toEqual(kept);
  });

  it('is nothing for a layout kept before the Script, Note and Session notes panes, which then start where the default puts them', () => {
    const old = JSON.parse(serializeLayout(kept));
    old.layout.order = ['table', 'tokens', 'devices', 'handouts'];
    for (const id of ['script', 'note', 'sessionNotes']) delete old.layout.rects[id];
    expect(parseStoredLayout(JSON.stringify(old))).toBeNull();
  });

  it('starts with the three new panes closed, wholly on screen', () => {
    const start = defaultPaneLayout(IPAD);
    for (const id of ['script', 'note', 'sessionNotes'] as const) {
      expect(start.open).not.toContain(id);
      expect(fitPane(start.rects[id], IPAD)).toEqual(start.rects[id]);
    }
  });

  it('keeps a pane that has no height of its own without one', () => {
    const back = parseStoredLayout(serializeLayout(kept))!;
    expect('height' in back.rects.handouts).toBe(false);
  });
});
