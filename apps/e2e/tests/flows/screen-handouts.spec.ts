import type { Browser, BrowserContext, ConsoleMessage, Locator, Page } from '@playwright/test';
import { decodePng, pngBytes, quadrants, type Rgb } from '@innboard/test-utils';
import { expect, test, type TableServer } from '../fixtures.js';

/*
 * A published document on a screen: a card over the map, on a TV and on the tablet. Each screen
 * shows its own handout and goes back to the map when the GM says so; the tablet also when the table says so. What the map draws is checked on the pixels, as in
 * maps.spec.ts; the handout is checked on the page, because the server is what decides which screen gets it.
 */

const WIDTH = 420;
const HEIGHT = 280;
const colours = quadrants(WIDTH, HEIGHT);
const MAP = pngBytes(WIDTH, HEIGHT, colours);
const GREEN: Rgb = [0, 255, 0];
const BLUE: Rgb = [0, 0, 255];
/** Points inside two quadrants, away from grid lines and quadrant borders (as in maps.spec.ts). */
const POINT = { topRight: [315, 105], bottomLeft: [105, 175] } as const;

const idOf = (reply: { json: { data?: unknown } | null }) =>
  (reply.json!.data as { id: string }).id;

/** The same screenshot noise rule as maps.spec.ts: the tool's own stylesheet, never the page's. */
const screenshotUntil = new WeakMap<Page, number>();
const TOOL_NOISE = /Refused to apply a stylesheet/;

function watchProblems(page: Page): string[] {
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));
  page.on('console', (message: ConsoleMessage) => {
    if (message.type() !== 'error') return;
    if (Date.now() < (screenshotUntil.get(page) ?? 0) && TOOL_NOISE.test(message.text())) return;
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
  };
}

const near = (actual: Rgb, expected: Rgb, tolerance = 14) =>
  actual.every((channel, i) => Math.abs(channel - expected[i]!) <= tolerance);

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

/** Handouts and the map belong to the installation, so they outlive a test: start each with none. */
async function clear(table: TableServer): Promise<void> {
  const library = (await table.api('GET', `${table.scope}/handouts`)).json?.data as {
    handouts: Array<{ id: string }>;
  };
  for (const handout of library.handouts)
    await table.api('DELETE', `${table.scope}/handouts/${handout.id}`);
  await table.clearMaps();
}

test.beforeEach(async ({ table }) => {
  test.skip(table.lanUrl === null, table.noLanReason ?? 'No LAN address.');
  await clear(table);
});
test.afterEach(async ({ table }) => clear(table));

/** A dungeon with one map on the table, drawn the same on every screen. */
async function putMapOnTheTable(table: TableServer): Promise<void> {
  const dungeon = await table.api('POST', `${table.scope}/dungeons`, {
    json: { name: 'The Keep' },
  });
  const created = await table.api(
    'POST',
    `${table.scope}/maps?${new URLSearchParams({ name: 'Cellar', dungeonId: idOf(dungeon) })}`,
    { bytes: MAP },
  );
  expect(created.status).toBe(201);
  expect(
    (await table.api('PUT', `${table.scope}/maps/${idOf(created)}/player-asset`, { bytes: MAP }))
      .status,
  ).toBe(204);
  expect(
    (await table.api('PUT', `${table.scope}/table/map`, { json: { mapId: idOf(created) } })).status,
  ).toBe(204);
}

async function publishedLetter(table: TableServer, title: string, heading: string) {
  const id = idOf(
    await table.api('POST', `${table.scope}/handouts`, {
      json: {
        title,
        gmNotes: `Marker-notes-${title}`,
        document: { heading, sections: [{ label: 'Seen', text: `At the old pier of ${title}` }] },
      },
    }),
  );
  expect((await table.api('POST', `${table.scope}/handouts/${id}/publish`)).status).toBe(204);
  return id;
}

/** Joins as a new device, has the GM assign its class, and returns the device's id (a screen's target). */
async function joinAs(
  page: Page,
  table: TableServer,
  deviceClass: 'DISPLAY' | 'INTERACTIVE',
): Promise<string> {
  await page.goto(`${table.lanUrl}/join`);
  const shortId = page.getByTestId('device-id');
  await expect(shortId).toHaveText(/^[A-HJ-NP-Z2-9]{4}$/);
  const id = (await shortId.textContent())!;
  await table.assign(id, deviceClass);
  await expect(
    page.getByTestId(deviceClass === 'DISPLAY' ? 'view-display' : 'view-interactive'),
  ).toBeVisible();
  return (await table.devices()).find((device) => device.shortId === id)!.id;
}

const show = (table: TableServer, target: string, handoutId: string | null) =>
  table.api('PUT', `${table.scope}/table/screens/${target}/handout`, { json: { handoutId } });

/** The extra devices a test opened. A browser keeps a context until it is closed, and a TV left drawing the map would slow every later spec. */
const opened: BrowserContext[] = [];
test.afterEach(async () => {
  for (const context of opened.splice(0)) await context.close();
});

/** A browser of its own, as a second device: cookies are not shared with the test's own page. */
async function secondDevice(browser: Browser): Promise<Page> {
  const context = await browser.newContext();
  opened.push(context);
  return context.newPage();
}

test.describe('a handout on a TV', () => {
  test('covers the map on one TV, then the map comes back, while the other TV keeps the map', async ({
    page,
    browser,
    table,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'Desktop Safari (WebKit)', 'A TV only.');
    const problems = watchProblems(page);
    await putMapOnTheTable(table);
    const letter = await publishedLetter(table, 'Letter', 'The ferryman is lying');

    const tv = await joinAs(page, table, 'DISPLAY');
    const otherPage = await secondDevice(browser);
    const otherProblems = watchProblems(otherPage);
    await joinAs(otherPage, table, 'DISPLAY');

    // Both TVs draw the map, as the pixels say.
    for (const screen of [page, otherPage]) {
      await expect(screen.getByTestId('map-host')).toHaveAttribute('data-map-state', 'ready');
      await expectDrawn(canvasOf(screen), POINT.topRight, GREEN);
      await expectDrawn(canvasOf(screen), POINT.bottomLeft, BLUE);
    }

    // The GM shows the letter on the first TV: it is a large card with the map still behind it, nothing pressable.
    expect((await show(table, tv, letter)).status).toBe(204);
    const shown = page.getByTestId('shown-handout');
    await expect(shown).toContainText('The ferryman is lying');
    await expect(shown).toContainText('At the old pier of Letter');
    await expect(canvasOf(page)).toBeVisible();
    await expect(page.getByRole('button')).toHaveCount(0);
    const fontSize = await shown
      .getByRole('heading', { level: 2 })
      .evaluate((heading) => parseFloat(getComputedStyle(heading).fontSize));
    expect(fontSize).toBeGreaterThanOrEqual(48); // readable from across the room
    // Nothing the table may not have: the GM's notes are in no page of the TV.
    expect(await page.content()).not.toContain('Marker-notes');

    // The other TV never changed: still the map, still drawn.
    await expect(otherPage.getByTestId('shown-handout')).toHaveCount(0);
    await expectDrawn(canvasOf(otherPage), POINT.topRight, GREEN);

    // Back to the map: it is drawn again on the pixels, and the letter is gone.
    expect((await show(table, tv, null)).status).toBe(204);
    await expect(page.getByTestId('shown-handout')).toHaveCount(0);
    await expect(page.getByTestId('map-host')).toHaveAttribute('data-map-state', 'ready');
    await expectDrawn(canvasOf(page), POINT.topRight, GREEN);
    await expectDrawn(canvasOf(page), POINT.bottomLeft, BLUE);

    expect(problems).toEqual([]);
    expect(otherProblems).toEqual([]);
  });

  test('goes back to the map when the handout is archived, and a reload keeps what the GM chose', async ({
    page,
    table,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'Desktop Safari (WebKit)', 'A TV only.');
    await putMapOnTheTable(table);
    const letter = await publishedLetter(table, 'Letter', 'The ferryman is lying');
    const tv = await joinAs(page, table, 'DISPLAY');

    await show(table, tv, letter);
    await expect(page.getByTestId('shown-handout')).toContainText('The ferryman is lying');
    await page.reload();
    await expect(page.getByTestId('shown-handout')).toContainText('The ferryman is lying');

    expect((await table.api('POST', `${table.scope}/handouts/${letter}/archive`)).status).toBe(204);
    await expect(page.getByTestId('shown-handout')).toHaveCount(0);
    await expectDrawn(canvasOf(page), POINT.topRight, GREEN);
  });
});

test.describe('a handout on the tablet', () => {
  test('is a card over the map and gives it back when the GM says so', async ({
    page,
    table,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'iPad (WebKit)', 'The tablet only.');
    const problems = watchProblems(page);
    await putMapOnTheTable(table);
    const letter = await publishedLetter(table, 'Letter', 'The ferryman is lying');
    await joinAs(page, table, 'INTERACTIVE');
    await expectDrawn(canvasOf(page), POINT.topRight, GREEN);

    expect((await show(table, 'interactive', letter)).status).toBe(204);
    await expect(page.getByTestId('shown-handout')).toContainText('The ferryman is lying');
    await expect(canvasOf(page)).toBeVisible();
    // The view's own buttons: on a touch device PixiJS adds a hidden one of its own to the page, outside it.
    await expect(page.getByTestId('view-interactive').getByRole('button')).toHaveText([
      'Back to the map',
    ]);

    expect((await show(table, 'interactive', null)).status).toBe(204);
    await expect(page.getByTestId('shown-handout')).toHaveCount(0);
    await expectDrawn(canvasOf(page), POINT.topRight, GREEN);
    expect(problems).toEqual([]);
  });

  test('is closed by the table: the map comes back and the GM’s console sees it @check-20', async ({
    page,
    browser,
    table,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'iPad (WebKit)', 'The tablet only.');
    const problems = watchProblems(page);
    await putMapOnTheTable(table);
    // Long enough to fill the card: even then Back to the map is clear of it.
    const letter = idOf(
      await table.api('POST', `${table.scope}/handouts`, {
        json: {
          title: 'Letter',
          document: {
            heading: 'The ferryman is lying',
            sections: Array.from({ length: 8 }, (_, i) => ({
              label: `Page ${i}`,
              text: 'The tide turns at the old pier. '.repeat(10),
            })),
          },
        },
      }),
    );
    expect((await table.api('POST', `${table.scope}/handouts/${letter}/publish`)).status).toBe(204);
    await joinAs(page, table, 'INTERACTIVE');
    await expectDrawn(canvasOf(page), POINT.topRight, GREEN);

    const gm = await secondDevice(browser);
    await gm.setViewportSize({ width: 1440, height: 900 });
    await gm.goto(`${table.planningUrl}/gm/`);
    await gm.getByTestId('session-back').click();
    await gm.getByTestId('dock-handouts').click();
    const row = gm.getByTestId('pane-handouts').getByTestId('screen-row').filter({
      hasText: 'Tablet',
    });

    expect((await show(table, 'interactive', letter)).status).toBe(204);
    const shown = page.getByTestId('shown-handout');
    await expect(shown).toContainText('The ferryman is lying');
    await expect(row).toContainText('Letter');

    const back = page.getByRole('button', { name: 'Back to the map' });
    // The card rises into place: measure once it has settled.
    await expect(async () => {
      const button = (await back.boundingBox())!;
      const card = (await shown.boundingBox())!;
      expect(button.height).toBeGreaterThanOrEqual(56);
      expect(card.y + card.height).toBeLessThanOrEqual(button.y);
    }).toPass();

    await back.tap();
    await expect(shown).toHaveCount(0);
    await expectDrawn(canvasOf(page), POINT.topRight, GREEN);
    await expect(row).not.toContainText('Letter');
    await expect(row.getByRole('button')).toHaveCount(0);
    expect(problems).toEqual([]);
  });
});
