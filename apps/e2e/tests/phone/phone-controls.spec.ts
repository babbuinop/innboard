import type { Locator, Page } from '@playwright/test';
import { decodePng, pngBytes, type Rgb } from '@innboard/test-utils';
import { expect, test, type TableServer } from '../fixtures.js';

// The iPhone SE 2 is the smallest phone the GM's players use: the controls must fit on it.
const VIEWPORT = { width: 375, height: 667 };
test.use({ viewport: VIEWPORT });

const SKY: Rgb = [10, 90, 200];
const WIDTH = 420;
const HEIGHT = 280;
/** A new map's grid: squares of 70 map pixels, from its top left corner. */
const CELL = 70;
const MAP = pngBytes(WIDTH, HEIGHT, () => SKY);
const MIN_TARGET = 44;
/** `--primary`, the brass (tokens.css). */
const ACCENT: Rgb = [0xd4, 0xa8, 0x53];

const idOf = (reply: { json: { data?: unknown } | null }) =>
  (reply.json!.data as { id: string }).id;

/** Characters and their token definitions belong to the installation: each test starts without any. */
async function clear(table: TableServer) {
  const characters = (await table.api('GET', `${table.scope}/characters`)).json?.data as {
    characters: Array<{ id: string }>;
  };
  for (const character of characters.characters)
    await table.api('DELETE', `${table.scope}/characters/${character.id}`);
  await table.clearMaps();
}

/** A map on the table and the character Mira, with a token on `square` when one is given. */
async function putAMapOnTheTable(table: TableServer, square?: readonly [number, number]) {
  const dungeon = await table.api('POST', `${table.scope}/dungeons`, {
    json: { name: 'The Keep' },
  });
  const query = new URLSearchParams({ name: 'Vault of the lich', dungeonId: idOf(dungeon) });
  const map = await table.api('POST', `${table.scope}/maps?${query}`, { bytes: MAP });
  expect(map.status).toBe(201);
  const mira = await table.api('POST', `${table.scope}/characters`, { json: { name: 'Mira' } });
  expect(mira.status).toBe(201);
  if (!square) return;
  const { definitions } = (await table.api('GET', `${table.scope}/token-definitions`)).json!
    .data as { definitions: Array<{ id: string; characterId: string | null }> };
  const definition = definitions.find((candidate) => candidate.characterId === idOf(mira))!;
  const placed = await table.api('POST', `${table.scope}/maps/${idOf(map)}/tokens`, {
    json: { definitionId: definition.id, column: square[0], row: square[1], hidden: false },
  });
  expect(placed.status).toBe(201);
}

async function joinAsPhone(page: Page, table: TableServer) {
  await page.goto(`${table.lanUrl}/join`);
  const id = page.getByTestId('device-id');
  await expect(id).toHaveText(/^[A-HJ-NP-Z2-9]{4}$/);
  await table.assign((await id.textContent())!, 'PLAYER');
  await expect(page.getByTestId('character-picker')).toBeVisible();
  await page.getByRole('button', { name: 'Play Mira' }).click();
  await page.getByRole('tab', { name: 'Map' }).click();
  await expect(page.getByTestId('map-host')).toHaveAttribute('data-map-state', 'ready');
}

/** Where the view has put the map: a map point is at `point * zoom + pan` on its canvas. */
async function viewOf(page: Page) {
  const host = page.getByTestId('map-host');
  const viewport = JSON.parse((await host.getAttribute('data-viewport'))!) as {
    zoom: number;
    panX: number;
    panY: number;
  };
  return { ...viewport, ...(await host.boundingBox())! };
}

/** The view that shows the whole map, with 8 px around it. */
function expectWholeMap(view: Awaited<ReturnType<typeof viewOf>>) {
  const zoom = Math.min((view.width - 16) / WIDTH, (view.height - 16) / HEIGHT);
  expect(view.zoom, 'the zoom of the whole map').toBeCloseTo(zoom, 2);
  expect(view.panX, 'centred across').toBeCloseTo((view.width - WIDTH * zoom) / 2, 0);
  expect(view.panY, 'centred down').toBeCloseTo((view.height - HEIGHT * zoom) / 2, 0);
}

async function boxOf(control: Locator, name: string) {
  await expect(control, `${name} is visible`).toBeVisible();
  return (await control.boundingBox())!;
}

test.describe('the phone’s controls', () => {
  test.beforeEach(async ({ table }, testInfo) => {
    test.skip(testInfo.project.name !== 'iPhone (WebKit)', 'A player’s phone only.');
    test.skip(table.lanUrl === null, table.noLanReason ?? 'No LAN address.');
    await clear(table);
  });
  test.afterEach(async ({ table }) => clear(table));

  test('the header, the tabs, "Find me" and "Whole map" are whole, big enough and apart', async ({
    page,
    table,
  }) => {
    await putAMapOnTheTable(table, [4, 2]);
    await joinAsPhone(page, table);

    const controls = [
      ['the header', page.getByTestId('phone-header')],
      ['the Character tab', page.getByRole('tab', { name: 'Character' })],
      ['the Map tab', page.getByRole('tab', { name: 'Map' })],
      ['"Find me"', page.getByRole('button', { name: 'Find me' })],
      ['"Whole map"', page.getByRole('button', { name: 'Whole map' })],
    ] as const;
    const boxes = [];
    for (const [name, control] of controls) {
      const box = await boxOf(control, name);
      expect(box.width, `${name} is at least ${MIN_TARGET} px wide`).toBeGreaterThanOrEqual(
        MIN_TARGET,
      );
      expect(box.height, `${name} is at least ${MIN_TARGET} px tall`).toBeGreaterThanOrEqual(
        MIN_TARGET,
      );
      expect(box.x, `${name} is inside the screen (left)`).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width, `${name} is inside the screen (right)`).toBeLessThanOrEqual(
        VIEWPORT.width,
      );
      expect(box.y + box.height, `${name} is inside the screen (bottom)`).toBeLessThanOrEqual(
        VIEWPORT.height,
      );
      boxes.push({ name, control, box });
    }

    for (const [index, a] of boxes.entries()) {
      for (const b of boxes.slice(index + 1)) {
        const apart =
          a.box.x + a.box.width <= b.box.x ||
          b.box.x + b.box.width <= a.box.x ||
          a.box.y + a.box.height <= b.box.y ||
          b.box.y + b.box.height <= a.box.y;
        expect(
          apart,
          `${a.name} (${JSON.stringify(a.box)}) overlaps ${b.name} (${JSON.stringify(b.box)})`,
        ).toBe(true);
      }
    }

    // Whichever one is on top where a finger lands, it is the one the finger meant.
    for (const { name, control, box } of boxes) {
      const hit = await page.evaluate(
        ({ x, y }) => document.elementFromPoint(x, y)?.closest('button')?.textContent ?? null,
        { x: box.x + box.width / 2, y: box.y + box.height / 2 },
      );
      expect(hit, `the centre of ${name} lands on ${name} itself`).toBe(
        await control.textContent(),
      );
    }
  });

  test('"Find me" centres on the phone’s own token, and "Whole map" shows it all again', async ({
    page,
    table,
  }) => {
    const [column, row] = [4, 2] as const;
    await putAMapOnTheTable(table, [column, row]);
    await joinAsPhone(page, table);
    await expect(page.getByTestId('map-host')).toHaveAttribute('data-token-count', '1');
    await expect(async () => expectWholeMap(await viewOf(page))).toPass();
    const whole = await viewOf(page);

    await page.getByRole('button', { name: 'Find me' }).click();
    await expect(async () => {
      const view = await viewOf(page);
      expect(view.zoom, 'closer than the whole map').toBeGreaterThan(whole.zoom * 1.5);
      const token = {
        x: (column + 0.5) * CELL * view.zoom + view.panX,
        y: (row + 0.5) * CELL * view.zoom + view.panY,
      };
      expect(token.x, 'the token is in the middle across').toBeCloseTo(view.width / 2, 0);
      expect(token.y, 'the token is in the middle down').toBeCloseTo(view.height / 2, 0);
    }).toPass();

    // Its ring is the accent colour: sampled on the rim, to the right of the token in the middle of the view.
    await expect(async () => {
      const view = await viewOf(page);
      const png = decodePng(await page.getByTestId('map-host').screenshot());
      const scale = png.width / view.width;
      const rim = png.rgb(
        Math.round((view.width / 2 + 0.42 * CELL * view.zoom) * scale),
        Math.round((view.height / 2) * scale),
      );
      for (const [channel, wanted] of ACCENT.entries())
        expect(Math.abs(rim[channel]! - wanted), `the ring, drawn ${rim}`).toBeLessThanOrEqual(14);
    }).toPass();

    await page.getByRole('button', { name: 'Whole map' }).click();
    await expect(async () => expectWholeMap(await viewOf(page))).toPass();
  });

  test('"Find me" says why it cannot when the character has no token on the map', async ({
    page,
    table,
  }) => {
    await putAMapOnTheTable(table);
    await joinAsPhone(page, table);
    const findMe = page.getByRole('button', { name: 'Find me' });
    await expect(findMe).toBeDisabled();
    await expect(findMe).toHaveAccessibleDescription('Not on this map');
    await expect(page.getByText('Not on this map')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Whole map' })).toBeEnabled();
  });

  test('says "Reconnecting…" across the top, over an open handout too', async ({ page, table }) => {
    await putAMapOnTheTable(table);
    await joinAsPhone(page, table);
    const bar = page.getByTestId('connection-status');
    await expect(bar).toHaveCount(0);
    // The sheet behind the header covers the page: the bar has to be over that as well.
    await page.getByTestId('phone-header').click();
    await expect(page.getByTestId('character-menu')).toBeVisible();

    await table.stopSession();
    try {
      await expect(bar).toHaveText('Reconnecting…');
      const box = (await bar.boundingBox())!;
      expect([box.x, box.y, box.width], 'across the top').toEqual([0, 0, VIEWPORT.width]);
      const onTop = await bar.evaluate((element) => {
        // The bar lets taps through; only for this question is it asked to take them.
        (element as HTMLElement).style.pointerEvents = 'auto';
        const { x, y, width, height } = element.getBoundingClientRect();
        return element.contains(document.elementFromPoint(x + width / 2, y + height / 2));
      });
      expect(onTop, 'nothing is drawn over the bar').toBe(true);
    } finally {
      await table.startSession();
    }
  });
});
