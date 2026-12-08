import { devices, type ConsoleMessage, type Page } from '@playwright/test';
import { expect, test, type TableServer } from '../fixtures.js';

/*
 * Release 0.5, the whole console flow in one go (ticket 08): the GM creates a document handout, grants it to a
 * character, publishes it and shows it on a TV, and the TV, a second device, shows it with nothing private on the
 * page. The pieces are covered one by one in handouts, handout-grants and screen-handouts; this is the path a
 * session actually takes through them.
 */

interface Handout {
  id: string;
  status: string;
  grantedTo: string[];
  shownOn: string[];
}

const library = async (table: TableServer): Promise<Handout[]> =>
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
  for (const handout of await library(table))
    await table.api('DELETE', `${table.scope}/handouts/${handout.id}`);
  const characters = (await table.api('GET', `${table.scope}/characters`)).json?.data as {
    characters: Array<{ id: string }>;
  };
  for (const character of characters.characters)
    await table.api('DELETE', `${table.scope}/characters/${character.id}`);
}

test.beforeEach(async ({ table }) => {
  test.skip(table.lanUrl === null, table.noLanReason ?? 'No LAN address.');
  await clear(table);
});
test.afterEach(async ({ table }) => clear(table));

test.describe('release 0.5: the console flow', () => {
  test('the GM creates, grants, publishes and shows a handout, and the TV shows it', async ({
    page,
    browser,
    table,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== 'Desktop Safari (WebKit)',
      'The console runs on the GM’s computer.',
    );
    const mira = (
      (await table.api('POST', `${table.scope}/characters`, { json: { name: 'Mira' } })).json
        ?.data as {
        id: string;
      }
    ).id;

    // A TV, as a second device with a browser of its own.
    const tvContext = await browser.newContext();
    try {
      const tv = await tvContext.newPage();
      const tvProblems = watchProblems(tv);
      await tv.goto(`${table.lanUrl}/join`);
      const id = tv.getByTestId('device-id');
      await expect(id).toHaveText(/^[A-HJ-NP-Z2-9]{4}$/);
      const shortId = (await id.textContent())!;
      await table.assign(shortId, 'DISPLAY');
      await expect(tv.getByTestId('view-display')).toBeVisible();

      const problems = watchProblems(page);
      await page.goto(`${table.planningUrl}/gm/`);
      await page.getByTestId('nav-handouts').click();

      // Create.
      await page.getByRole('button', { name: 'New document' }).click();
      await page.getByLabel('Title', { exact: true }).fill('The ferryman');
      await page.getByLabel('Heading').fill('Oswin takes no coin');
      await page.getByRole('button', { name: '+ Section' }).click();
      await page.getByLabel('Label of section 1').fill('Seen');
      await page.getByLabel('Text of section 1').fill('At the old pier');
      await page.getByLabel('Your notes').fill('Marker-release-notes');
      await page.getByRole('button', { name: 'Create' }).click();
      const status = (name: string) =>
        page.getByRole('group', { name: 'Status' }).getByRole('button', { name });
      await expect(status('Draft')).toHaveAttribute('aria-pressed', 'true');
      // A draft is not offered to a screen.
      const onTv = page.getByRole('button', { name: `TV ${shortId}` });
      await expect(onTv).toHaveCount(0);

      // Grant.
      await page.getByRole('checkbox', { name: 'Mira' }).click();
      await expect(page.getByRole('checkbox', { name: 'Mira' })).toBeChecked();
      expect((await library(table))[0]).toMatchObject({ status: 'DRAFT', grantedTo: [mira] });

      // Publish.
      await status('Published').click();
      await expect(status('Published')).toHaveAttribute('aria-pressed', 'true');
      await expect(tv.getByTestId('shown-handout')).toHaveCount(0);

      // Show: the TV switches, and its page holds nothing private.
      await onTv.click();
      await expect(onTv).toHaveAttribute('aria-pressed', 'true');
      const shown = tv.getByTestId('shown-handout');
      await expect(shown).toContainText('Oswin takes no coin');
      await expect(shown).toContainText('At the old pier');
      expect(await tv.content()).not.toContain('Marker-release-notes');
      await expect(
        page.getByTestId('screen-row').filter({ hasText: `TV ${shortId}` }),
      ).toContainText('The ferryman');

      // Back to the map from the console's screens panel.
      await page.getByTestId('screen-row').getByRole('button', { name: 'Back to the map' }).click();
      await expect(shown).toHaveCount(0);
      expect((await library(table))[0]).toMatchObject({ shownOn: [] });

      expect(problems).toEqual([]);
      expect(tvProblems).toEqual([]);
    } finally {
      await tvContext.close();
    }
  });
});

test.describe('release 0.7.1: the handout board', () => {
  test('publishing a draft from its card reaches the granted phone, and the card takes it off again', async ({
    page,
    browser,
    table,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== 'Desktop Safari (WebKit)',
      'The console runs on the GM’s computer.',
    );
    const idOf = (reply: { json: { data?: unknown } | null }) =>
      (reply.json!.data as { id: string }).id;
    const mira = idOf(
      await table.api('POST', `${table.scope}/characters`, { json: { name: 'Mira' } }),
    );
    const handout = idOf(
      await table.api('POST', `${table.scope}/handouts`, {
        json: { title: 'The ferryman', document: { heading: 'Oswin <b>takes</b> no coin' } },
      }),
    );
    await table.api('PUT', `${table.scope}/handouts/${handout}/grants/${mira}`);

    const phoneContext = await browser.newContext({ ...devices['iPhone 15'] });
    try {
      const phone = await phoneContext.newPage();
      const phoneProblems = watchProblems(phone);
      await phone.goto(`${table.lanUrl}/join`);
      const id = phone.getByTestId('device-id');
      await expect(id).toHaveText(/^[A-HJ-NP-Z2-9]{4}$/);
      await table.assign((await id.textContent())!, 'PLAYER');
      await phone.getByRole('button', { name: 'Play Mira' }).click();
      await expect(phone.getByTestId('view-player')).toBeVisible();
      const tiles = phone.getByTestId('handout-tile');
      await expect(tiles).toHaveCount(0);

      const problems = watchProblems(page);
      await page.goto(`${table.planningUrl}/gm/`);
      await page.getByTestId('nav-handouts').click();
      const drafts = page.getByRole('region', { name: 'Drafts' });
      const published = page.getByRole('region', { name: 'Published' });
      const archived = page.getByRole('region', { name: 'Archived' });
      const card = page.getByTestId('handout-card');

      // The peek is the handout itself, with its text as text.
      await expect(drafts.getByTestId('handout-card')).toContainText('Oswin <b>takes</b> no coin');
      await expect(card.locator('b')).toHaveCount(0);

      await card.getByRole('button', { name: 'Publish' }).click();
      await expect(published.getByTestId('handout-card')).toHaveCount(1);
      await expect(tiles).toHaveCount(1);

      // Back to a draft (archive, then unarchive): off the phone, the grant kept.
      await card.getByRole('button', { name: 'Unpublish' }).click();
      await expect(drafts.getByTestId('handout-card')).toHaveCount(1);
      await expect(tiles).toHaveCount(0);
      expect((await library(table))[0]).toMatchObject({ status: 'DRAFT', grantedTo: [mira] });

      await card.getByRole('button', { name: 'Publish' }).click();
      await expect(tiles).toHaveCount(1);
      await card.getByRole('button', { name: 'Archive' }).click();
      await expect(archived.getByTestId('handout-card')).toHaveCount(1);
      await expect(tiles).toHaveCount(0);
      await card.getByRole('button', { name: 'Unarchive' }).click();
      await expect(drafts.getByTestId('handout-card')).toHaveCount(1);

      // Every move is a finger's target.
      for (const button of await card.getByRole('button').all())
        expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      expect(problems).toEqual([]);
      expect(phoneProblems).toEqual([]);
    } finally {
      await phoneContext.close();
    }
  });
});
