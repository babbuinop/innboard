import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { fictionalPackDir, fictionalPackMarkers as marker } from '@innboard/test-utils';
import {
  PackError,
  englishDrawingTexts,
  loadPack,
  type DrawnMapState,
  type LoadedPack,
} from '../src/index.js';

const ROOMS = 'fictional/rooms';
const NO_VAULT = 'fictional/rooms-without-vault';

function state(patch: Partial<DrawnMapState> = {}): DrawnMapState {
  return {
    areas: {},
    overlays: {},
    options: { grid: true, coords: true, lights: true },
    name: 'GM-ONLY-NAME',
    caption: 'the level',
    ...patch,
  };
}

const temporary: string[] = [];
async function packWith(source: string): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pack-test-'));
  temporary.push(dir);
  await writeFile(path.join(dir, 'index.js'), source);
  return dir;
}
afterEach(async () => {
  await Promise.all(temporary.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

async function expectCode(promise: Promise<unknown>, code: string) {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(PackError);
  expect((error as PackError).code).toBe(code);
}

describe('loading a pack', () => {
  let pack: LoadedPack;
  beforeAll(async () => {
    pack = await loadPack(fictionalPackDir);
  });

  it('lists its drawings by id', () => {
    expect(pack.drawingIds()).toEqual([ROOMS, NO_VAULT, 'fictional/throws']);
  });

  it('describes a drawing for the GM: areas, overlays, spawn and the grid it proposes', () => {
    expect(pack.describe(ROOMS)).toEqual({
      id: ROOMS,
      columns: 40,
      rows: 20,
      squareSize: 40,
      width: 1660,
      height: 880,
      spawn: [4, 5],
      // Where each room is in the picture: the drawing's squares (40 units) sit one square in from its corner.
      areas: [
        {
          id: 'hall',
          label: 'Entrance hall',
          rects: [{ x: 120, y: 120, width: 400, height: 320 }],
        },
        { id: 'annex', label: 'Annex', rects: [{ x: 520, y: 120, width: 320, height: 320 }] },
        {
          id: 'vault',
          label: 'Hidden vault',
          rects: [{ x: 120, y: 440, width: 400, height: 240 }],
        },
      ],
      overlays: [{ id: 'barricade', label: 'Barricade in the annex' }],
    });
  });

  it('accepts the factory as a named export too', async () => {
    const dir = await packWith('export function drawings() { return {}; }');
    expect((await loadPack(dir)).drawingIds()).toEqual([]);
  });

  it('runs the edited file when the pack is loaded again', async () => {
    const dir = await packWith('export default () => ({ one: null });');
    expect((await loadPack(dir)).drawingIds()).toEqual(['one']);
    await writeFile(path.join(dir, 'index.js'), 'export default () => ({ two: null });');
    expect((await loadPack(dir)).drawingIds()).toEqual(['two']);
  });

  it('takes another entry file when asked', async () => {
    const dir = await packWith('export default () => ({});');
    await writeFile(path.join(dir, 'floors.js'), 'export default () => ({ a: null, b: null });');
    expect((await loadPack(dir, { entry: 'floors.js' })).drawingIds()).toEqual(['a', 'b']);
  });
});

describe('a pack that cannot be used fails with a stable code, not a crash', () => {
  it('a folder that does not exist', async () => {
    await expectCode(loadPack(path.join(os.tmpdir(), 'no-such-pack-folder')), 'PACK_UNAVAILABLE');
  });

  it('an entry module that throws while loading', async () => {
    await expectCode(loadPack(await packWith("throw new Error('boom');")), 'PACK_UNAVAILABLE');
  });

  it('an entry module with a syntax error', async () => {
    await expectCode(loadPack(await packWith('export default (')), 'PACK_UNAVAILABLE');
  });

  it('an entry module that exports no drawings function', async () => {
    await expectCode(loadPack(await packWith('export const x = 1;')), 'PACK_UNAVAILABLE');
  });

  it('a drawings function that throws', async () => {
    await expectCode(
      loadPack(await packWith("export default () => { throw new Error('boom'); };")),
      'PACK_UNAVAILABLE',
    );
  });

  it('a drawings function that returns something else than an object', async () => {
    await expectCode(loadPack(await packWith('export default () => 42;')), 'PACK_UNAVAILABLE');
  });

  it('keeps the file path and the original message out of the error a caller may forward', async () => {
    const dir = await packWith("throw new Error('SECRET-INTERNAL-DETAIL');");
    const error = (await loadPack(dir).catch((e: unknown) => e)) as PackError;
    expect(error.message).not.toContain('SECRET-INTERNAL-DETAIL');
    expect(error.message).not.toContain(dir);
  });
});

describe('one broken drawing leaves the others usable', () => {
  const source = `
    export default ({ draw }) => {
      const good = {
        regions: [{ id: 'a', floors: [[2, 2, 4, 4]] }],
        connections: [],
        draw: { a: (g) => draw.Tx(g, 3, 3, 'fine') },
        layers() {},
        seed: 1,
        spawn: [3, 3],
      };
      return {
        good,
        throwing: { ...good, draw: { a: () => { throw new Error('SECRET-INTERNAL-DETAIL'); } } },
        malformed: { regions: 'nope' },
        shallow: { ...good, regions: [null] },
      };
    };
  `;

  it('a throwing drawing fails only its own render, with a stable code and no detail', async () => {
    const pack = await loadPack(await packWith(source));
    expect(() => pack.render('throwing', state(), 'gm', englishDrawingTexts)).toThrowError(
      expect.objectContaining({
        code: 'DRAWING_UNAVAILABLE',
        message: expect.not.stringContaining('SECRET'),
      }),
    );
    // the render state of the failed drawing must not leak into the next render
    const good = pack.render('good', state(), 'gm', englishDrawingTexts);
    expect(good.inner).toContain('fine');
  });

  it('a drawing that looks complete but is malformed inside fails to describe with a stable code', async () => {
    const pack = await loadPack(await packWith(source));
    expect(() => pack.describe('shallow')).toThrowError(
      expect.objectContaining({ code: 'DRAWING_UNAVAILABLE' }),
    );
  });

  it('a malformed or unknown drawing is DRAWING_UNAVAILABLE', async () => {
    const pack = await loadPack(await packWith(source));
    for (const id of ['malformed', 'does-not-exist']) {
      expect(() => pack.render(id, state(), 'gm', englishDrawingTexts)).toThrowError(
        expect.objectContaining({ code: 'DRAWING_UNAVAILABLE' }),
      );
      expect(() => pack.describe(id)).toThrowError(
        expect.objectContaining({ code: 'DRAWING_UNAVAILABLE' }),
      );
    }
  });
});

describe('rendering for the GM and for the table', () => {
  let pack: LoadedPack;
  beforeAll(async () => {
    pack = await loadPack(fictionalPackDir);
  });
  const render = (viewer: 'gm' | 'table', patch: Partial<DrawnMapState> = {}, id = ROOMS) =>
    pack.render(id, state(patch), viewer, englishDrawingTexts);

  it('produces a viewBox, the inner content and a complete svg element', () => {
    for (const viewer of ['gm', 'table'] as const) {
      const r = render(viewer);
      expect(r.viewBox).toMatch(/^-?\d+(\.\d+)? -?\d+(\.\d+)? \d+(\.\d+)? \d+(\.\d+)?$/);
      expect(r.inner.length).toBeGreaterThan(1000);
      expect(r.svg).toBe(
        `<svg xmlns="http://www.w3.org/2000/svg" class="map-svg" viewBox="${r.viewBox}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Battle map">${r.inner}</svg>`,
      );
    }
  });

  it("the GM's picture is the size the drawing describes, which is what a drawn map is sized from", () => {
    const { width, height } = pack.describe(ROOMS);
    expect(render('gm').viewBox).toBe(`0 0 ${width} ${height}`);
  });

  it('the GM sees a hidden room, with its marker and the fog over it, and the switched-off overlay as a ghost', () => {
    const r = render('gm', { areas: { vault: false } });
    expect(r.inner).toContain(marker.vault);
    expect(r.inner).toContain('url(#fogpat)');
    expect(r.inner).toContain(marker.barricade);
    expect(r.inner).toContain('GM-ONLY-NAME');
  });

  it('the table gets a hidden room as solid wall: no contents, no outline, no fog', () => {
    const hidden = render('table', { areas: { vault: false } });
    expect(hidden.inner).not.toContain(marker.vault);
    expect(hidden.inner).not.toContain('url(#fogpat)');
    // the strongest statement: it is the picture of a drawing that never had the vault
    const never = render('table', {}, NO_VAULT);
    expect(hidden.viewBox).toBe(never.viewBox);
    expect(hidden.inner).toBe(never.inner);
    // and revealing the room does change the picture
    const shown = render('table', { areas: { vault: true } });
    expect(shown.inner).toContain(marker.vault);
    expect(shown.inner).not.toBe(hidden.inner);
  });

  it('the table never draws a switched-off overlay, and draws it once it is on', () => {
    const off = render('table', { overlays: { barricade: false } });
    expect(off.inner).not.toContain(marker.barricade);
    expect(off.inner).not.toContain('class="ghost"');
    const on = render('table', { overlays: { barricade: true } });
    expect(on.inner).toContain(marker.barricade);
    expect(on.inner).not.toBe(off.inner);
  });

  it('the table never gets a region or overlay label, nor the GM-only name, of anything hidden or off', () => {
    const r = render('table', { areas: { vault: false }, overlays: { barricade: false } });
    for (const secret of [
      marker.vault,
      marker.barricade,
      marker.vaultLabel,
      marker.barricadeLabel,
      'GM-ONLY-NAME',
      'Barricade',
    ]) {
      expect(r.svg).not.toContain(secret);
    }
    expect(r.inner).toContain('the level');
  });

  it('the table is framed on the visible rooms only', () => {
    const all = render('table');
    const annexOnly = render('table', { areas: { hall: false, vault: false } });
    expect(annexOnly.viewBox).not.toBe(all.viewBox);
  });

  describe('display options', () => {
    const count = (text: string, needle: string) => text.split(needle).length - 1;

    it('grid draws the square grid over the floors', () => {
      const on = render('table', { options: { grid: true, coords: false, lights: false } });
      const off = render('table', { options: { grid: false, coords: false, lights: false } });
      expect(count(on.inner, 'fill="url(#gridpat)"')).toBeGreaterThan(0);
      expect(count(off.inner, 'fill="url(#gridpat)"')).toBe(0);
    });

    it('coords draws the column numbers and row letters', () => {
      const on = render('table', { options: { grid: false, coords: true, lights: false } });
      const off = render('table', { options: { grid: false, coords: false, lights: false } });
      expect(count(on.inner, 'class="coord"')).toBeGreaterThan(0);
      expect(count(off.inner, 'class="coord"')).toBe(0);
    });

    it('lights draws the darkness mask and the light tints', () => {
      const on = render('table', { options: { grid: false, coords: false, lights: true } });
      const off = render('table', { options: { grid: false, coords: false, lights: false } });
      expect(count(on.inner, 'id="lightmask"')).toBe(1);
      expect(count(off.inner, 'id="lightmask"')).toBe(0);
    });
  });

  it('the same state renders to the same bytes', () => {
    expect(render('table').svg).toBe(render('table').svg);
    expect(render('gm').svg).toBe(render('gm').svg);
  });
});
