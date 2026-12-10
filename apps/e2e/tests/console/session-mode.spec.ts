import type { Browser, ConsoleMessage, Locator, Page } from '@playwright/test';
import { decodePng, pngBytes, quadrants, type Rgb } from '@innboard/test-utils';
import { expect, test, tokenRgb, type TableServer } from '../fixtures.js';

/*
 * The console's Session mode (DESIGN_SYSTEM §9.4.1) in the real engine: the map in the whole window, rooms revealed
 * by clicking or tapping them while a TV and a tablet follow, and the floating panes with their dock.
 */

// ---- an image map: 6 x 4 squares of 70 px, with one hidden area over the bottom-right quadrant -----------------
const WIDTH = 420;
const HEIGHT = 280;
const PICTURE = pngBytes(WIDTH, HEIGHT, quadrants(WIDTH, HEIGHT));
const WHITE: Rgb = [255, 255, 255];
/** A point of the map inside the hidden area, and inside the white quadrant: clear of the panes' default places. */
const IN_ROOM = [315, 175] as const;

// ---- the fictional drawn map: squares of 40 drawing units, a vault below a hall --------------------------------
const DRAWN = { width: 1660, height: 880 };
/**
 * Inside the vault's rectangle, in the middle of a square: not on a wall, and off the grid lines, whose colour differs
 * between the console and the table's surfaces (tokens.css).
 */
const IN_VAULT = [420, 580] as const;

const DESKTOP = 'Desktop Safari (WebKit)';
const IPAD = 'iPad (WebKit)';
/** The strips the panes stay out of (pane-layout.ts): the session controls above, the dock below. */
const CLEAR_BELOW = 88;
const CLEAR_ABOVE = 80;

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

const hostOf = (page: Page) => page.getByTestId('map-host');
const canvasOf = (page: Page) => page.locator('[data-testid="map-host"] canvas');
const idOf = (reply: { json: { data?: unknown } | null }) =>
  (reply.json!.data as { id: string }).id;

interface Viewport {
  zoom: number;
  panX: number;
  panY: number;
}
const viewportOf = async (page: Page) =>
  JSON.parse((await hostOf(page).getAttribute('data-viewport'))!) as Viewport;

/** Where a point of the map is on the screen of a page, as that page's view has it now. */
async function onScreen(page: Page, [x, y]: readonly [number, number]) {
  const box = (await canvasOf(page).boundingBox())!;
  const view = await viewportOf(page);
  return { x: box.x + x * view.zoom + view.panX, y: box.y + y * view.zoom + view.panY };
}

async function colourAt(canvas: Locator, point: readonly [number, number]): Promise<Rgb> {
  const page = canvas.page();
  const box = (await canvas.boundingBox())!;
  const at = await onScreen(page, point);
  screenshotUntil.set(page, Number.POSITIVE_INFINITY);
  const png = decodePng(await canvas.screenshot());
  screenshotUntil.set(page, Date.now() + 1500);
  return png.rgb(
    Math.round(((at.x - box.x) / box.width) * png.width),
    Math.round(((at.y - box.y) / box.height) * png.height),
  );
}

const distance = (a: Rgb, b: Rgb) => Math.max(...a.map((channel, i) => Math.abs(channel - b[i]!)));

async function expectDrawn(page: Page, point: readonly [number, number], expected: Rgb) {
  await expect(async () => {
    const seen = await colourAt(canvasOf(page), point);
    expect(distance(seen, expected), `at ${point}: wanted ${expected}, saw ${seen}`).toBeLessThan(
      15,
    );
  }).toPass();
}

async function makeImageMap(table: TableServer) {
  const dungeonId = idOf(
    await table.api('POST', `${table.scope}/dungeons`, { json: { name: 'The Keep' } }),
  );
  // With a caption, so that the TV announces the map and then brightens it.
  const query = new URLSearchParams({ name: 'Gate hall', caption: 'The gate', dungeonId });
  const mapId = idOf(await table.api('POST', `${table.scope}/maps?${query}`, { bytes: PICTURE }));
  const area = await table.api('POST', `${table.scope}/maps/${mapId}/areas`, {
    json: { name: 'Strongroom', column: 3, row: 2, width: 3, height: 2, hidden: true },
  });
  expect(area.status).toBe(201);
  return { mapId, dungeonId };
}

interface ListedMap {
  id: string;
  areas: Array<{ hidden: boolean }>;
  drawn: { rooms: Array<{ id: string; revealed: boolean }> } | null;
}
const listed = async (table: TableServer, mapId: string) =>
  (
    (await table.api('GET', `${table.scope}/maps`)).json!.data as {
      dungeons: Array<{ maps: ListedMap[] }>;
    }
  ).dungeons
    .flatMap((dungeon) => dungeon.maps)
    .find((map) => map.id === mapId)!;

/** A TV or the tablet, joined at the LAN address in a browser of its own. */
async function joinScreen(
  browser: Browser,
  table: TableServer,
  deviceClass: 'DISPLAY' | 'INTERACTIVE',
) {
  const context = await browser.newContext({ viewport: { width: 1024, height: 700 } });
  const page = await context.newPage();
  await page.goto(`${table.lanUrl}/join`);
  const id = page.getByTestId('device-id');
  await expect(id).toHaveText(/^[A-HJ-NP-Z2-9]{4}$/);
  await table.assign((await id.textContent())!, deviceClass);
  await expect(hostOf(page)).toHaveAttribute('data-map-state', 'ready');
  if (deviceClass === 'DISPLAY') {
    // The TV dims a new map behind its title card; its pixels are the map's own once the banner is up.
    await expect(page.getByTestId('caption-banner')).toBeVisible();
    await expect(page.getByTestId('stage-map')).toHaveCSS('filter', 'none');
  }
  return { page, context };
}

/** The console of the running session, in Session mode, with the map on the table drawn. */
async function openSession(page: Page, url: string) {
  await page.goto(url);
  await page.getByTestId('session-back').click();
  await expect(page.getByTestId('session-mode')).toBeVisible();
  await expect(hostOf(page)).toHaveAttribute('data-map-state', 'ready');
}

const box = async (locator: Locator) => (await locator.boundingBox())!;

async function drag(page: Page, from: { x: number; y: number }, by: { x: number; y: number }) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + by.x, from.y + by.y, { steps: 8 });
  await page.mouse.up();
}

// ---- tokens on the session map --------------------------------------------------------------------------------

const GOBLIN: Rgb = [0xd6, 0x28, 0x28];
const SQUARE = 70;
type Square = readonly [column: number, row: number];

/** The middle of a square of the image map, in its own pixels. */
const middle = ([column, row]: Square) => [(column + 0.5) * SQUARE, (row + 0.5) * SQUARE] as const;
/** A point of a token's disc clear of its letter and of its rim. */
const onDisc = (square: Square) => [middle(square)[0] + SQUARE * 0.28, middle(square)[1]] as const;

async function makeGoblin(table: TableServer) {
  const reply = await table.api('POST', `${table.scope}/token-definitions`, {
    json: { name: 'Goblin', color: '#d62828' },
  });
  expect(reply.status).toBe(201);
  return idOf(reply);
}

const tokensOf = async (table: TableServer) =>
  (
    (await table.api('GET', `${table.scope}/token-definitions`)).json!.data as {
      instances: Array<{ label: string; column: number; row: number; hidden: boolean }>;
    }
  ).instances.map(({ column, row, hidden }) => ({ column, row, hidden }));

/** A goblin's disc is drawn on a square of a screen's map, or is not. */
async function expectGoblin(page: Page, square: Square, there: boolean) {
  await expect(async () => {
    const seen = await colourAt(canvasOf(page), onDisc(square));
    const off = distance(seen, GOBLIN);
    if (there) expect(off, `a goblin on ${square}, saw ${seen}`).toBeLessThan(15);
    else expect(off, `no goblin on ${square}, saw ${seen}`).toBeGreaterThan(40);
  }).toPass();
}

const centre = async (locator: Locator) => {
  const { x, y, width, height } = await box(locator);
  return { x: x + width / 2, y: y + height / 2 };
};

/** The mouse pressed at `from` and taken to `to`, still down: what a drag shows while it is on its way. */
async function carry(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 8 });
}

/**
 * A finger's drag as the page receives it: touch pointer events. Playwright cannot drag a finger across a real
 * touch screen, so that part is checked by hand (README, "Checking on the real devices").
 */
async function fingerDrag(
  page: Page,
  from: { x: number; y: number },
  to: { x: number; y: number },
) {
  await page.evaluate(
    ({ from, to }) => {
      const start = document.elementFromPoint(from.x, from.y)!;
      const fire = (type: string, point: { x: number; y: number }) =>
        start.dispatchEvent(
          new PointerEvent(type, {
            bubbles: true,
            cancelable: true,
            pointerId: 41,
            pointerType: 'touch',
            isPrimary: true,
            button: type === 'pointermove' ? -1 : 0,
            clientX: point.x,
            clientY: point.y,
          }),
        );
      fire('pointerdown', from);
      fire('pointermove', to);
      fire('pointerup', to);
    },
    { from, to },
  );
}

async function clearTokens(table: TableServer) {
  const { definitions } = (await table.api('GET', `${table.scope}/token-definitions`)).json!
    .data as { definitions: Array<{ id: string }> };
  for (const definition of definitions)
    await table.api('DELETE', `${table.scope}/token-definitions/${definition.id}`);
}

test.beforeEach(async ({ table }) => {
  test.skip(table.lanUrl === null, table.noLanReason ?? 'No LAN address.');
  await table.clearMaps();
  await clearTokens(table);
});

test.afterAll(async ({ table }) => {
  await clearTokens(table); // for the specs after this one
});

test.describe('Session mode on the GM’s computer', () => {
  // Playwright insists the first argument is a destructuring pattern, even when no fixture is wanted.
  // eslint-disable-next-line no-empty-pattern
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== DESKTOP, 'The console runs on the GM’s computer.');
  });

  test('fills the window with the map, and a click on a room reveals and hides it on the TV and the tablet', async ({
    page,
    browser,
    table,
  }) => {
    const problems = watchProblems(page);
    const { mapId } = await makeImageMap(table);
    const screens = [
      await joinScreen(browser, table, 'DISPLAY'),
      await joinScreen(browser, table, 'INTERACTIVE'),
    ];
    try {
      await openSession(page, `${table.planningUrl}/gm/`);
      const window = page.viewportSize()!;
      expect(await box(canvasOf(page))).toEqual({ x: 0, y: 0, ...window });
      for (const screen of screens) await expectDrawn(screen.page, IN_ROOM, await tokenRgb(screen.page, '--map-cover'));

      const room = await onScreen(page, IN_ROOM);
      await page.mouse.click(room.x, room.y);
      for (const screen of screens) await expectDrawn(screen.page, IN_ROOM, WHITE);
      await expect.poll(async () => (await listed(table, mapId)).areas[0]!.hidden).toBe(false);
      // The GM's own map brightens too, once its snapshot says so.
      await expectDrawn(page, IN_ROOM, WHITE);

      await page.mouse.click(room.x, room.y);
      for (const screen of screens) await expectDrawn(screen.page, IN_ROOM, await tokenRgb(screen.page, '--map-cover'));
      await expect.poll(async () => (await listed(table, mapId)).areas[0]!.hidden).toBe(true);

      // A drag that starts on a room moves the map and reveals nothing.
      const before = await viewportOf(page);
      await drag(page, room, { x: 90, y: -60 });
      await expect.poll(async () => (await viewportOf(page)).panX).not.toBe(before.panX);
      await page.waitForTimeout(400);
      expect((await listed(table, mapId)).areas[0]!.hidden).toBe(true);
      expect(problems).toEqual([]);
    } finally {
      for (const screen of screens) await screen.context.close();
    }
  });

  test('edits another map without showing it, and Show on table is the only thing that moves the table @check-25', async ({
    page,
    browser,
    table,
  }) => {
    const problems = watchProblems(page);
    const { mapId, dungeonId } = await makeImageMap(table);
    const query = new URLSearchParams({ name: 'Cellar', dungeonId });
    await table.api('POST', `${table.scope}/maps?${query}`, {
      bytes: pngBytes(WIDTH, HEIGHT, () => [10, 90, 200]),
    });
    const BLUE: Rgb = [10, 90, 200];
    const tv = await joinScreen(browser, table, 'DISPLAY');
    try {
      await openSession(page, `${table.planningUrl}/gm/`);
      const badge = page.getByTestId('table-badge');
      await expect(badge).toContainText('On the table: Gate hall');

      // Picking the cellar opens it here; the TV stays on the gate hall.
      await page
        .getByTestId('pane-table')
        .getByRole('button', { name: /Cellar/ })
        .click();
      await expectDrawn(page, IN_ROOM, BLUE);
      await expect(badge).toContainText('On the table: Gate hall');
      await expectDrawn(tv.page, IN_ROOM, await tokenRgb(tv.page, '--map-cover'));
      expect((await table.api('GET', `${table.scope}/maps`)).json!.data).toMatchObject({
        activeMapId: mapId,
      });

      // Show on table is the one act that moves the table, and it takes the map off again.
      const toggle = page.getByTestId('show-on-table');
      await expect(toggle).toHaveAttribute('aria-pressed', 'false');
      expect((await box(toggle)).height).toBeGreaterThanOrEqual(44);
      await toggle.click();
      await expect(badge).toContainText('On the table: Cellar');
      await expectDrawn(tv.page, IN_ROOM, BLUE);
      await toggle.click();
      await expect(badge).toContainText('Nothing on the table');
      expect(problems).toEqual([]);
    } finally {
      await tv.context.close();
    }
  });

  test('reveals a drawn map’s room where it is drawn, keeping the GM’s view, and shows the players’ view', async ({
    page,
    browser,
    table,
  }) => {
    const problems = watchProblems(page);
    const dungeonId = idOf(
      await table.api('POST', `${table.scope}/dungeons`, { json: { name: 'The Keep' } }),
    );
    const mapId = idOf(
      await table.api('POST', `${table.scope}/maps/drawn`, {
        json: {
          name: 'The tower',
          caption: 'Ground floor',
          dungeonId,
          drawingRef: 'fictional/rooms',
          settings: { revealed: { hall: true, annex: true } },
        },
      }),
    );
    const tv = await joinScreen(browser, table, 'DISPLAY');
    try {
      await openSession(page, `${table.planningUrl}/gm/`);
      const hidden = await colourAt(canvasOf(tv.page), IN_VAULT);
      // The panes away, so that nothing is over the room.
      await page.getByTestId('dock-table').click();
      await page.getByTestId('dock-tokens').click();

      // The GM zooms in first: a revealed room must not throw that away.
      await page.mouse.move(700, 400);
      await page.mouse.wheel(0, -120);
      const zoomed = await viewportOf(page);
      expect(zoomed.zoom).toBeGreaterThan((page.viewportSize()!.width - 16) / DRAWN.width / 2);

      const redrawn = page.waitForResponse((response) => response.url().includes('drawing.svg'));
      const vault = await onScreen(page, IN_VAULT);
      await page.mouse.click(vault.x, vault.y);
      await redrawn;
      await expect
        .poll(
          async () =>
            (await listed(table, mapId)).drawn!.rooms.find((r) => r.id === 'vault')!.revealed,
        )
        .toBe(true);
      await expect(async () => {
        expect(distance(await colourAt(canvasOf(tv.page), IN_VAULT), hidden)).toBeGreaterThan(20);
      }).toPass();
      await expect(hostOf(page)).toHaveAttribute('data-map-state', 'ready');
      expect(await viewportOf(page)).toEqual(zoomed);

      // Hidden again, and the players' view is the table's drawing of it.
      await page.mouse.click(vault.x, vault.y);
      await expect(async () => {
        expect(distance(await colourAt(canvasOf(tv.page), IN_VAULT), hidden)).toBeLessThan(15);
      }).toPass();
      const players = page.waitForResponse((response) => response.url().includes('variant=player'));
      await page.getByTestId('dock-table').click();
      await page.getByRole('button', { name: 'Player view' }).click();
      await page.getByTestId('dock-table').click();
      expect((await players).status()).toBe(200);
      await expectDrawn(page, IN_VAULT, hidden);
      expect(problems).toEqual([]);
    } finally {
      await tv.context.close();
    }
  });

  test('has panes that open from the dock, move, resize, come to the front and stay on screen above the dock', async ({
    page,
    table,
  }) => {
    const problems = watchProblems(page);
    await makeImageMap(table);
    await openSession(page, `${table.planningUrl}/gm/`);
    const tokens = page.getByTestId('pane-tokens');
    const dock = page.getByTestId('session-dock');
    const window = page.viewportSize()!;

    await page.getByTestId('dock-handouts').click();
    await page.getByTestId('dock-devices').click();
    for (const id of ['table', 'tokens', 'handouts', 'devices'])
      await expect(page.getByTestId(`pane-${id}`)).toBeVisible();
    await page.getByRole('button', { name: 'Close Handouts' }).click();
    await page.getByRole('button', { name: 'Close Devices' }).click();
    await expect(page.getByTestId('pane-handouts')).toHaveCount(0);

    // Moved by the title bar, resized by the corner.
    const grab = await box(page.getByTestId('pane-grab-tokens'));
    const start = await box(tokens);
    await drag(page, { x: grab.x + 60, y: grab.y + grab.height / 2 }, { x: 420, y: -120 });
    const moved = await box(tokens);
    expect(Math.round(moved.x - start.x)).toBe(420);
    expect(Math.round(moved.y - start.y)).toBe(-120);
    const grip = await box(page.getByTestId('pane-grip-tokens'));
    expect(grip.width).toBeGreaterThanOrEqual(44);
    await drag(page, { x: grip.x + 22, y: grip.y + 22 }, { x: 80, y: 40 });
    const resized = await box(tokens);
    expect(Math.round(resized.width - moved.width)).toBe(80);
    expect(Math.round(resized.height - moved.height)).toBe(40);

    // Dragged off the screen, it is pulled back, and stops above the dock.
    const title = await box(page.getByTestId('pane-grab-tokens'));
    await drag(page, { x: title.x + 60, y: title.y + 20 }, { x: 3000, y: 3000 });
    const pulled = await box(tokens);
    expect(Math.round(pulled.x + pulled.width)).toBe(window.width);
    expect(Math.round(pulled.y + pulled.height)).toBe(window.height - CLEAR_BELOW);
    expect(pulled.y + pulled.height).toBeLessThanOrEqual((await box(dock)).y);

    // A smaller window pulls it back again, below the session controls.
    await page.setViewportSize({ width: 800, height: 520 });
    await expect
      .poll(async () => Math.round((await box(tokens)).x + (await box(tokens)).width))
      .toBe(800);
    const shrunk = await box(tokens);
    expect(shrunk.y).toBeGreaterThanOrEqual(CLEAR_ABOVE);
    expect(shrunk.y + shrunk.height).toBeLessThanOrEqual(520 - CLEAR_BELOW);
    expect(shrunk.y).toBeGreaterThanOrEqual((await box(page.getByTestId('session-controls'))).y);
    await page.setViewportSize(window);

    // The pane touched last is in front: put Tokens over Table, then touch each.
    const other = await box(page.getByTestId('pane-grab-table'));
    const bar = await box(page.getByTestId('pane-grab-tokens'));
    await drag(
      page,
      { x: bar.x + 60, y: bar.y + 20 },
      { x: other.x + 40 - bar.x, y: other.y + 60 - bar.y },
    );
    const overlap = { x: other.x + 120, y: other.y + 120 };
    const frontAt = (point: { x: number; y: number }) =>
      page.evaluate(
        ({ x, y }) =>
          document
            .elementFromPoint(x, y)
            ?.closest('[data-testid]')
            ?.closest('section')
            ?.getAttribute('data-testid') ?? null,
        point,
      );
    await expect.poll(() => frontAt(overlap)).toBe('pane-tokens');
    await page.mouse.click(other.x + 12, other.y + 20);
    await expect.poll(() => frontAt(overlap)).toBe('pane-table');
    expect(problems).toEqual([]);
  });

  test('drags a token from the pane onto the map, moves it and takes it off, while the TV and the tablet follow @check-16', async ({
    page,
    browser,
    table,
  }) => {
    const problems = watchProblems(page);
    const { mapId } = await makeImageMap(table);
    await makeGoblin(table);
    await table.api('PUT', `${table.scope}/table/map`, { json: { mapId } });
    const screens = [
      await joinScreen(browser, table, 'DISPLAY'),
      await joinScreen(browser, table, 'INTERACTIVE'),
    ];
    try {
      await openSession(page, `${table.planningUrl}/gm/`);
      const pane = page.getByTestId('pane-tokens');
      const host = hostOf(page);
      // Squares clear of the panes, of the dock and of the session controls.
      const first: Square = [2, 1];
      const second: Square = [4, 1];

      // From the pane: the square under the pointer is highlighted, and the coin travels with it.
      const coin = pane.getByRole('button', { name: 'Place Goblin' });
      await carry(page, await centre(coin), await onScreen(page, middle(first)));
      await expect(host).toHaveAttribute('data-spot', '2,1');
      await expect(page.getByTestId('token-ghost')).toBeVisible();
      await page.mouse.up();
      await expect(host).toHaveAttribute('data-spot', '');
      await expect.poll(() => tokensOf(table)).toEqual([{ column: 2, row: 1, hidden: false }]);
      for (const screen of screens) await expectGoblin(screen.page, first, true);
      await expect(host).toHaveAttribute('data-token-count', '1');
      await expect(pane.getByTestId('pane-token')).toContainText('on map');

      // On the map: lifted, it is moved; the map itself holds still.
      const view = await viewportOf(page);
      await carry(page, await onScreen(page, middle(first)), await onScreen(page, middle(second)));
      await expect(host).toHaveAttribute('data-spot', '4,1');
      await expect(host).toHaveAttribute('data-lifted', /.+/);
      await page.mouse.up();
      await expect.poll(() => tokensOf(table)).toEqual([{ column: 4, row: 1, hidden: false }]);
      for (const screen of screens) {
        await expectGoblin(screen.page, second, true);
        await expectGoblin(screen.page, first, false);
      }
      await expectGoblin(page, second, true);
      await expect(host).toHaveAttribute('data-lifted', '');
      expect(await viewportOf(page)).toEqual(view);

      // Dropped on a pane, which is not the map: it comes off.
      await carry(
        page,
        await onScreen(page, middle(second)),
        await centre(page.getByTestId('pane-grab-table')),
      );
      await expect(host).toHaveAttribute('data-spot', '');
      await page.mouse.up();
      await expect.poll(() => tokensOf(table)).toEqual([]);
      for (const screen of screens) await expectGoblin(screen.page, second, false);
      await expect(pane.getByTestId('pane-token')).toContainText('off map');

      // The margin beside the map is not the map either: nothing is placed there, and a token dropped there goes.
      const window = page.viewportSize()!;
      const margin = { x: window.width - 40, y: window.height / 2 };
      await drag(page, await centre(coin), {
        x: margin.x - (await centre(coin)).x,
        y: margin.y - (await centre(coin)).y,
      });
      await page.waitForTimeout(400);
      expect(await tokensOf(table)).toEqual([]);
      // Hidden from the table when the pane says so: no screen ever draws it.
      await pane.getByLabel('Hidden from the table').check();
      await carry(page, await centre(coin), await onScreen(page, middle(first)));
      await page.mouse.up();
      await expect.poll(() => tokensOf(table)).toEqual([{ column: 2, row: 1, hidden: true }]);
      await expect(host).toHaveAttribute('data-token-count', '1');
      for (const screen of screens)
        await expect(hostOf(screen.page)).toHaveAttribute('data-token-count', '0');
      await carry(page, await onScreen(page, middle(first)), margin);
      await page.mouse.up();
      await expect.poll(() => tokensOf(table)).toEqual([]);
      expect(problems).toEqual([]);
    } finally {
      for (const screen of screens) await screen.context.close();
    }
  });

  test('places, moves and takes off a token and reveals a room from the keyboard @check-21', async ({
    page,
    browser,
    table,
  }) => {
    const problems = watchProblems(page);
    const { mapId } = await makeImageMap(table);
    await makeGoblin(table);
    await table.api('PUT', `${table.scope}/table/map`, { json: { mapId } });
    const tv = await joinScreen(browser, table, 'DISPLAY');
    try {
      await openSession(page, `${table.planningUrl}/gm/`);
      const pane = page.getByTestId('pane-tokens');
      const map = page.getByRole('application');
      const host = hostOf(page);

      // The middle of the 6 x 4 map is square (2, 1).
      await pane.getByRole('button', { name: 'Place Goblin' }).focus();
      await page.keyboard.press('Enter');
      await expect(map).toBeFocused();
      await expect(host).toHaveAttribute('data-spot', '2,1');
      await expect(page.getByTestId('map-cursor')).toBeVisible();
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('Enter');
      await expect.poll(() => tokensOf(table)).toEqual([{ column: 3, row: 1, hidden: false }]);
      await expectGoblin(tv.page, [3, 1], true);

      await pane.getByRole('button', { name: 'Move Goblin 1' }).focus();
      await page.keyboard.press('Space');
      await expect(map).toBeFocused();
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('Space');
      await expect.poll(() => tokensOf(table)).toEqual([{ column: 4, row: 1, hidden: false }]);
      await expectGoblin(tv.page, [4, 1], true);

      // Down into the hidden room, and Enter reveals it.
      await page.keyboard.press('ArrowDown');
      await expect(page.getByTestId('map-cursor')).toContainText('Strongroom, hidden');
      await page.keyboard.press('Enter');
      await expect.poll(async () => (await listed(table, mapId)).areas[0]!.hidden).toBe(false);
      await expectDrawn(tv.page, IN_ROOM, WHITE);

      // Back up to the token, picked up on the map, and taken off.
      await page.keyboard.press('ArrowUp');
      await page.keyboard.press('Enter');
      await expect(host).toHaveAttribute('data-lifted', /.+/);
      await page.keyboard.press('Delete');
      await expect.poll(() => tokensOf(table)).toEqual([]);
      await expectGoblin(tv.page, [4, 1], false);
      expect(problems).toEqual([]);
    } finally {
      await tv.context.close();
    }
  });

  test('covers at once, and End session returns to Planning', async ({ page, table }) => {
    const problems = watchProblems(page);
    await makeImageMap(table);
    await openSession(page, `${table.planningUrl}/gm/`);
    await page.getByTestId('curtain-button').click();
    await expect(page.getByTestId('curtain')).toBeVisible();
    await page.getByTestId('curtain').click();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('curtain')).toBeVisible();
    await page.getByTestId('curtain').click();
    try {
      await page.getByTestId('session-end').click();
      await expect(page.getByTestId('session-start')).toBeVisible();
      await expect(page.getByTestId('session-mode')).toHaveCount(0);
      await page.getByTestId('session-start').click();
      await expect(page.getByTestId('session-mode')).toBeVisible();
    } finally {
      await table.startSession().catch(() => undefined); // for the specs after this one
    }
    expect(problems).toEqual([]);
  });
});

test.describe('Session mode on the GM’s iPad', () => {
  // eslint-disable-next-line no-empty-pattern
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== IPAD, 'The GM’s own tablet.');
  });

  test('drags tokens by touch pointer events: from the pane, on the map and off it @check-18', async ({
    page,
    table,
  }) => {
    const problems = watchProblems(page);
    const { mapId } = await makeImageMap(table);
    await makeGoblin(table);
    await table.api('PUT', `${table.scope}/table/map`, { json: { mapId } });
    const code = await table.api('GET', '/api/v1/join-qr/gm');
    await openSession(page, (code.json!.data as { url: string }).url);
    await page.getByTestId('dock-table').tap();
    const coin = page.getByTestId('pane-tokens').getByRole('button', { name: 'Place Goblin' });
    // A finger on a coin or on the map must drag it, not scroll the page or the pane.
    for (const target of [coin, canvasOf(page)])
      await expect(target).toHaveCSS('touch-action', 'none');
    expect((await box(coin)).width).toBeGreaterThanOrEqual(44);

    // Squares right of the pane.
    await fingerDrag(page, await centre(coin), await onScreen(page, middle([3, 0])));
    await expect.poll(() => tokensOf(table)).toEqual([{ column: 3, row: 0, hidden: false }]);
    await expect(hostOf(page)).toHaveAttribute('data-token-count', '1');
    await fingerDrag(
      page,
      await onScreen(page, middle([3, 0])),
      await onScreen(page, middle([5, 1])),
    );
    await expect.poll(() => tokensOf(table)).toEqual([{ column: 5, row: 1, hidden: false }]);
    await expectGoblin(page, [5, 1], true);
    await fingerDrag(
      page,
      await onScreen(page, middle([5, 1])),
      await centre(page.getByTestId('session-dock')),
    );
    await expect.poll(() => tokensOf(table)).toEqual([]);
    expect(problems).toEqual([]);
  });

  test('works by touch at the LAN address: a tap reveals a room, the dock opens and closes panes @check-18', async ({
    page,
    table,
  }) => {
    const problems = watchProblems(page);
    const { mapId } = await makeImageMap(table);
    const code = await table.api('GET', '/api/v1/join-qr/gm');
    await openSession(page, (code.json!.data as { url: string }).url);
    expect(await page.evaluate(() => window.isSecureContext)).toBe(false);

    const room = await onScreen(page, IN_ROOM);
    await page.touchscreen.tap(room.x, room.y);
    await expect.poll(async () => (await listed(table, mapId)).areas[0]!.hidden).toBe(false);
    await expectDrawn(page, IN_ROOM, WHITE);
    await page.touchscreen.tap(room.x, room.y);
    await expect.poll(async () => (await listed(table, mapId)).areas[0]!.hidden).toBe(true);

    await page.getByTestId('dock-devices').tap();
    await expect(page.getByTestId('pane-devices')).toBeVisible();
    await page.getByRole('button', { name: 'Close Devices' }).tap();
    await expect(page.getByTestId('pane-devices')).toHaveCount(0);
    for (const target of await page.getByTestId('session-dock').getByRole('button').all())
      expect((await box(target)).height).toBeGreaterThanOrEqual(44);
    await page.getByTestId('curtain-button').tap();
    await expect(page.getByTestId('curtain')).toBeVisible();
    expect(problems).toEqual([]);
  });
});
