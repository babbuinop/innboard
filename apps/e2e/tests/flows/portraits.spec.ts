import type { Locator, Page } from '@playwright/test';
import { pngBytes, type Rgb } from '@innboard/test-utils';
import { expect, test, type TableServer } from '../fixtures.js';

/*
 * Character portraits (release 0.8) in real WebKit, at the LAN address and with the device's own cookie: the phone's
 * picker, header and Character tab, and the Idle screen of the tablet and the TV. A character with no portrait keeps
 * its initial. The pictures are fetched through the gated route, so a loaded <img> also proves the gate let it in.
 */

const ROLE_BY_PROJECT: Record<
  string,
  { deviceClass: 'PLAYER' | 'INTERACTIVE' | 'DISPLAY'; view: string }
> = {
  'iPhone (WebKit)': { deviceClass: 'PLAYER', view: 'player' },
  'iPad (WebKit)': { deviceClass: 'INTERACTIVE', view: 'interactive' },
  'Desktop Safari (WebKit)': { deviceClass: 'DISPLAY', view: 'display' },
};

const WARM: Rgb = [200, 120, 40];
const PICTURE = pngBytes(400, 300, () => WARM);

const idOf = (reply: { json: { data?: unknown } | null }) =>
  (reply.json!.data as { id: string }).id;

async function clear(table: TableServer): Promise<void> {
  await table.clearMaps();
  const characters = (await table.api('GET', `${table.scope}/characters`)).json?.data as {
    characters: Array<{ id: string }>;
  };
  for (const character of characters.characters)
    await table.api('DELETE', `${table.scope}/characters/${character.id}`);
}

test.beforeEach(async ({ table }, testInfo) => {
  test.skip(table.lanUrl === null, table.noLanReason ?? 'No LAN address.');
  await clear(table);
  void testInfo;
});
test.afterEach(async ({ table }) => clear(table));

async function twoCharacters(table: TableServer) {
  const mira = idOf(
    await table.api('POST', `${table.scope}/characters`, { json: { name: 'Mira' } }),
  );
  await table.api('POST', `${table.scope}/characters`, { json: { name: 'Bran' } });
  expect(
    (await table.api('PUT', `${table.scope}/characters/${mira}/portrait`, { bytes: PICTURE }))
      .status,
  ).toBe(204);
}

/** A picture that really loaded: the browser decoded 256 px, so the server's small square got through the gate. */
async function expectLoaded(picture: Locator) {
  await expect
    .poll(() => picture.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth))
    .toBe(256);
}

async function join(page: Page, table: TableServer, deviceClass: string): Promise<void> {
  await page.goto(`${table.lanUrl}/join`);
  const id = page.getByTestId('device-id');
  await expect(id).toHaveText(/^[A-HJ-NP-Z2-9]{4}$/);
  await table.assign((await id.textContent())!, deviceClass);
}

test('a phone shows the portrait in its picker, its header and its Character tab; no portrait keeps the initial @check-24', async ({
  page,
  table,
}, testInfo) => {
  test.skip(ROLE_BY_PROJECT[testInfo.project.name]?.deviceClass !== 'PLAYER', 'A phone only.');
  await twoCharacters(table);
  await join(page, table, 'PLAYER');

  const picker = page.getByTestId('character-picker');
  const mira = picker.getByRole('button', { name: 'Play Mira' });
  const bran = picker.getByRole('button', { name: 'Play Bran' });
  await expectLoaded(mira.getByTestId('character-portrait'));
  await expect(bran.getByTestId('character-portrait')).toHaveCount(0);
  await expect(bran).toContainText('B');

  await mira.click();
  await expectLoaded(page.getByTestId('phone-header').getByTestId('character-portrait'));
  await expectLoaded(page.getByTestId('character-frame').getByTestId('character-portrait'));
});

test('the Idle screen of the tablet and the TV shows the portrait beside the name of a free character @check-24', async ({
  page,
  table,
}, testInfo) => {
  const role = ROLE_BY_PROJECT[testInfo.project.name]!;
  test.skip(role.deviceClass === 'PLAYER', 'A screen only.');
  await twoCharacters(table);
  await join(page, table, role.deviceClass);

  const waiting = page.getByTestId('idle-waiting');
  const [first, second] = [
    waiting.getByRole('listitem').nth(0),
    waiting.getByRole('listitem').nth(1),
  ];
  await expect(first).toContainText('Mira');
  await expect(second).toContainText('Bran');
  await expectLoaded(first.getByTestId('character-portrait'));
  await expect(second.getByTestId('character-portrait')).toHaveCount(0);
});
