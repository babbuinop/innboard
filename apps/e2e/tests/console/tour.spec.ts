import { execFileSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { expect, test, type TableServer } from '../fixtures.js';

/*
 * Merlin's tour (E20-US02, tickets 03 and 04, docs/specs/1.0-lamplight-tour.md), in Safari's engine: the library's Try
 * the demo campaign starts it on a fresh installation, it walks the Planning steps changing pages by itself, then a
 * real session where each step with an effect waits for the GM to press the real control. Skip leaves the hat in its
 * corner (and a running session running), and Replay makes a fresh numbered copy and starts it again.
 *
 * A browser console cannot open a TV window, so its step is not here (the renderer tests cover it).
 *
 * The server is shared by every spec of the run, so this one ends as it began: the fixture's campaign open and the
 * session running.
 */

const FIXTURE_CAMPAIGN = 'E2E campaign';
/** The anchors of the Planning steps, in order. */
const PLANNING = [
  'library-open',
  'manager-tree',
  'manager-graph',
  'manager-scripts',
  'maps',
  'characters',
  'handouts',
];
/** Every step in a browser console: the Planning steps, the session's five, and the hat's corner. */
const STEPS = PLANNING.length + 6;

const next = (page: Page) => page.getByTestId('tour-next');

/** A step that waits: Next stays disabled until the GM has pressed the real control. */
async function expectWaiting(page: Page, n: number) {
  await expect(page.getByTestId('tour-counter')).toHaveText(`${n} of ${STEPS}`);
  await expect(next(page)).toBeDisabled();
}

/** A square of the demo's first hidden room, in map pixels: its bottom-left one, clear of the token inside. */
async function hiddenRoom(table: TableServer) {
  const library = (await table.api('GET', '/api/v1/campaigns')).json!.data as Array<{
    id: string;
    open: boolean;
  }>;
  const open = library.find((entry) => entry.open)!;
  const maps = (await table.api('GET', `/api/v1/campaigns/${open.id}/maps`)).json!.data as {
    dungeons: Array<{
      maps: Array<{
        grid: { cellSize: number; offsetX: number; offsetY: number };
        areas: Array<{
          column: number;
          row: number;
          width: number;
          height: number;
          hidden: boolean;
        }>;
      }>;
    }>;
  };
  const map = maps.dungeons.flatMap((d) => d.maps).find((m) => m.areas.some((a) => a.hidden))!;
  const area = map.areas.find((a) => a.hidden)!;
  const { cellSize, offsetX, offsetY } = map.grid;
  return [
    offsetX + (area.column + 0.5) * cellSize,
    offsetY + (area.row + area.height - 0.5) * cellSize,
  ] as const;
}

/** Where a point of the map is on the console's screen, as its view has it now. */
async function onScreen(page: Page, [x, y]: readonly [number, number]) {
  const box = (await page.locator('[data-testid="map-host"] canvas').boundingBox())!;
  const view = JSON.parse((await page.getByTestId('map-host').getAttribute('data-viewport'))!) as {
    zoom: number;
    panX: number;
    panY: number;
  };
  return { x: box.x + x * view.zoom + view.panX, y: box.y + y * view.zoom + view.panY };
}

/** The hat back at the window's bottom-right corner. */
async function expectHatInCorner(page: Page) {
  await expect(page.getByTestId('merlin-hat')).toBeVisible();
  const hat = (await page.getByTestId('merlin-hat').boundingBox())!;
  const view = page.viewportSize()!;
  expect(hat.x + hat.width).toBeGreaterThan(view.width - 16);
  expect(hat.y + hat.height).toBeGreaterThan(view.height - 16);
}

/** The demo exports Try the demo campaign copies; a worker restarted after a failure has a server without them. */
function buildDemoExports(table: TableServer) {
  execFileSync(process.execPath, ['--import', 'tsx', 'scripts/demo-exports.mts', table.demoDir], {
    cwd: fileURLToPath(new URL('../../../../', import.meta.url)),
  });
}

async function restore(table: TableServer) {
  const library = (await table.api('GET', '/api/v1/campaigns')).json?.data as Array<{
    id: string;
    name: string;
  }>;
  const fixture = library.find((entry) => entry.name === FIXTURE_CAMPAIGN)!;
  // A session the tour left running (Skip) holds the demo copy open: end it first.
  await table.stopSession();
  await table.api('POST', `/api/v1/campaigns/${fixture.id}/open`);
  if (table.lanUrl !== null) await table.startSession();
}

test.describe("Merlin's tour", () => {
  // Playwright insists the first argument is a destructuring pattern, even when no fixture is wanted.
  // eslint-disable-next-line no-empty-pattern
  test.beforeEach(({}, testInfo) => {
    test.skip(
      testInfo.project.name !== 'Desktop Safari (WebKit)',
      'The console is checked once, on the desktop.',
    );
  });

  test.afterEach(async ({ table }) => {
    await restore(table);
  });

  test('starts after the first Try the demo campaign and walks every step, the GM pressing each real control', async ({
    page,
    table,
  }) => {
    buildDemoExports(table);
    // A fresh installation: the demo-tried marker sits in the server's data folder, next to the demo exports.
    rmSync(join(dirname(table.demoDir), 'demo-tried'), { force: true });
    await table.stopSession();
    await page.goto(`${table.planningUrl}/gm/`);
    await page.getByTestId('nav-campaign').click();
    await page.getByTestId('campaign-close').click();

    await page.getByTestId('campaign-library').getByTestId('try-demo').click();
    const bubble = page.getByTestId('tour-bubble');
    await expect(bubble).toBeVisible();
    await expect(page.getByTestId('merlin-hat')).toBeHidden();

    for (const [i, anchor] of PLANNING.entries()) {
      await expect(page.getByTestId('tour-counter')).toHaveText(`${i + 1} of ${STEPS}`);
      await expect(page.locator(`[data-tour="${anchor}"]`).first(), anchor).toBeAttached();
      if (i === 0)
        await expect(page.locator('[data-tour="library-open"]')).toContainText('Demo campaign');
      await next(page).click();
    }

    // Start session: the tour waits for the real button.
    await expectWaiting(page, 8);
    await page.getByTestId('session-start').click();
    await expect(next(page)).toBeEnabled();
    await next(page).click();

    // Reveal a room: the tour opened the map with hidden rooms, the demo's first map and so already on the table.
    await expectWaiting(page, 9);
    await expect(page.getByTestId('table-badge')).toContainText('Entrance hall');
    const room = await onScreen(page, await hiddenRoom(table));
    await page.mouse.click(room.x, room.y);
    await expect(next(page)).toBeEnabled();
    await expect(page.getByTestId('table-badge')).toContainText('Entrance hall');
    await next(page).click();

    // Publish the draft, in the Handouts pane the tour opened.
    await expectWaiting(page, 10);
    await page.getByTestId('pane-handouts').getByRole('button', { name: 'Publish' }).click();
    await expect(next(page)).toBeEnabled();
    await next(page).click();

    // The QR codes are only named: nothing to pair.
    await expect(page.getByTestId('tour-counter')).toHaveText(`11 of ${STEPS}`);
    await expect(page.getByTestId('pane-devices')).toBeVisible();
    await expect(next(page)).toBeEnabled();
    await next(page).click();

    // End session, and the backup it takes.
    await expectWaiting(page, 12);
    await page.getByTestId('session-end').click();
    await expect(page.getByTestId('tour-waiting')).toContainText(
      'a backup of the campaign was taken',
    );
    await next(page).click();

    await expect(page.getByTestId('tour-counter')).toHaveText(`${STEPS} of ${STEPS}`);
    await next(page).click();
    await expect(bubble).toHaveCount(0);
    await expectHatInCorner(page);
  });

  test('Replay makes a fresh copy and starts the tour, and Skip leaves the hat in its corner', async ({
    page,
    table,
  }) => {
    buildDemoExports(table);
    await table.stopSession();
    await page.goto(`${table.planningUrl}/gm/`);
    await page.getByTestId('merlin-hat').click();
    await page.getByTestId('merlin-replay').click();

    await expect(page.getByTestId('tour-counter')).toHaveText(`1 of ${STEPS}`);
    await expect(page.locator('[data-tour="library-open"]')).toContainText(/Demo campaign \d/);

    await page.getByTestId('tour-next').click();
    await expect(page.getByTestId('manager-tree')).toBeVisible();
    await page.getByTestId('tour-skip').click();
    await expect(page.getByTestId('tour-bubble')).toHaveCount(0);
    // Skip changes nothing: the page stays, and the hat is back at the window's bottom-right corner.
    await expect(page.getByTestId('manager-tree')).toBeVisible();
    await expectHatInCorner(page);
  });

  test('Skip during the session leaves it running and says how to end it', async ({
    page,
    table,
  }) => {
    buildDemoExports(table);
    await table.stopSession();
    await page.goto(`${table.planningUrl}/gm/`);
    await page.getByTestId('merlin-hat').click();
    await page.getByTestId('merlin-replay').click();
    for (let i = 0; i < PLANNING.length; i += 1) await next(page).click();
    await page.getByTestId('session-start').click();
    await next(page).click();
    await expect(page.getByTestId('session-mode')).toBeVisible();

    await page.getByTestId('tour-skip').click();
    await expect(page.getByTestId('tour-bubble')).toContainText('End session');
    await next(page).click();
    await expect(page.getByTestId('tour-bubble')).toHaveCount(0);
    await expectHatInCorner(page);
    await expect(page.getByTestId('session-mode'), 'the session is still running').toBeVisible();
    await expect(page.getByTestId('session-end')).toBeVisible();
  });
});
