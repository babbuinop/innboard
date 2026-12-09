import type { ConsoleMessage, Locator, Page } from '@playwright/test';
import { decodePng, fictionalPackMarkers as marker, type Rgb } from '@innboard/test-utils';
import { expect, test, type TableServer } from '../fixtures.js';

/** The class and view a device of each project plays: a phone, the shared tablet, a TV. */
const ROLE_BY_PROJECT: Record<
  string,
  { deviceClass: 'PLAYER' | 'INTERACTIVE' | 'DISPLAY'; view: string }
> = {
  'iPhone (WebKit)': { deviceClass: 'PLAYER', view: 'player' },
  'iPad (WebKit)': { deviceClass: 'INTERACTIVE', view: 'interactive' },
  'Desktop Safari (WebKit)': { deviceClass: 'DISPLAY', view: 'display' },
};

// The fictional drawing (`fictional/rooms`): a hall and an annex, a vault below them, squares of 40 drawing units.
const DRAWING = 'fictional/rooms';
const NAME = 'The tower the players must not name';
const WIDTH = 1660;
const HEIGHT = 880;
const CELL = 40;
/** Points inside the hall, inside the (hidden) vault, and far from every room. In drawing units. */
const HALL = [300, 330] as const;
const VAULT = [200, 560] as const;
const NOWHERE = [1500, 820] as const;
/** Points on the barricade overlay (a plank a square wide and three long, in the annex), the annex's bare floor when it is off. */
const BARRICADE: ReadonlyArray<readonly [number, number]> = [
  [660, 280],
  [669, 300],
  [678, 330],
];

const GOBLIN_HEX = '#d62828';
const GOBLIN: Rgb = [0xd6, 0x28, 0x28];

type Cell = readonly [column: number, row: number];
const START: Cell = [4, 5];

test.beforeEach(async ({ table }) => {
  await table.clearMaps();
  const characters = (await table.api('GET', `${table.scope}/characters`)).json?.data as {
    characters: Array<{ id: string }>;
  };
  for (const character of characters.characters)
    await table.api('DELETE', `${table.scope}/characters/${character.id}`);
  const tokens = (await table.api('GET', `${table.scope}/token-definitions`)).json?.data as {
    definitions: Array<{ id: string }>;
  };
  for (const definition of tokens.definitions)
    await table.api('DELETE', `${table.scope}/token-definitions/${definition.id}`);
});

const screenshotUntil = new WeakMap<Page, number>();
const TOOL_NOISE = /Refused to apply a stylesheet/;

function watchProblems(page: Page): string[] {
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));
  page.on('console', (message: ConsoleMessage) => {
    if (message.type() !== 'error') return;
    const duringScreenshot = Date.now() < (screenshotUntil.get(page) ?? 0);
    if (duringScreenshot && TOOL_NOISE.test(message.text())) return;
    problems.push(`console: ${message.text()}`);
  });
  return problems;
}

/** Where a point of the map lands on its canvas, given how the view fits the whole map with 8 px around it. */
function screenOf(box: { width: number; height: number }, point: readonly [number, number]) {
  const zoom = Math.min((box.width - 16) / WIDTH, (box.height - 16) / HEIGHT);
  return {
    x: (box.width - WIDTH * zoom) / 2 + point[0] * zoom,
    y: (box.height - HEIGHT * zoom) / 2 + point[1] * zoom,
    zoom,
  };
}

const distance = (a: Rgb, b: Rgb) => Math.max(...a.map((channel, i) => Math.abs(channel - b[i]!)));
const near = (actual: Rgb, expected: Rgb, tolerance = 14) =>
  distance(actual, expected) <= tolerance;

/** The colour the browser really drew at a spot of the canvas (css pixels from its top-left corner). */
async function colourAt(canvas: Locator, css: { x: number; y: number }): Promise<Rgb> {
  const box = (await canvas.boundingBox())!;
  const page = canvas.page();
  screenshotUntil.set(page, Number.POSITIVE_INFINITY);
  const taken = await canvas.screenshot();
  screenshotUntil.set(page, Date.now() + 1500);
  const png = decodePng(taken);
  const x = Math.min(png.width - 1, Math.max(0, Math.round((css.x / box.width) * png.width)));
  const y = Math.min(png.height - 1, Math.max(0, Math.round((css.y / box.height) * png.height)));
  return png.rgb(x, y);
}

const drawnAt = async (canvas: Locator, point: readonly [number, number]) => {
  const box = (await canvas.boundingBox())!;
  return colourAt(canvas, screenOf(box, point));
};

/** A point on a token's disc that is neither its letter nor its rim. */
const onDisc = (cell: Cell): readonly [number, number] => [
  cell[0] * CELL + CELL / 2 + CELL * 0.28,
  cell[1] * CELL + CELL / 2,
];

async function expectDisc(canvas: Locator, cell: Cell, expected: Rgb | 'none') {
  await expect(async () => {
    const seen = await drawnAt(canvas, onDisc(cell));
    if (expected === 'none') {
      const nothing = await drawnAt(canvas, NOWHERE);
      expect(near(seen, GOBLIN, 30), `square ${cell} still shows a token`).toBe(false);
      void nothing;
    } else {
      expect(near(seen, expected), `square ${cell}: wanted ${expected}, saw ${seen}`).toBe(true);
    }
  }).toPass();
}

const canvasOf = (page: Page) => page.locator('[data-testid="map-host"] canvas');
const hostOf = (page: Page) => page.getByTestId('map-host');
const idOf = (reply: { json: { data?: unknown } | null }) =>
  (reply.json!.data as { id: string }).id;

/** A dungeon with a drawn map of the fictional drawing, as a fixture makes it. */
async function makeDrawnMap(
  table: TableServer,
  settings: Record<string, unknown>,
  dungeonId?: string,
  name = NAME,
  drawingRef = DRAWING,
) {
  let dungeon = dungeonId;
  if (!dungeon) {
    dungeon = idOf(
      await table.api('POST', `${table.scope}/dungeons`, { json: { name: 'The Keep' } }),
    );
  }
  const created = await table.api('POST', `${table.scope}/maps/drawn`, {
    json: { name, caption: 'Ground floor', dungeonId: dungeon, drawingRef, settings },
  });
  expect(created.status).toBe(201);
  return { mapId: idOf(created), dungeonId: dungeon };
}

const VAULT_HIDDEN = { revealed: { hall: true, annex: true } };
const VAULT_SHOWN = { revealed: { hall: true, annex: true, vault: true } };

async function goblinOn(table: TableServer, mapId: string): Promise<string> {
  const definition = await table.api('POST', `${table.scope}/token-definitions`, {
    json: { name: 'Goblin', color: GOBLIN_HEX },
  });
  expect(definition.status).toBe(201);
  const placed = await table.api('POST', `${table.scope}/maps/${mapId}/tokens`, {
    json: { definitionId: idOf(definition), column: START[0], row: START[1], hidden: false },
  });
  expect(placed.status).toBe(201);
  return (placed.json!.data as { ids: string[] }).ids[0]!;
}

/**
 * A screen (a TV or the tablet) dims a new map behind its title card, and brightens it over a moment once the caption is a banner: only then
 * are the pixels the map's own.
 */
async function brightened(page: Page) {
  await expect(page.getByTestId('caption-banner')).toBeVisible();
  await expect(page.getByTestId('stage-map')).toHaveCSS('filter', 'none');
}

async function joinAs(page: Page, table: TableServer, projectName: string) {
  const { deviceClass, view } = ROLE_BY_PROJECT[projectName]!;
  await page.goto(`${table.lanUrl}/join`);
  const id = page.getByTestId('device-id');
  await expect(id).toHaveText(/^[A-HJ-NP-Z2-9]{4}$/);
  await table.assign((await id.textContent())!, deviceClass);
  if (deviceClass === 'PLAYER') {
    await expect(page.getByTestId('character-picker')).toBeVisible();
    await page.getByRole('button', { name: 'Play Mira' }).click();
    // A phone with a character opens on its Character tab: the map is behind the other one.
    await page.getByRole('tab', { name: 'Map' }).click();
  }
  await expect(hostOf(page)).toHaveAttribute('data-map-state', 'ready');
  await expect(page.getByTestId(`view-${view}`)).toBeVisible();
  if (view !== 'player') await brightened(page);
  return { view, deviceClass };
}

async function drag(page: Page, from: Cell, to: Cell) {
  const canvas = canvasOf(page);
  const box = (await canvas.boundingBox())!;
  const centre = (cell: Cell) => {
    const spot = screenOf(box, [cell[0] * CELL + CELL / 2, cell[1] * CELL + CELL / 2]);
    return { x: box.x + spot.x, y: box.y + spot.y };
  };
  const [a, b] = [centre(from), centre(to)];
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 });
  await page.mouse.move(b.x, b.y, { steps: 4 });
  await page.mouse.up();
}

/** Mira's token, painted like the goblin, where the goblin would stand: the tablet moves the PCs only (ADR-034). */
async function miraOn(table: TableServer, mapId: string): Promise<void> {
  const { definitions } = (await table.api('GET', `${table.scope}/token-definitions`)).json!
    .data as { definitions: Array<{ id: string; characterId: string | null }> };
  const mira = definitions.find((definition) => definition.characterId !== null)!;
  const painted = await table.api('PATCH', `${table.scope}/token-definitions/${mira.id}`, {
    json: { color: GOBLIN_HEX },
  });
  expect(painted.status).toBeLessThan(300);
  const placed = await table.api('POST', `${table.scope}/maps/${mapId}/tokens`, {
    json: { definitionId: mira.id, column: START[0], row: START[1], hidden: false },
  });
  expect(placed.status).toBe(201);
}

const where = async (table: TableServer, label = 'Goblin 1') => {
  const data = (await table.api('GET', `${table.scope}/token-definitions`)).json!.data as {
    instances: Array<{ label: string; column: number; row: number }>;
  };
  const found = data.instances.find((i) => i.label === label)!;
  return [found.column, found.row];
};

test.describe('adding a drawn map in the GM console', () => {
  // Playwright insists the first argument is a destructuring pattern, even when no fixture is wanted.
  // eslint-disable-next-line no-empty-pattern
  test.beforeEach(({}, testInfo) => {
    test.skip(
      testInfo.project.name !== 'Desktop Safari (WebKit)',
      'The console is checked once, on the desktop.',
    );
  });

  test('adds one from its card in the gallery, and opens it', async ({ page, table }) => {
    const problems = watchProblems(page);
    await table.api('POST', `${table.scope}/dungeons`, { json: { name: 'The Keep' } });
    await page.goto(`${table.planningUrl}/gm/`);
    await page.getByTestId('nav-maps').click();

    await page.getByRole('button', { name: 'Add a drawn map' }).click();
    await page.getByLabel('Drawing').selectOption(DRAWING);
    await page.getByLabel('Name of the drawn map').fill(NAME);
    await page.getByRole('button', { name: 'Add drawn map' }).click();

    await expect(page.getByRole('heading', { name: NAME, level: 2 })).toBeVisible();
    await expect(hostOf(page)).toHaveAttribute('data-map-state', 'ready');
    // A drawing's own tools: its rooms, and its overlays and options with the calibration. No Grid tab.
    await expect(page.getByRole('button', { name: 'Draw an area' })).toHaveCount(0);
    await expect(page.getByRole('tab', { name: /^Grid/ })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Rooms' })).toBeVisible();
    await page.getByRole('tab', { name: 'Display' }).click();
    await expect(page.getByRole('heading', { name: 'Overlays' })).toBeVisible();
    const grid = page.getByLabel('Draw the grid');
    const before = await grid.isChecked();
    await grid.click();
    await expect(grid).toBeChecked({ checked: !before });
    await expect(page.getByRole('button', { name: 'Apply the grid' })).toBeVisible();
    await page.getByRole('button', { name: 'All maps' }).click();
    await expect(
      page.getByRole('listitem').filter({ hasText: NAME }).getByTestId('map-badge'),
    ).toContainText(['Drawn']);
    expect(problems).toEqual([]);
  });
});

test.describe('a drawn map on a device at the table', () => {
  test.beforeEach(async ({ table }) => {
    test.skip(table.lanUrl === null, table.noLanReason ?? 'No LAN address.');
    // A phone must pick a character before it sees anything.
    await table.api('POST', `${table.scope}/characters`, { json: { name: 'Mira' } });
  });

  test('is drawn on the screen: the rooms the GM revealed, a hidden room as nothing, and the tokens above @check-12', async ({
    page,
    table,
  }, testInfo) => {
    const problems = watchProblems(page);
    const requested: string[] = [];
    page.on('request', (request) => requested.push(request.url()));
    const { mapId } = await makeDrawnMap(table, VAULT_HIDDEN);
    await goblinOn(table, mapId);
    await joinAs(page, table, testInfo.project.name);
    const canvas = canvasOf(page);

    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Ground floor');
    expect(await page.evaluate(() => window.isSecureContext)).toBe(false);
    await expectDisc(canvas, START, GOBLIN);

    await expect(async () => {
      const nothing = await drawnAt(canvas, NOWHERE);
      const hall = await drawnAt(canvas, HALL);
      expect(
        distance(hall, nothing),
        `the hall ${hall} against nothing ${nothing}`,
      ).toBeGreaterThan(25);
    }).toPass();

    // The device asked for the drawing of the table, at an address with a key, and nothing private is in the page.
    const drawings = requested.filter((url) => url.includes('/drawing.svg'));
    expect(drawings.length).toBeGreaterThan(0);
    const text = (await page.content()) + (await page.locator('body').innerText());
    for (const secret of [NAME, DRAWING, marker.vaultLabel, marker.vault, 'Barricade'])
      expect(text).not.toContain(secret);
    for (const url of requested) expect(url).not.toMatch(/Hidden|vault|fictional/i);
    expect(problems).toEqual([]);
  });

  test('shows a revealed room, and the table follows the GM from one drawn map to another', async ({
    page,
    table,
  }, testInfo) => {
    const problems = watchProblems(page);
    // One map per drawing: "the vault hidden" is the drawing that has no vault, which is what the table must see.
    const hidden = await makeDrawnMap(
      table,
      VAULT_HIDDEN,
      undefined,
      NAME,
      'fictional/rooms-without-vault',
    );
    const shown = await makeDrawnMap(
      table,
      VAULT_SHOWN,
      hidden.dungeonId,
      'The same tower, opened',
    );
    const { view } = await joinAs(page, table, testInfo.project.name);
    const canvas = canvasOf(page);
    const putOut = async (mapId: string) => {
      expect((await table.api('PUT', `${table.scope}/table/map`, { json: { mapId } })).status).toBe(
        204,
      );
      if (view === 'player') return;
      await expect(page.getByTestId('title-card')).toBeVisible();
      await brightened(page);
    };
    // Once the rooms are drawn, what the vault looks like while it is hidden: the drawing's solid wall.
    let wall: Rgb = [0, 0, 0];
    await expect(async () => {
      const nothing = await drawnAt(canvas, NOWHERE);
      expect(distance(await drawnAt(canvas, HALL), nothing)).toBeGreaterThan(25);
      wall = await drawnAt(canvas, VAULT);
    }).toPass();
    const vaultLooksLikeWall = async (expected: boolean) =>
      expect(async () => {
        const vault = await drawnAt(canvas, VAULT);
        expect(near(vault, wall, 6), `vault ${vault}, wall ${wall}`).toBe(expected);
      }).toPass();

    await putOut(shown.mapId);
    await vaultLooksLikeWall(false); // the revealed room is drawn: floor, not wall
    await putOut(hidden.mapId);
    await vaultLooksLikeWall(true);
    expect(problems).toEqual([]);
  });

  test('a room the GM reveals and an overlay the GM switches on appear on the screen, and go again when switched back @check-13', async ({
    page,
    table,
  }, testInfo) => {
    const problems = watchProblems(page);
    const { mapId } = await makeDrawnMap(table, VAULT_HIDDEN);
    const { view } = await joinAs(page, table, testInfo.project.name);
    const canvas = canvasOf(page);
    const change = async (json: Record<string, unknown>) =>
      expect(
        (await table.api('PATCH', `${table.scope}/maps/${mapId}/drawn`, { json })).status,
      ).toBe(204);
    // What the vault and the barricade's spot look like before: wall, and the annex's bare floor.
    let wall: Rgb = [0, 0, 0];
    let floor: Rgb[] = [];
    await expect(async () => {
      const nothing = await drawnAt(canvas, NOWHERE);
      expect(distance(await drawnAt(canvas, HALL), nothing)).toBeGreaterThan(25);
      wall = await drawnAt(canvas, VAULT);
      floor = [];
      for (const point of BARRICADE) floor.push(await drawnAt(canvas, point));
    }).toPass();
    const looksLike = (point: readonly [number, number], expected: Rgb, same: boolean) =>
      expect(async () => {
        const seen = await drawnAt(canvas, point);
        expect(
          near(seen, expected, 6),
          `${point}: saw ${seen}, the earlier look was ${expected}`,
        ).toBe(same);
      }).toPass();
    /** The barricade is drawn when some point on it no longer looks as the bare floor did, and not when all still do. */
    const barricade = (drawn: boolean) =>
      expect(async () => {
        const seen: Rgb[] = [];
        for (const point of BARRICADE) seen.push(await drawnAt(canvas, point));
        const moved = seen.filter((colour, i) => distance(colour, floor[i]!) > 25);
        expect(
          moved.length > 0,
          `on the barricade: saw ${seen.join(' | ')}, bare floor ${floor.join(' | ')}`,
        ).toBe(drawn);
      }).toPass();

    await change({ revealed: { vault: true } });
    await looksLike(VAULT, wall, false); // the revealed room is drawn: floor, not wall
    await barricade(false); // and nothing else changed

    await change({ overlays: { barricade: true } });
    await barricade(true); // the barricade is drawn

    await change({ revealed: { vault: false }, overlays: { barricade: false } });
    await looksLike(VAULT, wall, true); // gone again, as if it had never been shown
    await barricade(false);
    // On a screen each of the three new pictures faded in over the one before; a phone just redraws.
    if (view !== 'player') await expect(hostOf(page)).toHaveAttribute('data-fades', '3');
    else await expect(hostOf(page)).not.toHaveAttribute('data-fades');

    // Nothing that names a room, an overlay or an option reached the page.
    const text = (await page.content()) + (await page.locator('body').innerText());
    for (const secret of [marker.vaultLabel, marker.barricadeLabel, 'barricade', 'vault'])
      expect(text).not.toContain(secret);
    expect(problems).toEqual([]);
  });

  test("the tablet drags a PC's token across the drawing, and the table follows", async ({
    page,
    table,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'iPad (WebKit)', 'The shared tablet only.');
    const { mapId } = await makeDrawnMap(table, VAULT_HIDDEN);
    await miraOn(table, mapId);
    await joinAs(page, table, testInfo.project.name);
    const canvas = canvasOf(page);
    await expectDisc(canvas, START, GOBLIN);

    await drag(page, START, [7, 5]);
    await expect.poll(() => where(table, 'Mira')).toEqual([7, 5]);
    await expectDisc(canvas, [7, 5], GOBLIN);
    await expectDisc(canvas, START, 'none');
  });

  test('a TV moves nothing', async ({ page, table }, testInfo) => {
    test.skip(testInfo.project.name !== 'Desktop Safari (WebKit)', 'The TV only.');
    const { mapId } = await makeDrawnMap(table, VAULT_HIDDEN);
    await goblinOn(table, mapId);
    await joinAs(page, table, testInfo.project.name);
    await drag(page, START, [7, 5]);
    await page.waitForTimeout(400);
    expect(await where(table)).toEqual([...START]);
  });
});
