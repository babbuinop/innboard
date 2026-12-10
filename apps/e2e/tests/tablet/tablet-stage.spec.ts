import type { Locator, Page } from '@playwright/test';
import { decodePng, pngBytes } from '@innboard/test-utils';
import { expect, test, tokenRgb, type TableServer } from '../fixtures.js';

/*
 * The tablet's Stage (DESIGN_SYSTEM §9.8.1) in real WebKit: the TV's Stage with hands on it, on an iPad lying flat.
 * Playwright can only tap a touch screen, so the fingers are touch pointer events sent to the canvas.
 */

const TABLET = 'iPad (WebKit)';
// An iPad (8th generation) in landscape, the reference device.
test.use({ viewport: { width: 1180, height: 820 } });

// A plain sky-blue map of 6 x 4 squares of 70 px.
const WIDTH = 420;
const HEIGHT = 280;
const CELL = 70;
const MAP = pngBytes(WIDTH, HEIGHT, () => [10, 90, 200]);

type Cell = readonly [column: number, row: number];
type Point = { x: number; y: number };

const idOf = (reply: { json: { data?: unknown } | null }) =>
  (reply.json!.data as { id: string }).id;

interface TokenData {
  definitions: Array<{ id: string; characterId: string | null }>;
  instances: Array<{ id: string; column: number; row: number }>;
}
const tokenDataOf = async (table: TableServer): Promise<TokenData> =>
  (await table.api('GET', `${table.scope}/token-definitions`)).json!.data as TokenData;

async function clear(table: TableServer): Promise<void> {
  const handouts = (await table.api('GET', `${table.scope}/handouts`)).json?.data as {
    handouts: Array<{ id: string }>;
  };
  for (const handout of handouts.handouts)
    await table.api('DELETE', `${table.scope}/handouts/${handout.id}`);
  await table.clearMaps();
  const characters = (await table.api('GET', `${table.scope}/characters`)).json?.data as {
    characters: Array<{ id: string }>;
  };
  for (const character of characters.characters)
    await table.api('DELETE', `${table.scope}/characters/${character.id}`);
  for (const definition of (await tokenDataOf(table)).definitions)
    await table.api('DELETE', `${table.scope}/token-definitions/${definition.id}`);
}

test.beforeEach(async ({ table }, testInfo) => {
  test.skip(testInfo.project.name !== TABLET, 'The tablet only.');
  test.skip(table.lanUrl === null, table.noLanReason ?? 'No LAN address.');
  await clear(table);
});
// The server is shared by every spec of the run: it ends with the session running and nothing on it.
test.afterEach(async ({ table }, testInfo) => {
  if (testInfo.project.name !== TABLET || table.lanUrl === null) return;
  await table.startSession();
  await clear(table);
});

/** A captioned map with Ada on it, not yet on the table. */
async function makeLevel(table: TableServer) {
  const dungeon = await table.api('POST', `${table.scope}/dungeons`, {
    json: { name: 'The Keep' },
  });
  const query = new URLSearchParams({
    name: 'Vault of the lich',
    caption: 'The cellar',
    dungeonId: idOf(dungeon),
  });
  const mapId = idOf(await table.api('POST', `${table.scope}/maps?${query}`, { bytes: MAP }));
  const ada = idOf(await table.api('POST', `${table.scope}/characters`, { json: { name: 'Ada' } }));
  const pc = (await tokenDataOf(table)).definitions.find((d) => d.characterId === ada)!;
  const placed = await table.api('POST', `${table.scope}/maps/${mapId}/tokens`, {
    json: { definitionId: pc.id, column: 1, row: 1, hidden: false },
  });
  expect(placed.status).toBe(201);
  // The first map ever made goes on the table by itself (API §14): take it off, so each test puts it out.
  await putOnTheTable(table, null);
  return { mapId, tokenId: (placed.json!.data as { ids: string[] }).ids[0]! };
}

async function putOnTheTable(table: TableServer, mapId: string | null) {
  const reply = await table.api('PUT', `${table.scope}/table/map`, { json: { mapId } });
  expect(reply.status).toBe(204);
}

async function joinAsTablet(page: Page, table: TableServer) {
  await page.goto(`${table.lanUrl}/join`);
  const shortId = page.getByTestId('device-id');
  await expect(shortId).toHaveText(/^[A-HJ-NP-Z2-9]{4}$/);
  await table.assign((await shortId.textContent())!, 'INTERACTIVE');
  await expect(page.getByTestId('view-interactive')).toBeVisible();
}

/** The view's own buttons: on a touch device PixiJS adds a hidden one of its own to the page, outside it. */
const controlsOf = (page: Page) => page.getByTestId('view-interactive').getByRole('button');
const hostOf = (page: Page) => page.getByTestId('map-host');
const canvasOf = (page: Page) => page.locator('[data-testid="map-host"] canvas');

/** Waits until a PC's token is drawn on a square: its name is under it (light pixels: the letters in dark, their outline in light). */
async function drawnAt(page: Page, cell: Cell) {
  await expect(async () => {
    const centre = await onScreen(page, cell);
    const side = CELL * (await viewportOf(page)).zoom;
    const white = await whiteIn(page, {
      x: centre.x - side / 2 + 8,
      y: centre.y + side / 2 + 4,
      width: side - 16,
      height: side * 0.3,
    });
    expect(white, `white letters under the PC on ${cell}`).toBeGreaterThan(100);
  }).toPass({ timeout: 10_000 });
}

/** The tablet with its map drawn, the title card gone and the map bright again. */
async function settled(page: Page) {
  await expect(hostOf(page)).toHaveAttribute('data-map-state', 'ready');
  await expect(page.getByTestId('caption-banner')).toBeVisible();
  await expect(page.getByTestId('stage-map')).toHaveCSS('filter', 'none');
}

const viewportOf = async (page: Page) =>
  JSON.parse((await hostOf(page).getAttribute('data-viewport'))!) as {
    zoom: number;
    panX: number;
    panY: number;
  };

/** Where the middle of a square is in the window, as the map is seen now. */
async function onScreen(page: Page, [column, row]: Cell): Promise<Point> {
  const box = (await canvasOf(page).boundingBox())!;
  const { zoom, panX, panY } = await viewportOf(page);
  return {
    x: box.x + panX + (column + 0.5) * CELL * zoom,
    y: box.y + panY + (row + 0.5) * CELL * zoom,
  };
}

/** One finger doing one thing on the canvas. */
async function finger(canvas: Locator, type: 'down' | 'move' | 'up', id: number, at: Point) {
  await canvas.evaluate(
    (element, { type, id, at }) => {
      // WebKit refuses to capture a pointer it did not make itself.
      element.setPointerCapture = () => undefined;
      element.dispatchEvent(
        new PointerEvent(`pointer${type}`, {
          pointerId: id,
          pointerType: 'touch',
          isPrimary: id === 1,
          button: 0,
          clientX: at.x,
          clientY: at.y,
          bubbles: true,
          cancelable: true,
        }),
      );
    },
    { type, id, at },
  );
}

/** How many pixels of a part of the window are close to white (a name's light letters or outline). */
async function whiteIn(page: Page, clip: { x: number; y: number; width: number; height: number }) {
  const png = decodePng(await page.screenshot({ clip }));
  let white = 0;
  for (let y = 0; y < png.height; y++)
    for (let x = 0; x < png.width; x++)
      if (png.rgb(x, y).every((channel) => channel > 225)) white += 1;
  return white;
}

test('waits like the TV, says goodbye like the TV, and comes back with the next session', async ({
  page,
  table,
}) => {
  await table.api('POST', `${table.scope}/characters`, { json: { name: 'Bram' } });
  await joinAsTablet(page, table);

  const code = page.getByRole('img', { name: 'Scan to join' });
  const waiting = page.getByTestId('idle-waiting');
  await expect(page.getByRole('heading', { name: 'Scan to join' })).toBeVisible();
  await expect(page.getByTestId('idle-address')).toHaveText(table.lanUrl!);
  await expect(waiting.getByRole('listitem')).toHaveText([/Bram$/]);
  // All of it is on the screen: the table never has to scroll.
  for (const part of [code, waiting, page.getByTestId('idle-address')]) {
    const box = (await part.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(1180);
    expect(box.y + box.height).toBeLessThanOrEqual(820);
  }

  await table.stopSession();
  const closing = page.getByTestId('closing-card');
  await expect(closing).toHaveText('Until next time');
  await table.startSession();
  await expect(closing).toHaveCount(0, { timeout: 25_000 });
  await expect(code).toBeVisible();
});

test('announces a map, names the PC, and shows a handout as a card over it', async ({
  page,
  table,
}) => {
  const { mapId } = await makeLevel(table);
  await joinAsTablet(page, table);
  await putOnTheTable(table, mapId);
  await expect(page.getByTestId('title-card')).toHaveText('The cellar');
  await settled(page);
  await expect(page.getByTestId('caption-banner')).toHaveText('The cellar');

  await drawnAt(page, [1, 1]);

  const handout = idOf(
    await table.api('POST', `${table.scope}/handouts`, {
      json: { title: 'Letter', document: { heading: 'Meet me at the pier', sections: [] } },
    }),
  );
  await table.api('POST', `${table.scope}/handouts/${handout}/publish`);
  await table.api('PUT', `${table.scope}/table/screens/interactive/handout`, {
    json: { handoutId: handout },
  });
  await expect(page.getByTestId('shown-handout')).toContainText('Meet me at the pier');
  await expect(canvasOf(page)).toBeVisible();
  await expect(page.getByTestId('stage-map')).not.toHaveCSS('filter', 'none');
  await expect(controlsOf(page)).toHaveText(['Back to the map']);
});

test('pans with one finger, pinches with two, and Whole map fits the map again', async ({
  page,
  table,
}) => {
  const { mapId } = await makeLevel(table);
  await putOnTheTable(table, mapId);
  await joinAsTablet(page, table);
  await settled(page);
  const canvas = canvasOf(page);
  const whole = page.getByRole('button', { name: 'Whole map' });
  const button = (await whole.boundingBox())!;
  expect(button.height).toBeGreaterThanOrEqual(56);
  // At the bottom right, with the tablet's theme button beside it: the only two controls there are.
  expect(button.x + button.width).toBeGreaterThan(1180 - 32);
  expect(button.y + button.height).toBeGreaterThan(820 - 32);
  await expect(controlsOf(page)).toHaveCount(2);
  const theme = (await page.getByTestId('theme-button').boundingBox())!;
  expect(theme.height).toBeGreaterThanOrEqual(56);
  expect(theme.x + theme.width).toBeLessThanOrEqual(button.x);

  const fitted = await viewportOf(page);
  // Two fingers spread apart: closer.
  await finger(canvas, 'down', 1, { x: 500, y: 400 });
  await finger(canvas, 'down', 2, { x: 700, y: 400 });
  await finger(canvas, 'move', 1, { x: 350, y: 400 });
  await finger(canvas, 'move', 2, { x: 850, y: 400 });
  await finger(canvas, 'up', 1, { x: 350, y: 400 });
  await finger(canvas, 'up', 2, { x: 850, y: 400 });
  const pinched = await viewportOf(page);
  expect(pinched.zoom).toBeGreaterThan(fitted.zoom * 1.5);

  // One finger on the floor, away from the token: the map follows it.
  await finger(canvas, 'down', 1, { x: 900, y: 600 });
  await finger(canvas, 'move', 1, { x: 800, y: 520 });
  await finger(canvas, 'up', 1, { x: 800, y: 520 });
  const panned = await viewportOf(page);
  expect(panned.zoom).toBe(pinched.zoom);
  expect(panned.panX).toBeLessThan(pinched.panX);
  expect(panned.panY).toBeLessThan(pinched.panY);

  await whole.tap();
  await expect.poll(() => viewportOf(page)).toEqual(fitted);
});

test('offers to undo a move for six seconds, until the token moves again', async ({
  page,
  table,
}) => {
  const { mapId, tokenId } = await makeLevel(table);
  await putOnTheTable(table, mapId);
  await joinAsTablet(page, table);
  await settled(page);
  const canvas = canvasOf(page);
  const where = async () => {
    const token = (await tokenDataOf(table)).instances.find((i) => i.id === tokenId)!;
    return [token.column, token.row];
  };
  const drag = async (from: Cell, to: Cell) => {
    // A finger finds the token only once the tablet draws it there: until then it would pan the map.
    await drawnAt(page, from);
    const [a, b] = [await onScreen(page, from), await onScreen(page, to)];
    await finger(canvas, 'down', 1, a);
    await finger(canvas, 'move', 1, b);
    await finger(canvas, 'up', 1, b);
    await expect.poll(where).toEqual([...to]);
  };
  const pill = page.getByTestId('undo-move');
  const undo = page.getByRole('button', { name: 'Undo' });

  await drag([1, 1], [4, 2]);
  await expect(pill).toContainText('Ada moved');
  expect((await undo.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  // The pill and Whole map do not cover each other.
  const whole = (await page.getByRole('button', { name: 'Whole map' }).boundingBox())!;
  const box = (await pill.boundingBox())!;
  expect(box.x + box.width).toBeLessThan(whole.x);
  await undo.tap();
  await expect.poll(where).toEqual([1, 1]);
  await expect(pill).toHaveCount(0);

  await drag([1, 1], [3, 1]);
  await expect(pill).toBeVisible();
  const shown = Date.now();
  await expect(pill).toHaveCount(0, { timeout: 10_000 });
  expect(Date.now() - shown).toBeGreaterThan(4500);

  // The GM moves it on: there is nothing left to undo.
  await drag([3, 1], [2, 3]);
  await expect(pill).toBeVisible();
  await table.api('PATCH', `${table.scope}/map-tokens/${tokenId}`, { json: { column: 5, row: 0 } });
  await expect(pill).toHaveCount(0, { timeout: 3000 });
});

test('drags a token with a finger, highlighting the square it will land on', async ({
  page,
  table,
}) => {
  const { mapId, tokenId } = await makeLevel(table);
  await putOnTheTable(table, mapId);
  await joinAsTablet(page, table);
  await settled(page);
  const canvas = canvasOf(page);
  const where = async () => {
    const token = (await tokenDataOf(table)).instances.find((i) => i.id === tokenId)!;
    return [token.column, token.row];
  };

  const from = await onScreen(page, [1, 1]);
  const to = await onScreen(page, [4, 2]);
  await finger(canvas, 'down', 1, from);
  await finger(canvas, 'move', 1, to);
  await expect(hostOf(page)).toHaveAttribute('data-spot', '4,2');
  expect(await where()).toEqual([1, 1]);
  await finger(canvas, 'up', 1, to);
  await expect(hostOf(page)).toHaveAttribute('data-spot', '');
  await expect.poll(where).toEqual([4, 2]);

  // A second finger turns the drag into a pinch: the token is put back and no square stays lit.
  const aside = { x: 900, y: 600 };
  await finger(canvas, 'down', 1, to);
  await finger(canvas, 'move', 1, from);
  await finger(canvas, 'down', 2, aside);
  await expect(hostOf(page)).toHaveAttribute('data-spot', '');
  await finger(canvas, 'up', 1, from);
  await finger(canvas, 'up', 2, aside);
  expect(await where()).toEqual([4, 2]);
});

test('repaints the map in the theme its button picks: from the system (light) to dark', async ({
  page,
  table,
}) => {
  const { mapId } = await makeLevel(table);
  await putOnTheTable(table, mapId);
  await joinAsTablet(page, table);
  await settled(page);
  // The canvas's own corner is its background: the whole map is fitted with a margin.
  const corner = async () => {
    const box = (await canvasOf(page).boundingBox())!;
    return decodePng(
      await page.screenshot({ clip: { x: box.x + 1, y: box.y + 1, width: 1, height: 1 } }),
    ).rgb(0, 0);
  };
  const near = (seen: readonly number[], wanted: readonly number[]) =>
    seen.every((channel, i) => Math.abs(channel - wanted[i]!) < 6);
  // Playwright's iPad prefers light, and the tablet follows its system.
  await expect.poll(async () => near(await corner(), await tokenRgb(page, '--background'))).toBe(true);
  const light = await corner();

  await page.getByTestId('theme-button').click();
  await expect(page.getByTestId('theme-button')).toHaveAttribute('aria-label', 'Theme: Dark');
  const dark = await tokenRgb(page, '--background');
  expect(near(light, dark), 'light and dark backgrounds differ').toBe(false);
  await expect.poll(async () => near(await corner(), dark)).toBe(true);
});
