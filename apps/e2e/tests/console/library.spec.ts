import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildDemoCampaign } from '@innboard/test-utils';
import { expect, test, type TableServer } from '../fixtures.js';

/*
 * The console's campaign library (release 0.6, ticket 02, ADR-030), in Safari's engine: going back to the library,
 * Start session disabled with no campaign open, creating and opening a campaign, and switching back.
 *
 * The server is shared by every spec of the run, so this one ends where it began: the fixture's campaign open and
 * the session running.
 */

const FIXTURE_CAMPAIGN = 'E2E campaign';

async function restore(table: TableServer) {
  const library = (await table.api('GET', '/api/v1/campaigns')).json?.data as Array<{
    id: string;
    name: string;
  }>;
  const fixture = library.find((entry) => entry.name === FIXTURE_CAMPAIGN)!;
  await table.api('POST', `/api/v1/campaigns/${fixture.id}/open`);
  if (table.lanUrl !== null) await table.startSession();
}

test.describe('the campaign library', () => {
  // Playwright insists the first argument is a destructuring pattern, even when no fixture is wanted.
  // eslint-disable-next-line no-empty-pattern
  test.beforeEach(({}, testInfo) => {
    // The console is one window on the GM's computer: one browser is enough to prove it works in Safari's engine.
    test.skip(
      testInfo.project.name !== 'Desktop Safari (WebKit)',
      'The console is checked once, on the desktop.',
    );
  });

  test.afterEach(async ({ table }) => {
    await restore(table);
  });

  test('describes the open campaign from its header, and shows it under the name in the library', async ({
    page,
    table,
  }) => {
    await table.stopSession();
    await page.goto(`${table.planningUrl}/gm/`);
    // The console lands on the Campaign manager; these steps are on the campaign's own page.
    await page.getByTestId('nav-campaign').click();

    await page.getByTestId('campaign-describe').click();
    await page.getByLabel('Short description').fill('A tale told by the fixture');
    await page.getByTestId('campaign-describe-form').getByRole('button', { name: 'Save' }).click();
    await expect(page.getByTestId('campaign-description')).toHaveText('A tale told by the fixture');

    await page.getByTestId('campaign-close').click();
    const entry = page.getByTestId('campaign-library').locator('li', { hasText: FIXTURE_CAMPAIGN });
    await expect(entry.getByTestId('campaign-description')).toHaveText(
      'A tale told by the fixture',
    );

    // End where it began: the fixture campaign open, with no description.
    await restore(table);
    const library = (await table.api('GET', '/api/v1/campaigns')).json?.data as Array<{
      id: string;
      name: string;
    }>;
    const fixture = library.find((one) => one.name === FIXTURE_CAMPAIGN)!;
    await table.api('PUT', `/api/v1/campaigns/${fixture.id}/description`, {
      json: { description: null },
    });
  });

  test('archives a closed campaign into a collapsed Archived list, and unarchives it', async ({
    page,
    table,
  }) => {
    await table.stopSession();
    const made = await table.api('POST', '/api/v1/campaigns', { json: { name: 'Archive me' } });
    const id = (made.json?.data as { id: string }).id;
    await page.goto(`${table.planningUrl}/gm/`);
    // The console lands on the Campaign manager; these steps are on the campaign's own page.
    await page.getByTestId('nav-campaign').click();
    await page.getByTestId('campaign-close').click();

    const row = page.getByTestId('campaign-library').getByTestId(`campaign-${id}`);
    await row.getByRole('button', { name: 'Archive' }).click();
    // Out of the everyday list, and the Archived list starts collapsed.
    await expect(row).toHaveCount(0);
    const toggle = page.getByTestId('campaign-archived-toggle');
    await expect(toggle).toHaveText('Archived (1)');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');

    // Open, its only action is Unarchive, as tall as any touch target.
    await toggle.click();
    await expect(row.getByRole('button')).toHaveCount(1);
    expect(
      (await row.getByRole('button', { name: 'Unarchive' }).boundingBox())!.height,
    ).toBeGreaterThanOrEqual(44);

    await row.getByRole('button', { name: 'Unarchive' }).click();
    await expect(page.getByTestId('campaign-archived')).toHaveCount(0);
    await expect(row.getByRole('button', { name: 'Archive' })).toBeVisible();

    // End where it began.
    await table.api('POST', `/api/v1/campaigns/${id}/forget`);
  });

  test('goes back to the library, refuses a session with no campaign, and creates, opens and switches', async ({
    page,
    table,
  }) => {
    await table.stopSession();
    await page.goto(`${table.planningUrl}/gm/`);
    // The console lands on the Campaign manager; these steps are on the campaign's own page.
    await page.getByTestId('nav-campaign').click();

    // The header names the open campaign.
    await expect(page.getByTestId('open-campaign')).toContainText(FIXTURE_CAMPAIGN);
    await expect(page.getByTestId('nav-maps')).toBeVisible();

    // Close it, back to the library: no campaign open, no studio, and no session.
    await page.getByTestId('campaign-close').click();
    const library = page.getByTestId('campaign-library');
    await expect(library.getByRole('heading', { name: 'Campaign library' })).toBeVisible();
    await expect(page.getByTestId('nav-maps')).toHaveCount(0);
    await expect(page.getByTestId('session-start')).toBeDisabled();
    await expect(page.getByTestId('session-needs-campaign')).toHaveText(
      'Open a campaign to start a session.',
    );

    // A new campaign, by name: it opens at once, empty.
    await library.getByLabel('Campaign name').fill('Second campaign');
    await library.getByRole('button', { name: 'Create and open' }).click();
    await expect(page.getByTestId('open-campaign')).toContainText('Second campaign');
    await expect(page.getByTestId('session-start')).toBeEnabled();

    // And back to the first one, from the library.
    await page.getByTestId('campaign-close').click();
    await library
      .getByRole('listitem')
      .filter({ hasText: FIXTURE_CAMPAIGN })
      .getByRole('button', { name: 'Open' })
      .click();
    await expect(page.getByTestId('open-campaign')).toContainText(FIXTURE_CAMPAIGN);
  });

  test('reaches every page through the rail, whose labels open over the page and close on a choice or a tap outside', async ({
    page,
    table,
  }) => {
    await table.stopSession();
    await page.goto(`${table.planningUrl}/gm/`);
    // The console lands on the Campaign manager; these steps are on the campaign's own page.
    await page.getByTestId('nav-campaign').click();
    await expect(page.getByTestId('open-campaign')).toContainText(FIXTURE_CAMPAIGN);

    const rail = page.getByRole('navigation', { name: 'Console' });
    const topBar = page.getByTestId('console-topbar');
    for (const [name, heading] of [
      ['Library', 'Campaign library'],
      ['Maps', 'Maps'],
      ['Characters and tokens', 'Characters and tokens'],
      ['Handouts', 'Handouts'],
      ['Settings', 'Settings'],
      ['Campaign', FIXTURE_CAMPAIGN],
    ] as const) {
      await rail.getByRole('button', { name, exact: true }).click();
      await expect(page.getByRole('heading', { name: heading, level: 1 })).toBeVisible();
      await expect(topBar.getByRole('button', { name: 'Start session' })).toBeEnabled();
    }

    // Closed, the rail is 64 px wide and every item is at least 48 px each way.
    expect((await rail.boundingBox())!.width).toBe(64);
    for (const button of await rail.getByRole('button').all()) {
      const box = (await button.boundingBox())!;
      expect(box.width).toBeGreaterThanOrEqual(48);
      expect(box.height).toBeGreaterThanOrEqual(48);
    }

    // Open, the labels lie over the page, which does not move.
    const pageBefore = await page.getByRole('main').boundingBox();
    await rail.getByRole('button', { name: 'Menu' }).click();
    await expect(rail.getByText('Characters and tokens')).toBeVisible();
    expect((await rail.boundingBox())!.width).toBe(256);
    expect(await page.getByRole('main').boundingBox()).toEqual(pageBefore);

    // A tap outside, here on the top bar under the veil, closes them and starts nothing.
    const start = (await topBar.getByRole('button', { name: 'Start session' }).boundingBox())!;
    await page.mouse.click(start.x + start.width / 2, start.y + start.height / 2);
    await expect(rail.getByText('Characters and tokens')).toHaveCount(0);
    await expect(topBar.getByRole('button', { name: 'Start session' })).toBeVisible();

    await rail.getByRole('button', { name: 'Menu' }).click();
    await rail.getByRole('button', { name: 'Maps', exact: true }).click();
    await expect(rail.getByText('Characters and tokens')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Maps', level: 1 })).toBeVisible();
  });

  test('switches to the demo campaign and back, each with its own content', async ({
    page,
    table,
  }) => {
    await table.stopSession();
    // The demo campaign is built through the HTTP API, as the GM's own computer, and opens as it is made.
    const known = (await table.api('GET', '/api/v1/campaigns')).json?.data as Array<{
      name: string;
    }>;
    if (!known.some((entry) => entry.name === 'Demo campaign'))
      await buildDemoCampaign(table.planningUrl, null);
    await page.goto(`${table.planningUrl}/gm/`);
    // The console lands on the Campaign manager; these steps are on the campaign's own page.
    await page.getByTestId('nav-campaign').click();
    await expect(page.getByTestId('open-campaign')).toContainText('Demo campaign');

    const studio = page.getByRole('group', { name: 'Studio' });
    await studio.getByTestId('nav-maps').click();
    await expect(page.getByRole('button', { name: 'Entrance hall' })).toBeVisible();
    // The gallery says what each map of the demo has and what it still misses.
    await expect(page.getByRole('region', { name: 'The Sunken Archive' })).toBeVisible();
    const badges = (name: string) =>
      page.getByRole('listitem').filter({ hasText: name }).getByTestId('map-badge');
    await expect(badges('Entrance hall')).toHaveText([
      'On the table',
      'Picture',
      '2 rooms',
      '3 tokens',
      'Calibrate the grid',
    ]);
    await expect(badges('Reading room')).toHaveText(['Drawn', '3 rooms', '3 tokens']);
    await expect(badges('The drowned gallery')).toHaveText(['Drawn', '3 rooms']);
    await page.getByTestId('nav-campaign').click();

    // Back to the first campaign: nothing of the demo's maps is there.
    await page.getByTestId('campaign-close').click();
    await page
      .getByTestId('campaign-library')
      .getByRole('listitem')
      .filter({ hasText: FIXTURE_CAMPAIGN })
      .getByRole('button', { name: 'Open' })
      .click();
    await expect(page.getByTestId('open-campaign')).toContainText(FIXTURE_CAMPAIGN);
    await studio.getByTestId('nav-maps').click();
    await expect(page.getByRole('heading', { name: 'Maps', level: 1 })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Entrance hall' })).toHaveCount(0);
  });

  // Last in the file: its copy is also called "Demo campaign", which the test above builds for itself.
  test('offers the demo in the library until it is tried, then in Settings @check-1', async ({
    page,
    table,
  }) => {
    execFileSync(process.execPath, ['--import', 'tsx', 'scripts/demo-exports.mts', table.demoDir], {
      cwd: fileURLToPath(new URL('../../../../', import.meta.url)),
    });
    await table.stopSession();
    await page.goto(`${table.planningUrl}/gm/`);
    await page.getByTestId('nav-campaign').click();
    await page.getByTestId('campaign-close').click();

    await page.getByTestId('campaign-library').getByTestId('try-demo').click();
    // The first try starts Merlin's tour on the library, where the copy is the open campaign.
    await page.getByTestId('tour-skip').click();
    await page.getByTestId('nav-library').click();
    await expect(page.locator('[data-tour="library-open"]')).toContainText('Demo campaign');
    await expect(page.getByTestId('campaign-open-now')).toBeVisible();
    await expect(page.getByTestId('try-demo')).toHaveCount(0);

    await page.getByTestId('nav-settings').click();
    await page.getByTestId('try-demo').click();
    await expect(page.getByTestId('open-campaign')).toContainText(/Demo campaign \d/);
  });
});
