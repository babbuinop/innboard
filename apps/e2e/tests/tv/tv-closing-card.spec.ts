import type { Page } from '@playwright/test';
import { pngBytes } from '@innboard/test-utils';
import { droppableConnection, expect, test, type TableServer } from '../fixtures.js';

/*
 * The end of a session on the TV (DESIGN_SYSTEM §9.7.1, ADR-033) in real WebKit: the console's End session leaves
 * a closing card on the screen, a connection that only drops does not, and the next session brings the TV back.
 */

const TV = 'Desktop Safari (WebKit)';
test.use({ viewport: { width: 1920, height: 1080 } });

const idOf = (reply: { json: { data?: unknown } | null }) =>
  (reply.json!.data as { id: string }).id;

test.beforeEach(async ({ table }, testInfo) => {
  test.skip(testInfo.project.name !== TV, 'The TV only.');
  test.skip(table.lanUrl === null, table.noLanReason ?? 'No LAN address.');
  await table.clearMaps();
});
// The server is shared by every spec of the run: it ends with the session running and no map.
test.afterEach(async ({ table }) => {
  if (table.lanUrl === null) return;
  await table.startSession();
  await table.clearMaps();
});

/** A captioned map on the table, so the TV has something to leave behind. */
async function putOutAMap(table: TableServer) {
  const dungeon = await table.api('POST', `${table.scope}/dungeons`, {
    json: { name: 'The Keep' },
  });
  const query = new URLSearchParams({
    name: 'Vault of the lich',
    caption: 'The cellar',
    dungeonId: idOf(dungeon),
  });
  const bytes = pngBytes(420, 280, () => [10, 90, 200]);
  const mapId = idOf(await table.api('POST', `${table.scope}/maps?${query}`, { bytes }));
  const reply = await table.api('PUT', `${table.scope}/table/map`, { json: { mapId } });
  expect(reply.status).toBe(204);
}

async function joinAsTv(page: Page, table: TableServer) {
  await page.goto(`${table.lanUrl}/join`);
  const shortId = page.getByTestId('device-id');
  await expect(shortId).toHaveText(/^[A-HJ-NP-Z2-9]{4}$/);
  await table.assign((await shortId.textContent())!, 'DISPLAY');
  await expect(page.getByTestId('view-display')).toBeVisible();
  await expect(page.getByTestId('map-host')).toHaveAttribute('data-map-state', 'ready');
}

test('shows the closing card when the GM ends the session on the console, until the next one', async ({
  page,
  context,
  table,
}) => {
  await putOutAMap(table);
  await table.stopSession();
  const gm = await context.newPage();
  await gm.goto(`${table.planningUrl}/gm/`);
  await gm.getByTestId('session-start').click();
  await expect(gm.getByTestId('lan-url')).toBeVisible();
  await joinAsTv(page, table);
  const closing = page.getByTestId('closing-card');
  await expect(closing).toHaveCount(0);

  await gm.getByTestId('session-end').click();
  await expect(closing).toBeVisible({ timeout: 1000 });
  await expect(closing).toHaveText('Until next time');

  // The table is closed and the TV keeps trying: it still says goodbye, and never that it is reconnecting.
  // This wait covers the first two tries (after 1 s, then 2 s more).
  await page.waitForTimeout(3500);
  await expect(closing).toBeVisible();
  await expect(page.getByTestId('connection-status')).toHaveCount(0);
  await expect(page.getByTestId('map-host')).toHaveCount(0);

  // The next session brings the same TV back by itself: no new pairing.
  await gm.getByTestId('session-start').click();
  await expect(closing).toHaveCount(0, { timeout: 25_000 });
  await expect(page.getByTestId('view-display')).toBeVisible();
  await expect(page.getByTestId('map-host')).toHaveAttribute('data-map-state', 'ready');
});

test('says Reconnecting, not goodbye, when the connection only drops', async ({ page, table }) => {
  const line = await droppableConnection(page);
  await putOutAMap(table);
  await joinAsTv(page, table);
  const pill = page.getByTestId('connection-status');
  await expect(pill).toHaveCount(0);

  await line.drop();
  await expect(pill).toHaveText('Reconnecting…');
  await expect(page.getByTestId('closing-card')).toHaveCount(0);
  await expect(page.getByTestId('map-host')).toBeVisible();

  line.restore();
  await expect(pill).toHaveCount(0, { timeout: 25_000 });
});
