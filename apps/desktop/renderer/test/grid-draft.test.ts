import { describe, expect, it } from 'vitest';
import { draftOf, readDraft, type GridDraft } from '../src/grid-draft.js';

const saved = { enabled: true, cellSize: 70, offsetX: 0, offsetY: 0 };
const picture = { width: 700, height: 420 };
const draft = (over: Partial<GridDraft> = {}): GridDraft => ({ ...draftOf(saved), ...over });

describe('the grid being edited', () => {
  it('starts as the saved grid, written out as text a person can edit', () => {
    expect(draftOf({ enabled: false, cellSize: 52, offsetX: 3, offsetY: 9 })).toEqual({
      enabled: false,
      cellSize: '52',
      offsetX: '3',
      offsetY: '9',
    });
  });

  it('reads valid numbers into a grid and says how many squares it gives, and that nothing changed', () => {
    const read = readDraft(draft(), picture, saved);
    expect(read).toEqual({ ok: true, grid: saved, columns: 10, rows: 6, changed: false });
  });

  it('notices a change, in any field, and reads it', () => {
    const read = readDraft(
      draft({ cellSize: '100', offsetX: '50', offsetY: '20' }),
      picture,
      saved,
    );
    expect(read).toMatchObject({
      ok: true,
      grid: { enabled: true, cellSize: 100, offsetX: 50, offsetY: 20 },
      columns: 6,
      rows: 4,
      changed: true,
    });
    expect(readDraft(draft({ enabled: false }), picture, saved)).toMatchObject({
      ok: true,
      changed: true,
    });
  });

  it('forgives spaces around a number', () => {
    expect(readDraft(draft({ cellSize: ' 100 ' }), picture, saved)).toMatchObject({
      ok: true,
      grid: { cellSize: 100 },
    });
  });

  it('refuses text, decimals and empty fields as "not whole numbers", without throwing', () => {
    for (const cellSize of ['', 'abc', '7.5', '1e3', '--4', '12px']) {
      expect(readDraft(draft({ cellSize }), picture, saved), JSON.stringify(cellSize)).toEqual({
        ok: false,
        details: [{ field: 'grid', code: 'NOT_WHOLE' }],
      });
    }
    expect(readDraft(draft({ offsetY: '' }), picture, saved)).toMatchObject({ ok: false });
  });

  it('refuses a grid the rules refuse, with the same reasons the server gives', () => {
    const reasons = (over: Partial<GridDraft>) => {
      const read = readDraft(draft(over), picture, saved);
      return read.ok ? null : read.details.map((d) => d.code);
    };
    expect(reasons({ cellSize: '3' })).toEqual(['CELL_SIZE_RANGE']);
    expect(reasons({ cellSize: '9999' })).toEqual(['CELL_SIZE_RANGE']);
    expect(reasons({ offsetX: '-1' })).toEqual(['ORIGIN_OUTSIDE']);
    expect(reasons({ offsetY: '420' })).toEqual(['ORIGIN_OUTSIDE']);
    const wide = readDraft(draft({ cellSize: '8' }), { width: 2000, height: 300 }, saved);
    expect(wide).toMatchObject({
      ok: false,
      details: [{ code: 'GRID_RANGE', params: { columns: 250 } }],
    });
  });

  it('carries the numbers a translated message needs', () => {
    const read = readDraft(draft({ cellSize: '3' }), picture, saved);
    expect(read).toMatchObject({
      ok: false,
      details: [{ field: 'grid', params: { min: 8, max: 420 } }],
    });
  });
});
