import type { ConsoleMessage, Locator, Page, WebSocketRoute } from '@playwright/test';
import { pngBytes, type Rgb } from '@innboard/test-utils';
import { expect, test, type TableServer } from '../fixtures.js';

/*
 * The phone of release 0.7.1 (DESIGN_SYSTEM §9.6.1): a header with the character, a Character / Map segmented
 * control, handouts as tiles, and a change of character that always asks first. The iPhone SE 2 is the smallest
 * phone the GM's players use.
 */

const VIEWPORT = { width: 375, height: 667 };
test.use({ viewport: VIEWPORT });

const SKY: Rgb = [10, 90, 200];
const PICTURE = pngBytes(420, 280, () => SKY);
const MIN_TARGET = 44;

const idOf = (reply: { json: { data?: unknown } | null }) =>
  (reply.json!.data as { id: string }).id;

function watchProblems(page: Page): string[] {
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));
  page.on('console', (message: ConsoleMessage) => {
    if (message.type() === 'error') problems.push(`console: ${message.text()}`);
  });
  return problems;
}

async function clear(table: TableServer): Promise<void> {
  const library = (await table.api('GET', `${table.scope}/handouts`)).json?.data as {
    handouts: Array<{ id: string }>;
  };
  for (const handout of library.handouts)
    await table.api('DELETE', `${table.scope}/handouts/${handout.id}`);
  const characters = (await table.api('GET', `${table.scope}/characters`)).json?.data as {
    characters: Array<{ id: string }>;
  };
  for (const character of characters.characters)
    await table.api('DELETE', `${table.scope}/characters/${character.id}`);
  await table.clearMaps();
}

test.beforeEach(async ({ table }, testInfo) => {
  test.skip(testInfo.project.name !== 'iPhone (WebKit)', 'A player’s phone only.');
  test.skip(table.lanUrl === null, table.noLanReason ?? 'No LAN address.');
  await clear(table);
});
test.afterEach(async ({ table }) => clear(table));

async function createCharacter(table: TableServer, name: string): Promise<string> {
  return idOf(await table.api('POST', `${table.scope}/characters`, { json: { name } }));
}

async function putAMapOnTheTable(table: TableServer) {
  const dungeon = await table.api('POST', `${table.scope}/dungeons`, {
    json: { name: 'The Keep' },
  });
  const query = new URLSearchParams({
    name: 'Vault of the lich',
    caption: 'The cellar',
    dungeonId: idOf(dungeon),
  });
  expect((await table.api('POST', `${table.scope}/maps?${query}`, { bytes: PICTURE })).status).toBe(
    201,
  );
}

async function createDocument(table: TableServer, title: string, heading: string) {
  return idOf(
    await table.api('POST', `${table.scope}/handouts`, {
      json: { title, gmNotes: 'only-the-gm-reads-this', document: { heading } },
    }),
  );
}

async function createPicture(table: TableServer, title: string) {
  const created = await table.api(
    'POST',
    `${table.scope}/handouts/image?${new URLSearchParams({ title })}`,
    { bytes: PICTURE },
  );
  expect(created.status).toBe(201);
  return idOf(created);
}

const grant = (table: TableServer, handout: string, character: string) =>
  table.api('PUT', `${table.scope}/handouts/${handout}/grants/${character}`);
const publish = (table: TableServer, handout: string) =>
  table.api('POST', `${table.scope}/handouts/${handout}/publish`);

async function joinAs(page: Page, table: TableServer, name: string) {
  await page.goto(`${table.lanUrl}/join`);
  const id = page.getByTestId('device-id');
  await expect(id).toHaveText(/^[A-HJ-NP-Z2-9]{4}$/);
  await table.assign((await id.textContent())!, 'PLAYER');
  await page.getByRole('button', { name: `Play ${name}` }).click();
  await expect(page.getByTestId('phone-header')).toContainText(name);
}

async function expectTouchTarget(control: Locator, name: string) {
  await expect(control, `${name} is visible`).toBeVisible();
  // Polled: a sheet is measured once it has settled.
  await expect(async () => {
    const box = (await control.boundingBox())!;
    expect(box.height, `${name} is at least ${MIN_TARGET} px tall`).toBeGreaterThanOrEqual(
      MIN_TARGET,
    );
    expect(box.width, `${name} is at least ${MIN_TARGET} px wide`).toBeGreaterThanOrEqual(
      MIN_TARGET,
    );
    expect(box.x, `${name} is inside the screen (left)`).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width, `${name} is inside the screen (right)`).toBeLessThanOrEqual(
      VIEWPORT.width,
    );
  }).toPass();
}

/**
 * Lets a test make the phone miss what the server says for a moment, as a phone that was asleep does: while
 * holding, only the newest snapshot is kept, and releasing delivers it. Snapshots are whole, so this is legal.
 */
async function interceptSnapshots(page: Page) {
  let holding = false;
  let held: string | null = null;
  let socket: WebSocketRoute | null = null;
  await page.routeWebSocket(/\/socket\.io\//, (route) => {
    const server = route.connectToServer();
    socket = route;
    server.onMessage((message) => {
      // `42[...]` is a Socket.IO event; everything else (the handshake, pings) must keep flowing.
      if (holding && typeof message === 'string' && message.startsWith('42')) held = message;
      else route.send(message);
    });
  });
  return {
    hold: () => void (holding = true),
    held: () => held ?? '',
    release: () => {
      holding = false;
      if (held !== null) socket!.send(held);
      held = null;
    },
  };
}

test('the phone opens on the Character tab with the tiles, and the Map tab shows the map', async ({
  page,
  table,
}) => {
  const problems = watchProblems(page);
  await putAMapOnTheTable(table);
  const mira = await createCharacter(table, 'Mira');
  const bran = await createCharacter(table, 'Bran');
  const letter = await createDocument(table, 'The ferryman', 'Oswin takes no coin');
  const plan = await createPicture(table, 'The garrison');
  const other = await createDocument(table, 'For Bran alone', 'Not for Mira');
  for (const handout of [letter, plan]) {
    await grant(table, handout, mira);
    await publish(table, handout);
  }
  await grant(table, other, bran);
  await publish(table, other);

  await joinAs(page, table, 'Mira');

  const characterTab = page.getByRole('tab', { name: 'Character' });
  const mapTab = page.getByRole('tab', { name: 'Map' });
  await expect(characterTab).toHaveAttribute('aria-selected', 'true');
  await expectTouchTarget(characterTab, 'the Character tab');
  await expectTouchTarget(mapTab, 'the Map tab');
  await expectTouchTarget(page.getByTestId('phone-header'), 'the header');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Mira');
  await expect(page.getByTestId('map-host')).toBeHidden();

  // The tiles, two columns: the document shows its heading, the picture itself.
  const tiles = page.getByTestId('handout-tile');
  await expect(tiles).toHaveCount(2);
  await expect(tiles.first()).toContainText('Oswin takes no coin');
  const [first, second] = [
    (await tiles.nth(0).boundingBox())!,
    (await tiles.nth(1).boundingBox())!,
  ];
  expect(second.y, 'the two tiles share a row').toBe(first.y);
  expect(second.x).toBeGreaterThanOrEqual(first.x + first.width);
  const picture = tiles.nth(1).locator('img');
  await expect
    .poll(() => picture.evaluate((img) => (img as HTMLImageElement).naturalWidth))
    .toBe(420);
  // What she already held is not new.
  await expect(page.getByTestId('handout-new')).toHaveCount(0);
  // Nothing of another character's handouts, nor of the GM's notes.
  expect(await page.content()).not.toContain('For Bran alone');
  expect(await page.content()).not.toContain('only-the-gm-reads-this');

  // A tile opens the handout full screen, with a large Close.
  await tiles.first().click();
  const reading = page.getByTestId('handout-reading');
  await expect(reading).toContainText('Oswin takes no coin');
  const close = page.getByTestId('handout-close');
  await expect(close).toHaveText('Close');
  await expectTouchTarget(close, 'Close');
  await close.click();
  await expect(reading).toHaveCount(0);
  await tiles.nth(1).click();
  await expect(reading.getByRole('img', { name: 'The garrison' })).toBeVisible();
  await expect(reading.getByRole('button', { name: 'Zoom in' })).toBeVisible();
  await close.click();

  await mapTab.click();
  await expect(mapTab).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('map-host')).toBeVisible();
  await expect(page.getByTestId('map-host')).toHaveAttribute('data-map-state', 'ready');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('The cellar');
  await expect(tiles).toHaveCount(0);
  await characterTab.click();
  await expect(tiles).toHaveCount(2);

  expect(problems).toEqual([]);
});

test('a handout that arrives on the Map tab is announced there, not opened: Later keeps it unread', async ({
  page,
  table,
}) => {
  const problems = watchProblems(page);
  await putAMapOnTheTable(table);
  const mira = await createCharacter(table, 'Mira');
  const title = 'The keeper’s seal, pressed with a lantern and three waves over the lower stacks';
  const seal = await createDocument(table, title, 'Wax');
  await grant(table, seal, mira);
  await joinAs(page, table, 'Mira');
  await page.getByRole('tab', { name: 'Map' }).click();
  const map = page.getByTestId('map-host');
  await expect(map).toHaveAttribute('data-map-state', 'ready');
  const height = async () => (await map.boundingBox())!.height;
  const whole = await height();

  await publish(table, seal);
  const banner = page.getByTestId('handout-banner');
  await expect(banner).toContainText(`New handout: ${title}`);
  await expect(page.getByTestId('handout-reading')).toHaveCount(0);
  await expect(page.getByRole('tab', { name: 'Map' })).toHaveAttribute('aria-selected', 'true');
  const read = banner.getByRole('button', { name: 'Read' });
  const later = banner.getByRole('button', { name: 'Later' });
  await expectTouchTarget(read, 'Read');
  await expectTouchTarget(later, 'Later');
  // Under the tabs, and above the map, which gives it the room and takes it back.
  const tabs = (await page.getByRole('tablist').boundingBox())!;
  const box = (await banner.boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(tabs.y + tabs.height);
  await expect.poll(height).toBeLessThan(whole);
  expect((await map.boundingBox())!.y).toBeGreaterThanOrEqual(box.y + box.height);

  await later.click();
  await expect(banner).toHaveCount(0);
  await expect.poll(height).toBe(whole);
  await expect(page.getByTestId('unread-count')).toContainText('1');
  await page.getByRole('tab', { name: /Character/ }).click();
  await expect(banner).toHaveCount(0);
  await expect(page.getByTestId('handout-new')).toHaveCount(1);

  expect(problems).toEqual([]);
});

test('the banner names the newest of several, and reading takes them off the count one by one', async ({
  page,
  table,
}) => {
  const problems = watchProblems(page);
  const mira = await createCharacter(table, 'Mira');
  const letter = await createDocument(table, 'The ferryman', 'Oswin');
  const seal = await createDocument(table, 'The seal', 'Wax');
  await grant(table, letter, mira);
  await grant(table, seal, mira);
  const snapshots = await interceptSnapshots(page);
  await joinAs(page, table, 'Mira');
  await expect(page.getByTestId('handout-tile')).toHaveCount(0);

  // Two arrive at once.
  snapshots.hold();
  await publish(table, letter);
  await publish(table, seal);
  await expect.poll(() => snapshots.held().includes('The seal')).toBe(true);
  snapshots.release();
  const banner = page.getByTestId('handout-banner');
  await expect(banner).toContainText('2 new handouts, the newest: The seal');
  await expect(page.getByTestId('handout-reading')).toHaveCount(0);
  const characterTab = page.getByRole('tab', { name: /Character/ });
  await expect(characterTab).toHaveAccessibleName('Character 2 unread');
  await expect(page.getByTestId('handout-new')).toHaveCount(2);

  await banner.getByRole('button', { name: 'Read' }).click();
  await expect(page.getByTestId('handout-reading')).toContainText('Wax');
  await page.getByTestId('handout-close').click();
  await expect(banner).toHaveCount(0);
  await expect(characterTab).toHaveAccessibleName('Character 1 unread');
  const unread = page.getByTestId('handout-tile').filter({ has: page.getByTestId('handout-new') });
  await expect(unread).toContainText('The ferryman');

  await unread.click();
  await page.getByTestId('handout-close').click();
  await expect(page.getByTestId('handout-new')).toHaveCount(0);
  await expect(page.getByTestId('unread-count')).toHaveCount(0);
  await expect(characterTab).toHaveAccessibleName('Character');

  expect(problems).toEqual([]);
});

test('changing character asks first, and only a yes frees the hold', async ({ page, table }) => {
  const problems = watchProblems(page);
  await createCharacter(table, 'Mira');
  await joinAs(page, table, 'Mira');
  const held = async () =>
    (
      (await table.api('GET', `${table.scope}/characters`)).json?.data as {
        characters: Array<{ heldBy: unknown }>;
      }
    ).characters.map((character) => character.heldBy !== null);
  await expect.poll(held).toEqual([true]);

  const header = page.getByTestId('phone-header');
  await header.click();
  const change = page.getByRole('button', { name: 'Change character…' });
  const cancel = page.getByRole('button', { name: 'Cancel' });
  await expectTouchTarget(change, 'Change character…');
  await expectTouchTarget(cancel, 'Cancel');
  // The phone follows its system as it changes, and the sheet's Theme row steps the choice; the sheet stays open.
  const html = page.locator('html');
  const theme = page.getByRole('button', { name: /^Theme:/ });
  await expectTouchTarget(theme, 'Theme');
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(html).toHaveAttribute('data-theme', 'light');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(html).not.toHaveAttribute('data-theme');
  await theme.click();
  await theme.click();
  await expect(theme).toHaveText('Theme: Light');
  await expect(html).toHaveAttribute('data-theme', 'light');
  await theme.click();
  await expect(theme).toHaveText('Theme: Like the system');
  await expect(html).not.toHaveAttribute('data-theme');
  const sheet = (await page.getByTestId('character-menu').boundingBox())!;
  expect(Math.round(sheet.y + sheet.height), 'the sheet sits at the bottom').toBe(VIEWPORT.height);
  await cancel.click();
  await expect(change).toHaveCount(0);

  await header.click();
  await change.click();
  const question = page.getByTestId('character-confirm');
  await expect(question).toContainText('Stop playing Mira?');
  await expect(question).toContainText('stays on the map');
  const keep = question.getByRole('button', { name: 'Keep playing Mira' });
  const yes = question.getByRole('button', { name: 'Change character' });
  await expectTouchTarget(keep, 'Keep playing Mira');
  await expectTouchTarget(yes, 'Change character');
  await keep.click();
  await expect(question).toHaveCount(0);
  await expect(header).toContainText('Mira');
  expect(await held()).toEqual([true]);

  await header.click();
  await change.click();
  await yes.click();
  await expect(page.getByTestId('character-picker')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Play Mira' })).toBeEnabled();
  await expect.poll(held).toEqual([false]);

  expect(problems).toEqual([]);
});
