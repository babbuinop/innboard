import { devices, type ConsoleMessage, type Page } from '@playwright/test';
import { expect, test, type TableServer } from '../fixtures.js';

interface Handout {
  id: string;
  title: string;
  gmNotes: string;
  status: string;
  document: {
    heading: string;
    subtitle: string;
    sections: Array<{ label: string; text: string }>;
    quote: string;
  } | null;
}

/** The library as the server holds it, read the way the console does. */
async function library(table: TableServer): Promise<Handout[]> {
  return ((await table.api('GET', `${table.scope}/handouts`)).json?.data as { handouts: Handout[] })
    .handouts;
}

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

test.beforeEach(async ({ table }) => clear(table));
test.afterEach(async ({ table }) => clear(table));

async function openHandouts(page: Page, table: TableServer): Promise<void> {
  await page.goto(`${table.planningUrl}/gm/`);
  await page.getByTestId('nav-handouts').click();
}

test.describe('handouts in the GM console', () => {
  test('the GM writes a document handout in place, then edits it', async ({
    page,
    table,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== 'Desktop Safari (WebKit)',
      'The console runs on the GM’s computer.',
    );
    const problems = watchProblems(page);
    await openHandouts(page, table);
    await expect(page.getByTestId('handouts-empty')).toBeVisible();

    // Written, with markup that must stay text.
    await page.getByRole('button', { name: 'New document' }).click();
    const editor = page.getByTestId('handout-editor');
    await page.getByLabel('Title', { exact: true }).fill('Wanted <b>poster</b>');
    await page.getByLabel('Heading').fill('Wanted: the Grey Fox');
    await page.getByRole('button', { name: '+ Section' }).click();
    await page.getByLabel('Label of section 1').fill('Reward');
    await page.getByLabel('Text of section 1').fill('100 gold\nalive');
    await page.getByLabel('Your notes').fill('The reward is fake.');
    await page.getByRole('button', { name: 'Create' }).click();
    await expect(editor.getByRole('group', { name: 'Status' })).toBeVisible();
    await expect(editor.locator('b')).toHaveCount(0);
    const [made] = await library(table);
    expect(made).toMatchObject({
      title: 'Wanted <b>poster</b>',
      gmNotes: 'The reward is fake.',
      status: 'DRAFT',
      document: {
        heading: 'Wanted: the Grey Fox',
        sections: [{ label: 'Reward', text: '100 gold\nalive' }],
      },
    });

    // The editor stayed on it: Save edits the same handout instead of making a copy.
    await page.getByLabel('Title', { exact: true }).fill('Wanted poster');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();

    // A long heading goes on to the next line instead of being cut, at the size of a phone and of the TV.
    const heading = page.getByLabel('Heading');
    const oneLine = (await heading.boundingBox())!.height;
    await heading.fill(
      'Wanted: the Grey Fox, thief of every henhouse between the river and the hills',
    );
    for (const size of ['A phone', 'The TV']) {
      await page.getByRole('button', { name: size }).click();
      expect(
        await heading.evaluate((node) => node.scrollWidth <= node.clientWidth),
        `${size}: cut sideways`,
      ).toBe(true);
      expect(
        await heading.evaluate((node) => node.scrollHeight <= node.clientHeight),
        `${size}: cut below`,
      ).toBe(true);
    }
    await page.getByRole('button', { name: 'A phone' }).click();
    expect((await heading.boundingBox())!.height).toBeGreaterThan(oneLine);

    // Leaving unsaved text asks first.
    await page.getByRole('button', { name: 'All handouts' }).click();
    await page.getByRole('button', { name: 'Discard changes' }).click();
    await expect(page.getByTestId('handout-card')).toContainText('Wanted poster');

    // Opened again from the board, every field comes back; an empty title is refused, in words, next to it.
    await page.getByRole('button', { name: 'Open “Wanted poster”' }).click();
    await expect(page.getByLabel('Text of section 1')).toHaveValue('100 gold\nalive');
    await expect(page.getByLabel('Heading')).toHaveValue('Wanted: the Grey Fox');
    await page.getByLabel('Title', { exact: true }).fill('');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(editor.getByText('This field is required.')).toBeVisible();
    await expect(page.getByLabel('Title', { exact: true })).toHaveAttribute('aria-invalid', 'true');

    expect((await library(table)).map((h) => [h.id, h.title])).toEqual([
      [made!.id, 'Wanted poster'],
    ]);
    // WebKit logs the refused save, which this test provoked on purpose; nothing else may go wrong.
    expect(problems).toEqual([
      'console: Failed to load resource: the server responded with a status of 400 (Bad Request)',
    ]);
  });

  test('what the GM types in place reaches the granted phone exactly, without the notes', async ({
    page,
    browser,
    table,
  }, testInfo) => {
    test.skip(table.lanUrl === null, table.noLanReason ?? 'No LAN address.');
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
        json: {
          title: 'The ferryman',
          gmNotes: 'Marker-secret-before',
          document: { heading: 'Oswin', sections: [{ label: 'Seen', text: 'At the pier' }] },
        },
      }),
    );
    await table.api('PUT', `${table.scope}/handouts/${handout}/grants/${mira}`);

    const phoneContext = await browser.newContext({ ...devices['iPhone 15'] });
    try {
      const phone = await phoneContext.newPage();
      // Everything the phone is sent: every HTTP reply and every realtime frame.
      const received: Array<Promise<string>> = [];
      phone.on('response', (response) => received.push(response.text().catch(() => '')));
      phone.on('websocket', (socket) =>
        socket.on('framereceived', ({ payload }) =>
          received.push(Promise.resolve(String(payload))),
        ),
      );
      const phoneProblems = watchProblems(phone);
      await phone.goto(`${table.lanUrl}/join`);
      const id = phone.getByTestId('device-id');
      await expect(id).toHaveText(/^[A-HJ-NP-Z2-9]{4}$/);
      await table.assign((await id.textContent())!, 'PLAYER');
      await phone.getByRole('button', { name: 'Play Mira' }).click();
      await expect(phone.getByTestId('view-player')).toBeVisible();

      const problems = watchProblems(page);
      await openHandouts(page, table);
      await page.getByRole('button', { name: 'Open “The ferryman”' }).click();
      await page.getByLabel('Heading').fill('Oswin <b>takes</b> no coin');
      await page.getByLabel('Text of section 1').fill('At the old pier,\nafter dark');
      await page.getByLabel('Your notes').fill('Marker-secret-typed');
      // Publishing sends what was typed first, with no Save in between.
      const published = page
        .getByRole('group', { name: 'Status' })
        .getByRole('button', { name: 'Published' });
      await published.click();
      await expect(published).toHaveAttribute('aria-pressed', 'true');

      await expect(phone.getByTestId('handout-tile')).toHaveCount(1);
      await phone.getByTestId('handout-tile').click();
      const read = phone.getByTestId('handout-document');
      await expect(read.getByRole('heading', { level: 2 })).toHaveText(
        'Oswin <b>takes</b> no coin',
      );
      expect(await read.locator('section p').innerText()).toBe('At the old pier,\nafter dark');
      await expect(read.locator('b')).toHaveCount(0);

      const everything = (await Promise.all(received)).join('\n');
      expect(everything, 'the search sees what the phone was sent').toContain('after dark');
      expect(everything).not.toContain('Marker-secret');
      expect(await phone.content()).not.toContain('Marker-secret');
      expect((await library(table))[0]).toMatchObject({ gmNotes: 'Marker-secret-typed' });

      expect(problems).toEqual([]);
      expect(phoneProblems).toEqual([]);
    } finally {
      await phoneContext.close();
    }
  });
});
