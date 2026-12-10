import { devices, type ConsoleMessage, type Page } from '@playwright/test';
import { pngBytes, quadrants } from '@innboard/test-utils';
import { expect, test, type TableServer } from '../fixtures.js';

/*
 * "Prepare, then play" (release 0.6, studio ticket 08, E16-US05), in Safari's engine. In planning the GM makes a new
 * campaign and prepares a map, a character and a handout in the studio; starts the session; a phone joins, holds the
 * character and sees exactly that map and handout; the session ends, the campaign is closed and opened again, and the
 * phone reconnects holding its character.
 *
 * The server is shared by every spec of the run, so this one ends where it began: the fixture's campaign open and
 * the session running.
 */

const FIXTURE_CAMPAIGN = 'E2E campaign';
const CAMPAIGN = 'The Sunken Archive';
const MAP_TITLE = 'The cellar';

interface Entry {
  id: string;
  name: string;
}

const library = async (table: TableServer): Promise<Entry[]> =>
  (await table.api('GET', '/api/v1/campaigns')).json?.data as Entry[];

async function restore(table: TableServer) {
  await table.stopSession();
  const fixture = (await library(table)).find((entry) => entry.name === FIXTURE_CAMPAIGN)!;
  await table.api('POST', `/api/v1/campaigns/${fixture.id}/open`);
  if (table.lanUrl !== null) await table.startSession();
}

function watchProblems(page: Page): string[] {
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));
  page.on('console', (message: ConsoleMessage) => {
    if (message.type() === 'error') problems.push(`console: ${message.text()}`);
  });
  return problems;
}

test.describe('prepare, then play', () => {
  // eslint-disable-next-line no-empty-pattern
  test.beforeEach(({}, testInfo) => {
    test.skip(
      testInfo.project.name !== 'Desktop Safari (WebKit)',
      'The console runs on the GM’s computer; the phone is a context of its own.',
    );
  });
  test.beforeEach(({ table }) => {
    test.skip(table.lanUrl === null, table.noLanReason ?? 'No LAN address.');
  });
  test.afterEach(async ({ table }) => {
    await restore(table);
  });

  test('a map, a character and a handout prepared in planning are what the phone gets, and it holds its character again after a reopen', async ({
    page,
    browser,
    table,
  }) => {
    const problems = watchProblems(page);
    await table.stopSession();
    await page.goto(`${table.planningUrl}/gm/`);
    // The console lands on the Campaign manager; these steps are on the campaign's own page.
    await page.getByTestId('nav-campaign').click();

    // A new campaign, by name: it opens at once, empty, and the studio is where it is prepared.
    await page.getByTestId('campaign-close').click();
    const libraryView = page.getByTestId('campaign-library');
    await libraryView.getByLabel('Campaign name').fill(CAMPAIGN);
    await libraryView.getByRole('button', { name: 'Create and open' }).click();
    await expect(page.getByTestId('open-campaign')).toContainText(CAMPAIGN);
    const studio = page.getByRole('group', { name: 'Studio' });
    await expect(studio).toBeVisible();

    // Prepare a map in the studio.
    await studio.getByTestId('nav-maps').click();
    await page.getByRole('button', { name: 'New dungeon' }).click();
    await page.getByRole('button', { name: 'Upload a picture map' }).click();
    await page.getByLabel('Map name').fill('Vault of the lich');
    await page.getByLabel('Title for the players (optional)').fill(MAP_TITLE);
    await page.getByLabel('Picture (PNG or JPEG)').setInputFiles({
      name: 'vault.png',
      mimeType: 'image/png',
      buffer: Buffer.from(pngBytes(420, 280, quadrants(420, 280))),
    });
    await page.getByRole('button', { name: 'Upload', exact: true }).click();
    await expect(page.getByText('On the table')).toBeVisible();

    // A character.
    await studio.getByTestId('nav-charactersTokens').click();
    await page.getByRole('button', { name: 'New character' }).click();
    const sheet = page.getByRole('dialog');
    await sheet.getByLabel('Name').fill('Mira');
    await sheet.getByRole('button', { name: 'Add character' }).click();
    await expect(sheet.getByRole('heading', { name: 'Mira' })).toBeVisible();
    await sheet.getByRole('button', { name: 'Close' }).click();
    await expect(page.getByTestId('character-card')).toHaveCount(1);

    // A handout for her, published.
    await studio.getByTestId('nav-handouts').click();
    await page.getByRole('button', { name: 'New document' }).click();
    await page.getByLabel('Title', { exact: true }).fill('The ferryman');
    await page.getByLabel('Heading').fill('Oswin takes no coin');
    await page.getByRole('button', { name: '+ Section' }).click();
    await page.getByLabel('Label of section 1').fill('Seen');
    await page.getByLabel('Text of section 1').fill('At the old pier');
    await page.getByRole('button', { name: 'Create' }).click();
    const status = page.getByRole('group', { name: 'Status' });
    await page.getByRole('checkbox', { name: 'Mira' }).click();
    await expect(page.getByRole('checkbox', { name: 'Mira' })).toBeChecked();
    await status.getByRole('button', { name: 'Published' }).click();
    await expect(status.getByRole('button', { name: 'Published' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    // Play: the session plays this campaign, with nothing to copy or export.
    await page.getByTestId('session-start').click();
    await expect(page.getByTestId('lan-url')).toBeVisible();
    // Merlin's hat is the console's, in Session mode too (E20-US06).
    await expect(page.getByRole('button', { name: 'Merlin' })).toBeVisible();

    const phoneContext = await browser.newContext({ ...devices['iPhone 15'] });
    try {
      const phone = await phoneContext.newPage();
      const phoneProblems = watchProblems(phone);
      await phone.goto(`${table.lanUrl}/join`);
      const id = phone.getByTestId('device-id');
      await expect(id).toHaveText(/^[A-HJ-NP-Z2-9]{4}$/);
      await table.assign((await id.textContent())!, 'PLAYER');
      await phone.getByRole('button', { name: 'Play Mira' }).click();
      await expect(phone.getByTestId('phone-header')).toContainText('Mira');

      // Exactly that map and that handout, and nothing of any other campaign.
      const tiles = phone.getByTestId('handout-tile');
      await expect(tiles).toHaveCount(1);
      await expect(tiles).toContainText('The ferryman');
      await phone.getByRole('tab', { name: 'Map' }).click();
      await expect(phone.getByTestId('map-host')).toBeVisible();
      await expect(phone.getByTestId('map-host')).toHaveAttribute('data-map-state', 'ready');
      await expect(phone.getByRole('heading', { level: 1 })).toHaveText(MAP_TITLE);
      await phone.getByRole('tab', { name: 'Character' }).click();
      await tiles.click();
      await expect(phone.getByTestId('handout-reading')).toContainText('Oswin takes no coin');
      await expect(phone.getByTestId('handout-reading')).toContainText('At the old pier');
      // The table never learns the campaign's name (story 53), and never shows Merlin's hat (E20-US06).
      expect(await phone.content()).not.toContain(CAMPAIGN);
      await expect(phone.getByTestId('merlin-hat')).toHaveCount(0);

      // The evening ends. The GM closes the campaign and opens it again from the library.
      await page.getByTestId('session-end').click();
      // Ending returns to Planning, on the page the session was started from.
      await expect(page.getByTestId('session-start')).toBeVisible();
      await page.getByTestId('nav-campaign').click();
      await page.getByTestId('campaign-close').click();
      await libraryView
        .getByRole('listitem')
        .filter({ hasText: CAMPAIGN })
        .getByRole('button', { name: 'Open' })
        .click();
      await expect(page.getByTestId('open-campaign')).toContainText(CAMPAIGN);
      await page.getByTestId('session-start').click();
      await expect(page.getByTestId('lan-url')).toBeVisible();

      // The phone reconnects holding Mira: no picker, no choosing.
      await phone.goto(`${table.lanUrl}/join`);
      await expect(phone.getByTestId('view-player')).toBeVisible();
      await expect(phone.getByTestId('phone-header')).toContainText('Mira');
      await expect(phone.getByTestId('character-picker')).toHaveCount(0);
      await expect(phone.getByTestId('handout-tile')).toHaveCount(1);
      expect(phoneProblems).toEqual([]);
    } finally {
      await phoneContext.close();
    }

    expect(problems).toEqual([]);
  });
});
