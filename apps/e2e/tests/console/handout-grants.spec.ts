import type { ConsoleMessage, Page } from '@playwright/test';
import { expect, test, type TableServer } from '../fixtures.js';

interface Handout {
  id: string;
  title: string;
  status: string;
  grantedTo: string[];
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

test.describe('publishing and granting handouts in the GM console', () => {
  test('the GM grants a draft, publishes it, archives it and unarchives it, and the grant stays', async ({
    page,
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
    await table.api('POST', `${table.scope}/characters`, { json: { name: 'Bran' } });
    await table.api('POST', `${table.scope}/handouts`, {
      json: { title: 'The ferryman', document: { heading: 'Oswin' } },
    });

    const problems = watchProblems(page);
    await page.goto(`${table.planningUrl}/gm/`);
    await page.getByTestId('nav-handouts').click();
    await page.getByRole('button', { name: 'Open “The ferryman”' }).click();
    const status = (name: string) =>
      page.getByRole('group', { name: 'Status' }).getByRole('button', { name });
    const who = page.getByRole('group', { name: 'Who gets it' });
    const warning = who.getByText('They receive it once it is published.');
    await expect(status('Draft')).toHaveAttribute('aria-pressed', 'true');
    await expect(warning).toBeVisible();

    // Granted while still a draft: it can be prepared in advance.
    // A grant is the server's: the box follows the snapshot, so click it and wait for the new state.
    await who.getByRole('checkbox', { name: 'Mira' }).click();
    await expect(who.getByRole('checkbox', { name: 'Mira' })).toBeChecked();
    await expect(who.getByRole('checkbox', { name: 'Bran' })).not.toBeChecked();
    // A character's row is a finger's target.
    const rows = await who.locator('label').all();
    expect(rows).toHaveLength(2);
    for (const row of rows) expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(48);
    expect((await handouts(table))[0]).toMatchObject({ status: 'DRAFT', grantedTo: [mira] });

    await status('Published').click();
    await expect(status('Published')).toHaveAttribute('aria-pressed', 'true');
    await expect(warning).toHaveCount(0);
    expect((await handouts(table))[0]).toMatchObject({ status: 'PUBLISHED', grantedTo: [mira] });

    // Archived, with its grant.
    await status('Archived').click();
    await expect(status('Archived')).toHaveAttribute('aria-pressed', 'true');
    await expect(status('Published')).toBeDisabled();
    await expect(who.getByRole('checkbox', { name: 'Mira' })).toBeChecked();

    // Unarchived as a draft, grant intact; then the grant is taken back.
    await status('Draft').click();
    await expect(status('Draft')).toHaveAttribute('aria-pressed', 'true');
    expect((await handouts(table))[0]).toMatchObject({ status: 'DRAFT', grantedTo: [mira] });
    await who.getByRole('checkbox', { name: 'Mira' }).click();
    await expect(who.getByRole('checkbox', { name: 'Mira' })).not.toBeChecked();
    expect((await handouts(table))[0]).toMatchObject({ grantedTo: [] });

    expect(problems).toEqual([]);
  });
});
