import type { Locator, Page } from '@playwright/test';
import { decodePng, pngBytes, type Rgb } from '@innboard/test-utils';
import { droppableConnection, expect, test, tokenRgb, type TableServer } from '../fixtures.js';

/*
 * The TV's Stage (DESIGN_SYSTEM §9.7.1) in real WebKit, for what a test without a browser cannot show: the classes
 * really move something, the canvas really glides and fades, "reduce motion" stops all of it, and nobody can pan or
 * zoom a TV.
 */

const TV = 'Desktop Safari (WebKit)';
test.use({ viewport: { width: 1920, height: 1080 } });

// A plain sky-blue map of 6 x 4 squares of 70 px, with its bottom-right quarter hidden.
const WIDTH = 420;
const HEIGHT = 280;
const CELL = 70;
const SKY: Rgb = [10, 90, 200];
const GOBLIN_HEX = '#d62828';
const GOBLIN: Rgb = [0xd6, 0x28, 0x28];
const MAP = pngBytes(WIDTH, HEIGHT, () => SKY);
const HIDDEN_POINT = [315, 175] as const;

type Cell = readonly [column: number, row: number];
const START: Cell = [0, 0];
const END: Cell = [2, 0];
/** On a token's disc, away from its letter and its rim. */
const onDisc = (cell: Cell): readonly [number, number] => [
  cell[0] * CELL + CELL / 2 + CELL * 0.28,
  cell[1] * CELL + CELL / 2,
];

const idOf = (reply: { json: { data?: unknown } | null }) =>
  (reply.json!.data as { id: string }).id;

async function clear(table: TableServer): Promise<void> {
  const handouts = (await table.api('GET', `${table.scope}/handouts`)).json?.data as {
    handouts: Array<{ id: string }>;
  };
  for (const handout of handouts.handouts)
    await table.api('DELETE', `${table.scope}/handouts/${handout.id}`);
  await table.clearMaps();
  const tokens = (await table.api('GET', `${table.scope}/token-definitions`)).json?.data as {
    definitions: Array<{ id: string }>;
  };
  // A character's own token goes with its character, not on its own.
  const characters = (await table.api('GET', `${table.scope}/characters`)).json?.data as {
    characters: Array<{ id: string }>;
  };
  for (const character of characters.characters)
    await table.api('DELETE', `${table.scope}/characters/${character.id}`);
  for (const definition of tokens.definitions)
    await table.api('DELETE', `${table.scope}/token-definitions/${definition.id}`);
}

test.beforeEach(async ({ table }, testInfo) => {
  test.skip(testInfo.project.name !== TV, 'The TV only.');
  test.skip(table.lanUrl === null, table.noLanReason ?? 'No LAN address.');
  await clear(table);
});
test.afterEach(async ({ table }) => clear(table));

/** A captioned map with a hidden area and a goblin, not yet on the table. */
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
  const areaId = idOf(
    await table.api('POST', `${table.scope}/maps/${mapId}/areas`, {
      json: { name: 'Treasure', column: 3, row: 2, width: 3, height: 2 },
    }),
  );
  const definition = await table.api('POST', `${table.scope}/token-definitions`, {
    json: { name: 'Goblin', color: GOBLIN_HEX },
  });
  const placed = await table.api('POST', `${table.scope}/maps/${mapId}/tokens`, {
    json: { definitionId: idOf(definition), column: START[0], row: START[1], hidden: false },
  });
  expect(placed.status).toBe(201);
  // The first map ever made goes on the table by itself (API §14): take it off, so each test puts it out.
  await putOnTheTable(table, null);
  return { mapId, areaId, tokenId: (placed.json!.data as { ids: string[] }).ids[0]! };
}

async function putOnTheTable(table: TableServer, mapId: string | null) {
  const reply = await table.api('PUT', `${table.scope}/table/map`, { json: { mapId } });
  expect(reply.status).toBe(204);
}

async function joinAsTv(page: Page, table: TableServer): Promise<string> {
  await page.goto(`${table.lanUrl}/join`);
  const shortId = page.getByTestId('device-id');
  await expect(shortId).toHaveText(/^[A-HJ-NP-Z2-9]{4}$/);
  const code = (await shortId.textContent())!;
  await table.assign(code, 'DISPLAY');
  await expect(page.getByTestId('view-display')).toBeVisible();
  return (await table.devices()).find((device) => device.shortId === code)!.id;
}

const hostOf = (page: Page) => page.getByTestId('map-host');
const canvasOf = (page: Page) => page.locator('[data-testid="map-host"] canvas');

/** The TV with its map drawn, the title card gone and the map bright again, so the pixels are the map's own. */
async function settled(page: Page) {
  await expect(hostOf(page)).toHaveAttribute('data-map-state', 'ready');
  await expect(page.getByTestId('caption-banner')).toBeVisible();
  await expect(page.getByTestId('stage-map')).toHaveCSS('filter', 'none');
}

/** The colour drawn at a point of the map, the view fitting the whole map with 8 px around it. */
async function drawnAt(canvas: Locator, [x, y]: readonly [number, number]): Promise<Rgb> {
  const box = (await canvas.boundingBox())!;
  const zoom = Math.min((box.width - 16) / WIDTH, (box.height - 16) / HEIGHT);
  const png = decodePng(await canvas.screenshot());
  const scale = png.width / box.width;
  return png.rgb(
    Math.round(((box.width - WIDTH * zoom) / 2 + x * zoom) * scale),
    Math.round(((box.height - HEIGHT * zoom) / 2 + y * zoom) * scale),
  );
}

async function expectDrawn(page: Page, point: readonly [number, number], expected: Rgb) {
  await expect(async () => {
    const seen = await drawnAt(canvasOf(page), point);
    const near = seen.every((channel, i) => Math.abs(channel - expected[i]!) <= 14);
    expect(near, `at map point ${point}: wanted ${expected}, saw ${seen}`).toBe(true);
  }).toPass();
}

const animationOf = (locator: Locator) =>
  locator.evaluate((element) => getComputedStyle(element).animationName);

/** Notes when the map starts and stops moving, as the page says it on `data-moving`. */
async function recordMotion(page: Page) {
  await hostOf(page).evaluate((host) => {
    const log: Array<{ moving: boolean; at: number }> = [];
    (window as unknown as { motionLog: typeof log }).motionLog = log;
    new MutationObserver(() => {
      const moving = host.dataset.moving === 'true';
      if (log.at(-1)?.moving !== moving) log.push({ moving, at: performance.now() });
    }).observe(host, { attributeFilter: ['data-moving'] });
  });
}

/** How long the first movement noted lasted, in milliseconds; 0 while it has not ended. */
const movedFor = (page: Page) =>
  page.evaluate(() => {
    const { motionLog } = window as unknown as {
      motionLog: Array<{ moving: boolean; at: number }>;
    };
    const from = motionLog.findIndex((entry) => entry.moving);
    const to = motionLog[from + 1];
    return from >= 0 && to ? to.at - motionLog[from]!.at : 0;
  });

/** How many pixels inside a rectangle of the map are close to the names' colour (a token), and how many close to black. */
async function inkIn(canvas: Locator, [left, top, right, bottom]: readonly number[]) {
  const box = (await canvas.boundingBox())!;
  const zoom = Math.min((box.width - 16) / WIDTH, (box.height - 16) / HEIGHT);
  const png = decodePng(await canvas.screenshot());
  const scale = png.width / box.width;
  const onScreen = (value: number, length: number, size: number) =>
    Math.round(((size - length * zoom) / 2 + value * zoom) * scale);
  const letters = await tokenRgb(canvas.page(), '--map-letters');
  const ink = { cream: 0, black: 0 };
  for (let y = onScreen(top!, HEIGHT, box.height); y < onScreen(bottom!, HEIGHT, box.height); y++)
    for (let x = onScreen(left!, WIDTH, box.width); x < onScreen(right!, WIDTH, box.width); x++) {
      const seen = png.rgb(x, y);
      if (seen.every((channel, i) => Math.abs(channel - letters[i]!) < 30)) ink.cream += 1;
      if (seen.every((channel) => channel < 40)) ink.black += 1;
    }
  return ink;
}

/** The strip under a token's disc, inside its column and clear of the grid's own lines. */
const under = ([column, row]: Cell) => [
  column * CELL + 5,
  (row + 1) * CELL + 4,
  (column + 1) * CELL - 5,
  (row + 1) * CELL + 22,
];

/** The strip over a token's disc, likewise. */
const above = ([column, row]: Cell) => [
  column * CELL + 5,
  row * CELL - 22,
  (column + 1) * CELL - 5,
  row * CELL - 4,
];

test("writes a PC's name under its token, outlined, and only the glyph of any other", async ({
  page,
  table,
}) => {
  const { mapId } = await makeLevel(table);
  const ada = idOf(await table.api('POST', `${table.scope}/characters`, { json: { name: 'Ada' } }));
  const definitions = (await table.api('GET', `${table.scope}/token-definitions`)).json?.data as {
    definitions: Array<{ id: string; characterId: string | null }>;
  };
  const pc = definitions.definitions.find((definition) => definition.characterId === ada)!;
  const PC: Cell = [1, 1];
  const placed = await table.api('POST', `${table.scope}/maps/${mapId}/tokens`, {
    json: { definitionId: pc.id, column: PC[0], row: PC[1], hidden: false },
  });
  const pcToken = (placed.json!.data as { ids: string[] }).ids[0]!;
  await putOnTheTable(table, mapId);
  await joinAsTv(page, table);
  await settled(page);
  await expect(hostOf(page)).toHaveAttribute('data-token-count', '2');

  // Cream letters with a dark outline under the character's token...
  await expect(async () => {
    const ink = await inkIn(canvasOf(page), under(PC));
    expect(ink.cream, 'cream letters under the PC').toBeGreaterThan(100);
    expect(ink.black, 'their black outline').toBeGreaterThan(100);
  }).toPass({ timeout: 10_000 });
  // ...and nothing but the floor under the goblin.
  expect(await inkIn(canvasOf(page), under(START))).toEqual({ cream: 0, black: 0 });

  // On the last row there is no room underneath: the name goes above the token, not over it.
  const last: Cell = [PC[0], HEIGHT / CELL - 1];
  await table.api('PATCH', `${table.scope}/map-tokens/${pcToken}`, {
    json: { column: last[0], row: last[1] },
  });
  await expect(async () => {
    const ink = await inkIn(canvasOf(page), above(last));
    expect(ink.cream, 'cream letters above the PC on the last row').toBeGreaterThan(100);
    expect(ink.black, 'their black outline').toBeGreaterThan(100);
  }).toPass({ timeout: 10_000 });
});

test('waits for phones with the generic QR and the names nobody holds, until one takes it', async ({
  page,
  table,
  browser,
}) => {
  for (const name of ['Ada', 'Bram'])
    await table.api('POST', `${table.scope}/characters`, { json: { name } });
  await joinAsTv(page, table);

  await expect(page.getByRole('heading', { name: 'Scan to join' })).toBeVisible();
  await expect(page.getByTestId('idle-address')).toHaveText(table.lanUrl!);
  const code = page.getByRole('img', { name: 'Scan to join' });
  // Large enough to be scanned from the sofa.
  await expect.poll(async () => (await code.boundingBox())?.width ?? 0).toBeGreaterThan(380);
  const waiting = page.getByTestId('idle-waiting').getByRole('listitem');
  await expect(waiting).toHaveText([/Ada$/, /Bram$/]);

  const context = await browser.newContext({ viewport: { width: 375, height: 667 } });
  try {
    const phone = await context.newPage();
    const take = async (name: string) => {
      await phone.goto(`${table.lanUrl}/join`);
      const shortId = phone.getByTestId('device-id');
      await expect(shortId).toHaveText(/^[A-HJ-NP-Z2-9]{4}$/);
      await table.assign((await shortId.textContent())!, 'PLAYER');
      await phone.getByRole('button', { name: `Play ${name}` }).click();
    };
    await take('Ada');
    await expect(waiting).toHaveText([/Bram$/]);

    // A second phone takes the last one: only the code is left.
    await context.clearCookies();
    await take('Bram');
    await expect(page.getByTestId('idle-waiting')).toHaveCount(0);
    await expect(code).toBeVisible();
  } finally {
    await context.close();
  }
});

test('announces a map put out with a title card that settles into a banner', async ({
  page,
  table,
}) => {
  const { mapId } = await makeLevel(table);
  await joinAsTv(page, table);
  await expect(page.getByTestId('view-display')).toContainText('Scan to join');

  await putOnTheTable(table, mapId);
  const card = page.getByTestId('title-card');
  await expect(card).toHaveText('The cellar');
  expect(await animationOf(card)).toBe('title-card');
  expect(
    await page.getByTestId('stage-map').evaluate((el) => getComputedStyle(el).filter),
  ).toContain('blur');

  const banner = page.getByTestId('caption-banner');
  await expect(banner).toHaveText('The cellar');
  await expect(card).toHaveCount(0);
  // A thin band across the top, with the whole map below it.
  const band = (await banner.boundingBox())!;
  const map = (await canvasOf(page).boundingBox())!;
  expect(band.y).toBe(0);
  expect(band.width).toBe(1920);
  expect(map.y).toBeGreaterThanOrEqual(band.height);
  expect(map.y + map.height).toBeLessThanOrEqual(1080);
});

test('glides a moved token to its square and fades a revealed room in', async ({ page, table }) => {
  const { mapId, areaId, tokenId } = await makeLevel(table);
  await putOnTheTable(table, mapId);
  await joinAsTv(page, table);
  await settled(page);
  await expectDrawn(page, onDisc(START), GOBLIN);
  await expectDrawn(page, HIDDEN_POINT, await tokenRgb(page, '--map-cover'));

  await recordMotion(page);
  await table.api('PATCH', `${table.scope}/map-tokens/${tokenId}`, {
    json: { column: END[0], row: END[1] },
  });
  await expect(hostOf(page)).toHaveAttribute('data-glides', '1');
  await expect.poll(() => movedFor(page)).toBeGreaterThan(500);
  await expectDrawn(page, onDisc(END), GOBLIN);
  await expectDrawn(page, onDisc(START), SKY);

  await recordMotion(page);
  await table.api('PATCH', `${table.scope}/map-areas/${areaId}`, { json: { hidden: false } });
  await expect(hostOf(page)).toHaveAttribute('data-fades', '1');
  await expect.poll(() => movedFor(page)).toBeGreaterThan(700);
  await expectDrawn(page, HIDDEN_POINT, SKY);
});

test('changes instantly when the system asks for reduced motion', async ({ page, table }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const { mapId, areaId, tokenId } = await makeLevel(table);
  const tv = await joinAsTv(page, table);
  await putOnTheTable(table, mapId);

  const card = page.getByTestId('title-card');
  await expect(card).toHaveText('The cellar');
  expect(await animationOf(card)).toBe('none');
  await settled(page);
  expect(await animationOf(page.getByTestId('caption-banner'))).toBe('none');

  await table.api('PATCH', `${table.scope}/map-tokens/${tokenId}`, {
    json: { column: END[0], row: END[1] },
  });
  await table.api('PATCH', `${table.scope}/map-areas/${areaId}`, { json: { hidden: false } });
  await expectDrawn(page, onDisc(END), GOBLIN);
  await expectDrawn(page, HIDDEN_POINT, SKY);
  await expect(hostOf(page)).not.toHaveAttribute('data-glides');
  await expect(hostOf(page)).not.toHaveAttribute('data-fades');

  const id = idOf(
    await table.api('POST', `${table.scope}/handouts`, {
      json: { title: 'Letter', document: { heading: 'Meet me', sections: [] } },
    }),
  );
  await table.api('POST', `${table.scope}/handouts/${id}/publish`);
  await table.api('PUT', `${table.scope}/table/screens/${tv}/handout`, { json: { handoutId: id } });
  const shown = page.getByTestId('shown-handout');
  await expect(shown).toContainText('Meet me');
  expect(await animationOf(shown)).toBe('none');
  expect(
    await page.getByTestId('stage-map').evaluate((el) => getComputedStyle(el).transitionDuration),
  ).toBe('0s');
});

test('is never panned or zoomed by a mouse or a trackpad', async ({ page, table }) => {
  const { mapId } = await makeLevel(table);
  await putOnTheTable(table, mapId);
  await joinAsTv(page, table);
  await settled(page);
  const fitted = await hostOf(page).getAttribute('data-viewport');
  expect(fitted).toBeTruthy();

  await page.mouse.move(960, 600);
  await page.mouse.wheel(0, -600);
  await page.mouse.down();
  await page.mouse.move(1200, 700, { steps: 6 });
  await page.mouse.up();
  // A change the TV does draw, so that the wheel and the drag have certainly been handled by now.
  await table.api('PATCH', `${table.scope}/maps/${mapId}`, { json: { caption: 'Below' } });
  await expect(page.getByTestId('caption-banner')).toHaveText('Below');
  expect(await hostOf(page).getAttribute('data-viewport')).toBe(fitted);
});

test('shows a handout as a card over the blurred map, and a dropped connection as a pill', async ({
  page,
  table,
}) => {
  const line = await droppableConnection(page);
  const { mapId } = await makeLevel(table);
  await putOnTheTable(table, mapId);
  const tv = await joinAsTv(page, table);
  await settled(page);

  const picture = idOf(
    await table.api('POST', `${table.scope}/handouts/image?title=Sketch`, {
      bytes: pngBytes(300, 900, () => SKY),
    }),
  );
  await table.api('POST', `${table.scope}/handouts/${picture}/publish`);
  const show = (handoutId: string | null) =>
    table.api('PUT', `${table.scope}/table/screens/${tv}/handout`, { json: { handoutId } });
  expect((await show(picture)).status).toBe(204);

  const shown = page.getByTestId('shown-handout');
  await expect(shown).toBeVisible();
  await expect(canvasOf(page)).toBeVisible();
  await expect
    .poll(() => page.getByTestId('stage-map').evaluate((el) => getComputedStyle(el).filter))
    .toContain('blur');
  // A card in the middle of the screen, with the room still in view around it, and the picture fitted inside it.
  await expect
    .poll(async () => {
      const card = (await shown.boundingBox())!;
      const image = (await shown.getByRole('img').boundingBox())!;
      return (
        card.x > 100 &&
        card.y > 20 &&
        card.width < 1920 - 200 &&
        card.height <= 1080 - 40 &&
        image.y >= card.y &&
        image.y + image.height <= card.y + card.height
      );
    })
    .toBe(true);

  await line.drop();
  const pill = page.getByTestId('connection-status');
  await expect(pill).toBeVisible({ timeout: 25_000 });
  const box = (await pill.boundingBox())!;
  expect(Math.abs(box.x + box.width / 2 - 960)).toBeLessThan(10);
  expect(box.y).toBeLessThan(100);
  line.restore();
  await expect(pill).toHaveCount(0, { timeout: 25_000 });

  expect((await show(null)).status).toBe(204);
  await expect(shown).toHaveCount(0);
  await expect(page.getByTestId('caption-banner')).toBeVisible();
});
