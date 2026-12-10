import type { ConsoleMessage, Locator, Page } from '@playwright/test';
import { decodePng, pngBytes, quadrants, type Rgb } from '@innboard/test-utils';
import { expect, test, tokenRgb, type TableServer } from '../fixtures.js';

/** The class and view a device of each project plays: a phone, the shared tablet, a TV. */
const ROLE_BY_PROJECT: Record<
  string,
  { deviceClass: 'PLAYER' | 'INTERACTIVE' | 'DISPLAY'; view: string }
> = {
  'iPhone (WebKit)': { deviceClass: 'PLAYER', view: 'player' },
  'iPad (WebKit)': { deviceClass: 'INTERACTIVE', view: 'interactive' },
  'Desktop Safari (WebKit)': { deviceClass: 'DISPLAY', view: 'display' },
};

// ---- the pictures: 6 x 4 squares of 70 px. The top-left quadrant is the GM's secret. -------------------------
const WIDTH = 420;
const HEIGHT = 280;
const CELL = 70;
const colours = quadrants(WIDTH, HEIGHT);
const GREY: Rgb = [90, 90, 90];
/** What the GM uploaded: a red quadrant that must never reach the table. */
const ORIGINAL = pngBytes(WIDTH, HEIGHT, colours);
/** The same picture with the secret painted over. */
const PLAYER = pngBytes(WIDTH, HEIGHT, (x, y) =>
  x < WIDTH / 2 && y < HEIGHT / 2 ? GREY : colours(x, y),
);
const OTHER = pngBytes(WIDTH, HEIGHT, () => [10, 90, 200]);

const RED: Rgb = [255, 0, 0];
const GREEN: Rgb = [0, 255, 0];
const BLUE: Rgb = [0, 0, 255];
const WHITE: Rgb = [255, 255, 255];
const SKY: Rgb = [10, 90, 200];

/** Points inside each quadrant, away from grid lines (multiples of 70) and from the quadrant borders. */
/** In the top-left quadrant but outside the area the console test draws (squares 1-2), which the GM sees dimmed. */
const OUTSIDE_THE_AREA = [35, 35] as const;
const POINT = {
  topLeft: [105, 105],
  topRight: [315, 105],
  bottomLeft: [105, 175],
  bottomRight: [315, 175],
} as const;

test.beforeEach(async ({ table }) => {
  await table.clearMaps();
});

/**
 * Playwright's screenshots inject a stylesheet of their own, which the console's strict Content-Security-Policy
 * (rightly) refuses and logs. That one message, while a screenshot is being taken or has just been, is the
 * tool's doing and not the page's; every other message, including any real policy violation, still counts.
 */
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

const near = (actual: Rgb, expected: Rgb, tolerance = 14) =>
  actual.every((channel, i) => Math.abs(channel - expected[i]!) <= tolerance);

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

/** A colour the map takes from the page's tokens. */
const tokenOf = (canvas: Locator, name: '--map-cover' | '--background') => tokenRgb(canvas.page(), name);

/** Waits until the browser has drawn the colour, and says what it saw instead if it never does. */
async function expectDrawn(canvas: Locator, point: readonly [number, number], expected: Rgb) {
  await expect(async () => {
    const box = (await canvas.boundingBox())!;
    const seen = await colourAt(canvas, screenOf(box, point));
    expect(near(seen, expected), `at map point ${point}: wanted ${expected}, saw ${seen}`).toBe(
      true,
    );
  }).toPass();
}

const canvasOf = (page: Page) => page.locator('[data-testid="map-host"] canvas');
const hostOf = (page: Page) => page.getByTestId('map-host');

interface BuiltMap {
  mapId: string;
  dungeonId: string;
}

/** A dungeon with one map, as the GM would make it, optionally with a player version and areas. */
async function makeLevel(
  table: TableServer,
  options: {
    name?: string;
    caption?: string;
    original?: Uint8Array;
    player?: Uint8Array;
    areas?: Array<{
      name: string;
      column: number;
      row: number;
      width: number;
      height: number;
      hidden?: boolean;
    }>;
    dungeonId?: string;
  } = {},
): Promise<BuiltMap> {
  let dungeonId = options.dungeonId;
  if (!dungeonId) {
    const dungeon = await table.api('POST', `${table.scope}/dungeons`, {
      json: { name: 'The Keep' },
    });
    dungeonId = (dungeon.json!.data as { id: string }).id;
  }
  const query = new URLSearchParams({ name: options.name ?? 'Vault of the lich', dungeonId });
  if (options.caption) query.set('caption', options.caption);
  const created = await table.api('POST', `${table.scope}/maps?${query}`, {
    bytes: options.original ?? ORIGINAL,
  });
  expect(created.status).toBe(201);
  const mapId = (created.json!.data as { id: string }).id;
  if (options.player) {
    expect(
      (
        await table.api('PUT', `${table.scope}/maps/${mapId}/player-asset`, {
          bytes: options.player,
        })
      ).status,
    ).toBe(204);
  }
  for (const area of options.areas ?? []) {
    const reply = await table.api('POST', `${table.scope}/maps/${mapId}/areas`, { json: area });
    expect(reply.status).toBe(201);
  }
  return { mapId, dungeonId };
}

async function joinAs(page: Page, table: TableServer, projectName: string) {
  const { deviceClass, view } = ROLE_BY_PROJECT[projectName]!;
  await page.goto(`${table.lanUrl}/join`);
  const id = page.getByTestId('device-id');
  await expect(id).toHaveText(/^[A-HJ-NP-Z2-9]{4}$/);
  await table.assign((await id.textContent())!, deviceClass);
  await expect(page.getByTestId(`view-${view}`)).toBeVisible();
  return { view, deviceClass };
}

test.describe('the map on a device at the table', () => {
  test.beforeEach(({ table }) => {
    test.skip(table.lanUrl === null, table.noLanReason ?? 'No LAN address.');
  });

  test('is the player version, covered where something is hidden, and never the original', async ({
    page,
    table,
  }, testInfo) => {
    const problems = watchProblems(page);
    const requested: string[] = [];
    page.on('request', (request) => requested.push(request.url()));

    const { mapId } = await makeLevel(table, {
      caption: 'The cellar',
      player: PLAYER,
      // The treasure is in the bottom-right quadrant, which the picture itself shows plainly.
      areas: [{ name: 'Treasure behind the false wall', column: 3, row: 2, width: 3, height: 2 }],
    });
    await joinAs(page, table, testInfo.project.name);

    await expect(hostOf(page)).toHaveAttribute('data-map-state', 'ready');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('The cellar');
    expect(await page.evaluate(() => window.isSecureContext)).toBe(false); // the point of the LAN address
    const canvas = canvasOf(page);

    await expectDrawn(canvas, POINT.topLeft, GREY); // where the original has red
    await expectDrawn(canvas, POINT.topRight, GREEN);
    await expectDrawn(canvas, POINT.bottomLeft, BLUE);
    await expectDrawn(canvas, POINT.bottomRight, await tokenOf(canvas, '--map-cover')); // hidden: covered, not white

    // What the device downloaded: the player version, whatever it asks for.
    const downloaded = await page.request.get(
      `${table.lanUrl}${table.scope}/maps/${mapId}/image?variant=original`,
    );
    expect(downloaded.status()).toBe(200);
    expect(Buffer.from(await downloaded.body()).equals(Buffer.from(PLAYER))).toBe(true);
    expect(requested.filter((url) => url.includes('variant=original'))).toEqual([]);
    for (const url of requested.filter((u) => u.includes('/image'))) {
      expect(url).not.toMatch(/Vault|Treasure|false%20wall/);
    }
    // And nothing of the GM's private words is anywhere in the page.
    const text = (await page.content()) + (await page.locator('body').innerText());
    for (const secret of ['Vault of the lich', 'The Keep', 'Treasure behind the false wall']) {
      expect(text).not.toContain(secret);
    }
    expect(problems).toEqual([]);
  });

  test('follows the GM live: revealing an area, showing another map, and showing none', async ({
    page,
    table,
  }, testInfo) => {
    const problems = watchProblems(page);
    const first = await makeLevel(table, {
      player: PLAYER,
      areas: [{ name: 'Vault', column: 3, row: 2, width: 3, height: 2 }],
    });
    const second = await makeLevel(table, {
      name: 'Throne room',
      caption: 'The throne',
      original: OTHER,
    });
    const { view } = await joinAs(page, table, testInfo.project.name);
    const canvas = canvasOf(page);
    await expect(hostOf(page)).toHaveAttribute('data-map-state', 'ready');
    await expectDrawn(canvas, POINT.bottomRight, await tokenOf(canvas, '--map-cover'));

    // Reveal: the cover goes and the picture shows through.
    const area = (
      (await table.api('GET', `${table.scope}/maps`)).json!.data as {
        dungeons: Array<{ maps: Array<{ areas: Array<{ id: string }> }> }>;
      }
    ).dungeons[0]!.maps[0]!.areas[0]!;
    expect(
      (await table.api('PATCH', `${table.scope}/map-areas/${area.id}`, { json: { hidden: false } }))
        .status,
    ).toBe(204);
    await expectDrawn(canvas, POINT.bottomRight, WHITE);
    // ...and hidden again: covered once more.
    await table.api('PATCH', `${table.scope}/map-areas/${area.id}`, { json: { hidden: true } });
    await expectDrawn(canvas, POINT.bottomRight, await tokenOf(canvas, '--map-cover'));

    // Another map: a different picture, drawn in the same view.
    expect(
      (await table.api('PUT', `${table.scope}/table/map`, { json: { mapId: second.mapId } }))
        .status,
    ).toBe(204);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('The throne');
    await expectDrawn(canvas, POINT.topLeft, SKY);

    // Nothing: the screen is empty again, with its own words and no map at all.
    await table.api('PUT', `${table.scope}/table/map`, { json: { mapId: null } });
    await expect(page.getByTestId(`view-${view}`).locator('p')).toBeVisible();
    await expect(canvas).toHaveCount(0);
    // And back to the first map.
    await table.api('PUT', `${table.scope}/table/map`, { json: { mapId: first.mapId } });
    await expectDrawn(canvasOf(page), POINT.topRight, GREEN);
    expect(problems).toEqual([]);
  });

  test('can be moved, and the tablet and phone can bring the whole map back', async ({
    page,
    table,
  }, testInfo) => {
    const problems = watchProblems(page);
    await makeLevel(table, { player: PLAYER });
    const { view } = await joinAs(page, table, testInfo.project.name);
    const canvas = canvasOf(page);
    await expect(hostOf(page)).toHaveAttribute('data-map-state', 'ready');
    const box = (await canvas.boundingBox())!;

    // A spot just inside the left edge of the picture, in the grey quadrant.
    const edge = screenOf(box, [3, 105]);
    await expectDrawn(canvas, [3, 105], GREY);

    // Drag the map to the right: the spot is now empty background, except on a TV, which nobody can move.
    const startX = box.x + box.width / 2;
    const startY = box.y + box.height / 2;
    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(startX + 120, startY, { steps: 8 });
    await page.mouse.up();
    const dragged = view === 'display' ? GREY : await tokenOf(canvas, '--background');
    await expect(async () => {
      const seen = await colourAt(canvas, edge);
      expect(near(seen, dragged), `after the drag: wanted ${dragged}, saw ${seen}`).toBe(true);
    }).toPass();

    const fit = page.getByRole('button', {
      name: view === 'interactive' ? 'Whole map' : 'Show the whole map',
    });
    if (view === 'display') {
      await expect(fit).toHaveCount(0); // a TV has nobody to press it
    } else {
      expect(await fit.boundingBox().then((b) => b!.height)).toBeGreaterThanOrEqual(44); // a finger can
      await fit.click();
      await expectDrawn(canvas, [3, 105], GREY);
    }
    expect(problems).toEqual([]);
  });

  test('a device that has not been set up yet receives nothing of the map, not even a picture', async ({
    page,
    table,
  }) => {
    const { mapId } = await makeLevel(table, { player: PLAYER, caption: 'The cellar' });
    await page.goto(`${table.lanUrl}/join`);
    await expect(page.getByTestId('device-id')).toHaveText(/^[A-HJ-NP-Z2-9]{4}$/);
    const image = await page.request.get(`${table.lanUrl}${table.scope}/maps/${mapId}/image`);
    expect(image.status()).toBe(404);
    expect(await page.locator('body').innerText()).not.toContain('The cellar');
    await expect(canvasOf(page)).toHaveCount(0);
  });
});

test.describe('building a map in the GM console', () => {
  // Playwright insists the first argument is a destructuring pattern, even when no fixture is wanted.
  // eslint-disable-next-line no-empty-pattern
  test.beforeEach(({}, testInfo) => {
    // The console is one window on the GM's computer: one browser is enough to prove it works in Safari's engine.
    test.skip(
      testInfo.project.name !== 'Desktop Safari (WebKit)',
      'The console is checked once, on the desktop.',
    );
  });

  test('creates a dungeon, uploads a map, calibrates the grid, draws an area and adds the player version @check-8', async ({
    page,
    table,
  }) => {
    const problems = watchProblems(page);
    await page.goto(`${table.planningUrl}/gm/`);
    await page.getByTestId('nav-maps').click();
    await expect(page.getByRole('heading', { name: 'Maps', level: 1 })).toBeVisible();

    // The first dungeon, with the name the console proposes, changed in place.
    await page.getByRole('button', { name: 'New dungeon' }).click();
    await expect(page.getByRole('region', { name: 'Dungeon' })).toBeVisible();
    await page.getByLabel('Dungeon name').fill('The Keep');
    await page.getByLabel('Dungeon name').press('Enter');
    await expect(page.getByRole('region', { name: 'The Keep' })).toBeVisible();
    await page.getByRole('button', { name: 'Upload a picture map' }).click();

    // A map: its own name (private), a title for the players, and the picture.
    await page.getByLabel('Map name').fill('Vault of the lich');
    await page.getByLabel('Title for the players (optional)').fill('The cellar');
    await page
      .getByLabel('Picture (PNG or JPEG)')
      .setInputFiles({ name: 'vault.png', mimeType: 'image/png', buffer: Buffer.from(ORIGINAL) });
    await page.getByRole('button', { name: 'Upload', exact: true }).click();

    const editor = page.getByTestId('map-editor');
    await expect(
      editor.getByRole('heading', { name: 'Vault of the lich', level: 2 }),
    ).toBeVisible();
    await expect(hostOf(page)).toHaveAttribute('data-map-state', 'ready');
    // The first map of all goes on the table by itself.
    await expect(page.getByText('On the table', { exact: true })).toBeVisible();
    // A new picture still has the grid it started with: the Grid tab says so.
    await page.getByRole('tab', { name: 'Grid Calibrate the grid' }).click();
    await expect(page.getByText('6 × 4 squares')).toBeVisible();
    const canvas = canvasOf(page);
    await expectDrawn(canvas, OUTSIDE_THE_AREA, RED); // the GM sees the original, secret included

    // Calibration: the grid on screen follows what is typed, and nothing is saved until Apply.
    await page.getByLabel('Square size (pixels)').fill('140');
    await expect(page.getByText('3 × 2 squares')).toBeVisible();
    const listed = async () =>
      (await table.api('GET', `${table.scope}/maps`)).json!.data as {
        dungeons: Array<{
          maps: Array<{
            grid: { cellSize: number };
            areas: Array<{
              name: string;
              column: number;
              row: number;
              width: number;
              height: number;
              hidden: boolean;
            }>;
            hasPlayerVersion: boolean;
          }>;
        }>;
      };
    expect((await listed()).dungeons[0]!.maps[0]!.grid.cellSize).toBe(70);
    await page.getByRole('button', { name: 'Apply the grid' }).click();
    await expect.poll(async () => (await listed()).dungeons[0]!.maps[0]!.grid.cellSize).toBe(140);
    await page.getByLabel('Square size (pixels)').fill('70');
    await page.getByRole('button', { name: 'Apply the grid' }).click();
    await expect.poll(async () => (await listed()).dungeons[0]!.maps[0]!.grid.cellSize).toBe(70);

    // A calibration that cannot work is explained and not applied.
    await page.getByLabel('Square size (pixels)').fill('3');
    await expect(page.getByRole('alert')).toHaveText(
      'A square must be between 8 and 280 pixels wide.',
    );
    await expect(page.getByRole('button', { name: 'Apply the grid' })).toBeDisabled();
    await page.getByRole('button', { name: 'Undo changes' }).click();

    // Drawing an area: drag from the middle of square (1,1) to the middle of square (2,2).
    await page.getByRole('button', { name: 'Draw an area' }).click();
    const box = (await canvas.boundingBox())!;
    const from = screenOf(box, [CELL * 1.5, CELL * 1.5]);
    const to = screenOf(box, [CELL * 2.5, CELL * 2.5]);
    await page.mouse.move(box.x + from.x, box.y + from.y);
    await page.mouse.down();
    await page.mouse.move(box.x + to.x, box.y + to.y, { steps: 8 });
    await page.mouse.up();
    await expect
      .poll(async () => (await listed()).dungeons[0]!.maps[0]!.areas[0])
      .toEqual({
        id: expect.any(String),
        name: 'Area 1',
        column: 1,
        row: 1,
        width: 2,
        height: 2,
        hidden: true,
      });
    await expect(page.getByText('Hidden', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Select' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    // The new area is the chosen one: name it, show it at start, then hide it at start again.
    const chosen = page.getByRole('group', { name: 'Chosen area' });
    const firstArea = async () => (await listed()).dungeons[0]!.maps[0]!.areas[0]!;
    await chosen.getByLabel('Area name (only you see it)').fill('Vault');
    await chosen.getByLabel('Area name (only you see it)').press('Enter');
    await expect.poll(async () => (await firstArea()).name).toBe('Vault');
    await chosen.getByLabel('Hidden at start').click();
    await expect.poll(async () => (await firstArea()).hidden).toBe(false);
    await expectDrawn(canvas, POINT.topLeft, RED);
    await chosen.getByLabel('Hidden at start').click();
    await expect.poll(async () => (await firstArea()).hidden).toBe(true);

    // Striped for the GM: the picture shows through, dimmed, with brighter lines across it.
    await expect(async () => {
      const box = (await canvas.boundingBox())!;
      const greens: number[] = [];
      for (let x = 90; x <= 130; x += 2) {
        greens.push((await colourAt(canvas, screenOf(box, [x, 100])))[1]);
      }
      expect(Math.max(...greens) - Math.min(...greens), `greens ${greens}`).toBeGreaterThan(40);
      expect(Math.min(...greens)).toBeLessThan(30);
    }).toPass();

    // Blank in Players' view: nothing of the picture, no stripe and no name.
    const players = page.getByRole('button', { name: 'Players’ view' });
    await players.click();
    await expectDrawn(canvas, [90, 100], await tokenOf(canvas, '--map-cover'));
    await expectDrawn(canvas, POINT.topLeft, await tokenOf(canvas, '--map-cover'));
    await expectDrawn(canvas, OUTSIDE_THE_AREA, RED);
    await players.click();

    // The player version: the console says what players get, and Players' view shows it.
    await page.getByRole('tab', { name: 'Players' }).click();
    await expect(
      page.getByText(/No player version: the players receive the original/),
    ).toBeVisible();
    await page
      .getByLabel('Upload the player version')
      .setInputFiles({ name: 'player.png', mimeType: 'image/png', buffer: Buffer.from(PLAYER) });
    await expect(page.getByText('The players receive the player version.')).toBeVisible();
    await expectDrawn(canvas, OUTSIDE_THE_AREA, RED); // still looking at the original
    await players.click();
    await expectDrawn(canvas, OUTSIDE_THE_AREA, GREY); // what the players will have, secret painted over
    await players.click();
    await expectDrawn(canvas, OUTSIDE_THE_AREA, RED);

    // Back in the gallery, the card has what the map got, and its thumbnail was really fetched.
    await page.getByRole('button', { name: 'All maps' }).click();
    const card = page.getByRole('listitem').filter({ hasText: 'Vault of the lich' });
    await expect(card.getByTestId('map-badge')).toHaveText([
      'On the table',
      'Picture',
      '1 room',
      'Calibrate the grid',
    ]);
    await expect
      .poll(() => card.locator('img').evaluate((img) => (img as HTMLImageElement).naturalWidth))
      .toBe(WIDTH);

    // The strip jumps to another map of the campaign, which can be deleted from its Map tab.
    await card.getByRole('button', { name: 'Vault of the lich' }).click();
    const dungeons = (await table.api('GET', `${table.scope}/maps`)).json!.data as {
      dungeons: Array<{ id: string }>;
    };
    await makeLevel(table, {
      name: 'Throne room',
      original: OTHER,
      dungeonId: dungeons.dungeons[0]!.id,
    });
    const strip = page.getByRole('navigation', { name: 'Every map' });
    await strip.getByRole('button', { name: 'Throne room' }).click();
    await expect(editor.getByRole('heading', { name: 'Throne room', level: 2 })).toBeVisible();
    await expectDrawn(canvasOf(page), POINT.topLeft, SKY);
    await page.getByRole('tab', { name: 'Map', exact: true }).click();
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    await page.getByRole('button', { name: 'Yes, delete' }).click();
    await expect(page.getByRole('heading', { name: 'Maps', level: 1 })).toBeVisible();
    await expect(editor).toHaveCount(0);

    expect(problems).toEqual([]);
  });

  test.describe('on a touch screen', () => {
    test.use({ hasTouch: true });

    test('a tap on the map chooses the room, from any tab', async ({ page, table }) => {
      await makeLevel(table, {
        areas: [{ name: 'Vault', column: 1, row: 1, width: 2, height: 2 }],
      });
      await page.goto(`${table.planningUrl}/gm/`);
      await page.getByTestId('nav-maps').tap();
      await page.getByRole('button', { name: 'Vault of the lich' }).tap();
      await expect(hostOf(page)).toHaveAttribute('data-map-state', 'ready');
      await page.getByRole('tab', { name: 'Map', exact: true }).tap();
      const box = (await canvasOf(page).boundingBox())!;
      const spot = screenOf(box, [CELL * 2, CELL * 2]);
      await page.touchscreen.tap(box.x + spot.x, box.y + spot.y);
      await expect(
        page.getByRole('group', { name: 'Chosen area' }).getByLabel('Area name (only you see it)'),
      ).toHaveValue('Vault');
    });
  });

  test('a picture that is not a picture is explained in words, and nothing is added', async ({
    page,
    table,
  }) => {
    const problems = watchProblems(page);
    await table.api('POST', `${table.scope}/dungeons`, { json: { name: 'The Keep' } });
    await page.goto(`${table.planningUrl}/gm/`);
    await page.getByTestId('nav-maps').click();
    await page.getByRole('button', { name: 'Upload a picture map' }).click();
    await page.getByLabel('Picture (PNG or JPEG)').setInputFiles({
      name: 'notes.png',
      mimeType: 'image/png',
      buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'),
    });
    await page.getByRole('button', { name: 'Upload', exact: true }).click();
    await expect(page.getByTestId('gm-error')).toContainText('Use a PNG or JPEG picture.');
    expect(
      (
        (await table.api('GET', `${table.scope}/maps`)).json!.data as {
          dungeons: Array<{ maps: unknown[] }>;
        }
      ).dungeons[0]!.maps,
    ).toEqual([]);
    // The server refusing is not a page error: nothing else should have gone wrong.
    expect(problems.filter((p) => !p.includes('422'))).toEqual([]);
  });
});
