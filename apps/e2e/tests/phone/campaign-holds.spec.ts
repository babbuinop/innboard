import { pngBytes } from '@innboard/test-utils';
import { expect, test, type TableServer } from '../fixtures.js';

/*
 * A phone's character belongs to the campaign (release 0.6, studio ticket 05, ADR-023 amended), in Safari's engine:
 * the GM plays another campaign for an evening and comes back, and the phone is on its character again without
 * choosing it. A session plays the open campaign, so the GM stops it to switch and starts it again, as at the table.
 *
 * The server is shared by every spec of the run, so this one ends where it began: the fixture's campaign open and
 * the session running.
 */

const FIXTURE_CAMPAIGN = 'E2E campaign';

interface Entry {
  id: string;
  name: string;
}

const library = async (table: TableServer): Promise<Entry[]> =>
  (await table.api('GET', '/api/v1/campaigns')).json?.data as Entry[];

async function clearCharacters(table: TableServer): Promise<void> {
  const characters = (await table.api('GET', `${table.scope}/characters`)).json?.data as {
    characters: Array<{ id: string }>;
  };
  for (const character of characters.characters)
    await table.api('DELETE', `${table.scope}/characters/${character.id}`);
}

async function restore(table: TableServer) {
  const fixture = (await library(table)).find((entry) => entry.name === FIXTURE_CAMPAIGN)!;
  await table.api('POST', `/api/v1/campaigns/${fixture.id}/open`);
  if (table.lanUrl !== null) await table.startSession();
}

test.beforeEach(async ({ table }) => {
  await table.clearMaps();
  await clearCharacters(table);
});
test.afterEach(async ({ table }) => {
  await restore(table);
  await table.clearMaps();
  await clearCharacters(table);
});

test.describe('a phone and its campaign', () => {
  test('is on its character again after the GM plays another campaign and comes back', async ({
    page,
    table,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'iPhone (WebKit)', 'A player’s phone only.');
    test.skip(table.lanUrl === null, table.noLanReason ?? 'No LAN address.');

    // A map on the table, behind the phone's Map tab.
    const dungeon = await table.api('POST', `${table.scope}/dungeons`, {
      json: { name: 'The Keep' },
    });
    const query = new URLSearchParams({ name: 'Vault', dungeonId: idOf(dungeon) });
    const map = pngBytes(420, 280, () => [10, 90, 200]);
    expect((await table.api('POST', `${table.scope}/maps?${query}`, { bytes: map })).status).toBe(
      201,
    );
    await table.api('POST', `${table.scope}/characters`, { json: { name: 'Mira' } });
    await page.goto(`${table.lanUrl}/join`);
    const id = page.getByTestId('device-id');
    await expect(id).toHaveText(/^[A-HJ-NP-Z2-9]{4}$/);
    await table.assign((await id.textContent())!, 'PLAYER');
    await page.getByRole('button', { name: 'Play Mira' }).click();
    await expect(page.getByTestId('phone-header')).toContainText('Mira');

    // An evening elsewhere: stop the session, open another campaign, play it, and come back.
    await table.stopSession();
    const other = idOf(
      await table.api('POST', '/api/v1/campaigns', { json: { name: 'An evening elsewhere' } }),
    );
    await table.api('POST', `/api/v1/campaigns/${other}/open`);
    await table.startSession();
    await table.stopSession();
    await restore(table);

    // The phone reconnects holding Mira: no picker, no choosing.
    await page.goto(`${table.lanUrl}/join`);
    await expect(page.getByTestId('view-player')).toBeVisible();
    await expect(page.getByTestId('phone-header')).toContainText('Mira');
    await expect(page.getByTestId('character-picker')).toHaveCount(0);
  });
});

const idOf = (reply: { json: { data?: unknown } | null }) =>
  (reply.json!.data as { id: string }).id;
