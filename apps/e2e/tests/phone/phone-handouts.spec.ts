import type { ConsoleMessage, Page } from '@playwright/test';
import { expect, test, type TableServer } from '../fixtures.js';

interface Handout {
  id: string;
}

const handouts = async (table: TableServer): Promise<Handout[]> =>
  ((await table.api('GET', `${table.scope}/handouts`)).json?.data as { handouts: Handout[] })
    .handouts;

function watchProblems(page: Page): string[] {
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));
  page.on('console', (message: ConsoleMessage) => {
    if (message.type() === 'error') problems.push(`console: ${message.text()}`);
  });
  return problems;
}

/** Handouts and characters belong to the installation, so they outlive a test: start each with none. */
async function clear(table: TableServer): Promise<void> {
  for (const handout of await handouts(table))
    await table.api('DELETE', `${table.scope}/handouts/${handout.id}`);
  const characters = (await table.api('GET', `${table.scope}/characters`)).json?.data as {
    characters: Array<{ id: string }>;
  };
  for (const character of characters.characters)
    await table.api('DELETE', `${table.scope}/characters/${character.id}`);
}

test.beforeEach(async ({ table }) => clear(table));
test.afterEach(async ({ table }) => clear(table));

const idOf = (reply: { json: { data?: unknown } | null }) =>
  (reply.json!.data as { id: string }).id;

test.describe('document handouts on a phone', () => {
  test('a newly published handout is announced and read from the banner; an edit and a reload announce nothing', async ({
    page,
    table,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'iPhone (WebKit)', 'A player’s phone only.');
    const problems = watchProblems(page);

    const mira = idOf(
      await table.api('POST', `${table.scope}/characters`, { json: { name: 'Mira' } }),
    );

    // The phone joins as Mira.
    await page.goto(`${table.lanUrl}/join`);
    const id = page.getByTestId('device-id');
    await expect(id).toHaveText(/^[A-HJ-NP-Z2-9]{4}$/);
    await table.assign((await id.textContent())!, 'PLAYER');
    await page.getByRole('button', { name: 'Play Mira' }).click();
    await expect(page.getByTestId('view-player')).toBeVisible();
    const tiles = page.getByTestId('handout-tile');
    await expect(tiles).toHaveCount(0);

    // The GM prepares a handout, grants it, publishes it: the phone announces it, and Read opens it full screen.
    const handout = idOf(
      await table.api('POST', `${table.scope}/handouts`, {
        json: {
          title: 'The ferryman',
          document: { heading: 'Oswin', sections: [{ label: 'Seen', text: 'At the old pier' }] },
        },
      }),
    );
    await table.api('PUT', `${table.scope}/handouts/${handout}/grants/${mira}`);
    await expect(tiles).toHaveCount(0); // a draft reaches no one
    await table.api('POST', `${table.scope}/handouts/${handout}/publish`);
    const reading = page.getByTestId('handout-reading');
    const banner = page.getByTestId('handout-banner');
    await expect(banner).toContainText('New handout: The ferryman');
    await expect(reading).toHaveCount(0);
    await banner.getByRole('button', { name: 'Read' }).click();
    await expect(banner).toHaveCount(0);
    await expect(reading).toContainText('Oswin');
    await expect(reading).toContainText('At the old pier');

    // Closed with the large button, it is a tile on the Character tab.
    const close = page.getByTestId('handout-close');
    expect((await close.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await close.click();
    await expect(reading).toHaveCount(0);
    await expect(tiles).toHaveCount(1);
    await expect(tiles).toContainText('The ferryman');

    await expect(page.getByTestId('handout-new')).toHaveCount(0);

    // An edit updates in place: it is not announced.
    await table.api('PATCH', `${table.scope}/handouts/${handout}`, {
      json: { document: { heading: 'Oswin the Younger' } },
    });
    await expect(tiles).toContainText('Oswin the Younger');
    await expect(banner).toHaveCount(0);
    await tiles.click();
    await expect(reading).toContainText('Oswin the Younger');
    await close.click();
    await expect(reading).toHaveCount(0);

    // A reload finds its tile, and nothing is announced.
    await page.reload();
    await expect(tiles).toHaveCount(1);
    await expect(banner).toHaveCount(0);
    await expect(reading).toHaveCount(0);

    // Archived while being read, it closes and leaves the phone.
    await tiles.click();
    await expect(reading).toContainText('Oswin the Younger');
    await table.api('POST', `${table.scope}/handouts/${handout}/archive`);
    await expect(reading).toHaveCount(0);
    await expect(tiles).toHaveCount(0);

    expect(problems).toEqual([]);
  });
});
