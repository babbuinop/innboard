import { devices, type ConsoleMessage, type Locator, type Page } from '@playwright/test';
import { decodePng, pngBytes, type Rgb } from '@innboard/test-utils';
import { expect, test, type TableServer } from '../fixtures.js';

/** The class and view a device of each project plays: a phone, the shared tablet, a TV. */
const ROLE_BY_PROJECT: Record<
  string,
  { deviceClass: 'PLAYER' | 'INTERACTIVE' | 'DISPLAY'; view: string }
> = {
  'iPhone (WebKit)': { deviceClass: 'PLAYER', view: 'player' },
  'iPad (WebKit)': { deviceClass: 'INTERACTIVE', view: 'interactive' },
  'Desktop Safari (WebKit)': { deviceClass: 'DISPLAY', view: 'display' },
};

// A plain sky-blue map of 6 x 4 squares of 70 px, so that any other colour on it is a token.
const WIDTH = 420;
const HEIGHT = 280;
const CELL = 70;
const SKY: Rgb = [10, 90, 200];
const MAP = pngBytes(WIDTH, HEIGHT, () => SKY);

// What the tokens are painted with. `MIRA` is the first colour a player character gets (PC_COLORS[0]).
const MIRA: Rgb = [0x2f, 0x6f, 0xb3];
const GOBLIN_HEX = '#d62828';
const GOBLIN: Rgb = [0xd6, 0x28, 0x28];
const KING_HEX = '#22dd22';
const KING: Rgb = [0x22, 0xdd, 0x22];
const SECRET_NAME = 'Skeleton king of the Ashen Court';

type Cell = readonly [column: number, row: number];

test.beforeEach(async ({ table }) => {
  await table.clearMaps();
  // Characters and token definitions are the installation's, so they outlive a map: start each test without any.
  const characters = (await table.api('GET', `${table.scope}/characters`)).json?.data as {
    characters: Array<{ id: string }>;
  };
  for (const character of characters.characters)
    await table.api('DELETE', `${table.scope}/characters/${character.id}`);
  const tokens = (await table.api('GET', `${table.scope}/token-definitions`)).json?.data as {
    definitions: Array<{ id: string }>;
  };
  for (const definition of tokens.definitions)
    await table.api('DELETE', `${table.scope}/token-definitions/${definition.id}`);
});

// ---- the same helpers as the map spec: problems on the page, and the colour the browser really drew ------

const screenshotUntil = new WeakMap<Page, number>();
const TOOL_NOISE = /Refused to apply a stylesheet/;

function watchProblems(page: Page): string[] {
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));
  page.on('console', (message: ConsoleMessage) => {
    if (message.type() !== 'error') return;
    const duringScreenshot = Date.now() < (screenshotUntil.get(page) ?? 0);
    if (duringScreenshot && TOOL_NOISE.test(message.text())) return;
    problems.push(`console: ${message.text()}`);
  });
  return problems;
}

/** Where a point of the map lands on its canvas, given how the view fits the whole map with 8 px around it. */
function screenOf(box: { width: number; height: number }, point: readonly [number, number]) {
  const zoom = Math.min((box.width - 16) / WIDTH, (box.height - 16) / HEIGHT);
  return {
    x: (box.width - WIDTH * zoom) / 2 + point[0] * zoom,
    y: (box.height - HEIGHT * zoom) / 2 + point[1] * zoom,
    zoom,
  };
}

const near = (actual: Rgb, expected: Rgb, tolerance = 14) =>
  actual.every((channel, i) => Math.abs(channel - expected[i]!) <= tolerance);

async function colourAt(canvas: Locator, css: { x: number; y: number }): Promise<Rgb> {
  const box = (await canvas.boundingBox())!;
  const page = canvas.page();
  screenshotUntil.set(page, Number.POSITIVE_INFINITY);
  const taken = await canvas.screenshot();
  screenshotUntil.set(page, Date.now() + 1500);
  const png = decodePng(taken);
  const x = Math.min(png.width - 1, Math.max(0, Math.round((css.x / box.width) * png.width)));
  const y = Math.min(png.height - 1, Math.max(0, Math.round((css.y / box.height) * png.height)));
  return png.rgb(x, y);
}

/**
 * A point on a token's disc that is neither its letter (the middle) nor its rim (the edge): 28 % of a square to the
 * right of the centre of its square, in map pixels.
 */
const onDisc = (cell: Cell): readonly [number, number] => [
  cell[0] * CELL + CELL / 2 + CELL * 0.28,
  cell[1] * CELL + CELL / 2,
];

async function expectDisc(canvas: Locator, cell: Cell, expected: Rgb) {
  await expect(async () => {
    const box = (await canvas.boundingBox())!;
    const seen = await colourAt(canvas, screenOf(box, onDisc(cell)));
    expect(near(seen, expected), `square ${cell}: wanted ${expected}, saw ${seen}`).toBe(true);
  }).toPass();
}

const canvasOf = (page: Page) => page.locator('[data-testid="map-host"] canvas');
const hostOf = (page: Page) => page.getByTestId('map-host');

// ---- what the GM does through the API ------------------------------------------------------------------------

const idOf = (reply: { json: { data?: unknown } | null }) =>
  (reply.json!.data as { id: string }).id;

async function makeLevel(table: TableServer): Promise<string> {
  const dungeon = await table.api('POST', `${table.scope}/dungeons`, {
    json: { name: 'The Keep' },
  });
  const query = new URLSearchParams({ name: 'Vault of the lich', dungeonId: idOf(dungeon) });
  const created = await table.api('POST', `${table.scope}/maps?${query}`, { bytes: MAP });
  expect(created.status).toBe(201);
  return idOf(created);
}

async function makeCharacter(table: TableServer, name: string): Promise<string> {
  const reply = await table.api('POST', `${table.scope}/characters`, { json: { name } });
  expect(reply.status).toBe(201);
  return idOf(reply);
}

interface TokenData {
  definitions: Array<{ id: string; name: string; characterId: string | null }>;
  instances: Array<{
    id: string;
    definitionId: string;
    label: string;
    column: number;
    row: number;
    hidden: boolean;
  }>;
}
const tokenDataOf = async (table: TableServer): Promise<TokenData> =>
  (await table.api('GET', `${table.scope}/token-definitions`)).json!.data as TokenData;

async function place(
  table: TableServer,
  mapId: string,
  definitionId: string,
  [column, row]: Cell,
  hidden = false,
): Promise<string> {
  const reply = await table.api('POST', `${table.scope}/maps/${mapId}/tokens`, {
    json: { definitionId, column, row, hidden },
  });
  expect(reply.status).toBe(201);
  return (reply.json!.data as { ids: string[] }).ids[0]!;
}

async function definition(table: TableServer, name: string, color: string): Promise<string> {
  const reply = await table.api('POST', `${table.scope}/token-definitions`, {
    json: { name, color },
  });
  expect(reply.status).toBe(201);
  return idOf(reply);
}

/** Mira, a goblin and a hidden skeleton king, each on a square of its own. */
async function setUpTable(table: TableServer) {
  const mapId = await makeLevel(table);
  const miraId = await makeCharacter(table, 'Mira');
  const mira = (await tokenDataOf(table)).definitions.find((d) => d.characterId === miraId)!;
  const cells = { mira: [1, 1], goblin: [3, 1], king: [4, 2] } as const satisfies Record<
    string,
    Cell
  >;
  const tokens = {
    mira: await place(table, mapId, mira.id, cells.mira),
    goblin: await place(table, mapId, await definition(table, 'Goblin', GOBLIN_HEX), cells.goblin),
    king: await place(
      table,
      mapId,
      await definition(table, SECRET_NAME, KING_HEX),
      cells.king,
      true,
    ),
  };
  return { mapId, miraId, cells, tokens };
}

/** Joins as this project's device, picks Mira on a phone (it must choose before anything), and waits for the map. */
async function joinAs(page: Page, table: TableServer, projectName: string, character?: string) {
  const { deviceClass, view } = ROLE_BY_PROJECT[projectName]!;
  await page.goto(`${table.lanUrl}/join`);
  const id = page.getByTestId('device-id');
  await expect(id).toHaveText(/^[A-HJ-NP-Z2-9]{4}$/);
  const shortId = (await id.textContent())!;
  await table.assign(shortId, deviceClass);
  if (deviceClass === 'PLAYER' && character) {
    await expect(page.getByTestId('character-picker')).toBeVisible();
    await page.getByRole('button', { name: `Play ${character}` }).click();
    // A phone with a character opens on its Character tab: the map is behind the other one.
    await page.getByRole('tab', { name: 'Map' }).click();
  }
  await expect(hostOf(page)).toHaveAttribute('data-map-state', 'ready');
  await expect(page.getByTestId(`view-${view}`)).toBeVisible();
  return { view, deviceClass, shortId };
}

/** Drags with the mouse from the middle of one square to the middle of another, the way a finger or a mouse would. */
async function drag(page: Page, from: Cell, to: Cell) {
  const canvas = canvasOf(page);
  const box = (await canvas.boundingBox())!;
  const centre = (cell: Cell) => {
    const spot = screenOf(box, [cell[0] * CELL + CELL / 2, cell[1] * CELL + CELL / 2]);
    return { x: box.x + spot.x, y: box.y + spot.y };
  };
  const [a, b] = [centre(from), centre(to)];
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 });
  await page.mouse.move(b.x, b.y, { steps: 4 });
  await page.mouse.up();
}

const where = async (table: TableServer, label: string) => {
  const found = (await tokenDataOf(table)).instances.find((i) => i.label === label)!;
  return [found.column, found.row];
};

test.describe('tokens at the table', () => {
  test.beforeEach(({ table }) => {
    test.skip(table.lanUrl === null, table.noLanReason ?? 'No LAN address.');
  });

  test('every device draws the visible tokens in their colours, and nothing at all of a hidden one @check-9', async ({
    page,
    table,
  }, testInfo) => {
    const problems = watchProblems(page);
    const { cells } = await setUpTable(table);
    await joinAs(page, table, testInfo.project.name, 'Mira');
    const canvas = canvasOf(page);

    await expectDisc(canvas, cells.mira, MIRA);
    await expectDisc(canvas, cells.goblin, GOBLIN);
    // The hidden king: its square is plain map, and the page has never been told it exists.
    await expectDisc(canvas, cells.king, SKY);
    await expect(hostOf(page)).toHaveAttribute('data-token-count', '2');
    const text = (await page.content()) + (await page.locator('body').innerText());
    for (const secret of [SECRET_NAME, 'Skeleton king', KING_HEX])
      expect(text).not.toContain(secret);

    // The GM shows it: it appears; hides it again: it goes.
    const king = (await tokenDataOf(table)).instances.find((i) => i.hidden)!;
    await table.api('PATCH', `${table.scope}/map-tokens/${king.id}`, { json: { hidden: false } });
    await expectDisc(canvas, cells.king, KING);
    await expect(hostOf(page)).toHaveAttribute('data-token-count', '3');
    await table.api('PATCH', `${table.scope}/map-tokens/${king.id}`, { json: { hidden: true } });
    await expectDisc(canvas, cells.king, SKY);
    expect(problems).toEqual([]);
  });

  test('a move by the GM is seen at once, in the new square and not the old one', async ({
    page,
    table,
  }, testInfo) => {
    const { cells, tokens } = await setUpTable(table);
    await joinAs(page, table, testInfo.project.name, 'Mira');
    const canvas = canvasOf(page);
    await expectDisc(canvas, cells.goblin, GOBLIN);
    await table.api('PATCH', `${table.scope}/map-tokens/${tokens.goblin}`, {
      json: { column: 5, row: 3 },
    });
    await expectDisc(canvas, [5, 3], GOBLIN);
    await expectDisc(canvas, cells.goblin, SKY);
  });

  test('the tablet drags a PC and no other token, and a forged move of a monster is refused @check-9', async ({
    page,
    table,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'iPad (WebKit)', 'The shared tablet only.');
    const problems = watchProblems(page);
    const { cells, tokens } = await setUpTable(table);
    // The tablet's own connection, with the instance id in its next move swapped for another: a forged move.
    let forged: { from: string; to: string } | null = null;
    await page.routeWebSocket(/\/socket\.io\//, (socket) => {
      const server = socket.connectToServer();
      socket.onMessage((message) => {
        server.send(
          forged && typeof message === 'string' ? message.replace(forged.from, forged.to) : message,
        );
      });
    });
    await joinAs(page, table, testInfo.project.name);
    const canvas = canvasOf(page);
    await expectDisc(canvas, cells.mira, MIRA);

    await drag(page, cells.mira, [0, 3]);
    await expect.poll(() => where(table, 'Mira')).toEqual([0, 3]);
    await expectDisc(canvas, [0, 3], MIRA);
    await expectDisc(canvas, cells.mira, SKY);

    // The same drag, asking for the goblin: the server says no, and neither moves.
    forged = { from: tokens.mira, to: tokens.goblin };
    await drag(page, [0, 3], [5, 0]);
    await expect(page.getByText('That token cannot be moved.')).toBeVisible();
    expect(await where(table, 'Goblin 1')).toEqual([...cells.goblin]);
    expect(await where(table, 'Mira')).toEqual([0, 3]);
    await expectDisc(canvas, [0, 3], MIRA);
    forged = null;

    // Last, because a finger on a token it may not move pans the map: the goblin does not budge.
    await drag(page, cells.goblin, [5, 0]);
    await page.waitForTimeout(400);
    expect(await where(table, 'Goblin 1')).toEqual([...cells.goblin]);
    expect(problems).toEqual([]);
  });

  test('a phone moves its own token and only that one @check-9', async ({
    page,
    table,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'iPhone (WebKit)', 'A player’s phone only.');
    const problems = watchProblems(page);
    const { cells } = await setUpTable(table);
    await joinAs(page, table, testInfo.project.name, 'Mira');
    await expect(page.getByTestId('phone-header')).toContainText('Mira');
    const canvas = canvasOf(page);

    await drag(page, cells.mira, [0, 3]);
    await expect.poll(() => where(table, 'Mira')).toEqual([0, 3]);
    await expectDisc(canvas, [0, 3], MIRA);

    // The goblin is not its to move: a finger on it only pans the map, and the server's goblin never moves.
    await drag(page, cells.goblin, [5, 0]);
    await page.waitForTimeout(400);
    expect(await where(table, 'Goblin 1')).toEqual([...cells.goblin]);
    expect(problems).toEqual([]);
  });

  test('a TV moves nothing', async ({ page, table }, testInfo) => {
    test.skip(testInfo.project.name !== 'Desktop Safari (WebKit)', 'The TV only.');
    const { cells } = await setUpTable(table);
    await joinAs(page, table, testInfo.project.name);
    await drag(page, cells.goblin, [5, 0]);
    await drag(page, cells.mira, [0, 3]);
    await page.waitForTimeout(400);
    expect(await where(table, 'Goblin 1')).toEqual([...cells.goblin]);
    expect(await where(table, 'Mira')).toEqual([...cells.mira]);
  });

  test('a character QR code makes the phone that opens it that character’s player, once', async ({
    page,
    table,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'iPhone (WebKit)', 'A player’s phone only.');
    const problems = watchProblems(page);
    const { miraId, cells } = await setUpTable(table);
    const qr = await table.api('POST', `${table.scope}/join-qr/character/${miraId}`);
    expect(qr.status).toBe(200);
    const url = (qr.json!.data as { url: string }).url;
    const token = new URL(url).searchParams.get('t')!;

    // The phone opens the address in the code. No class to pick, no character to choose: it is Mira's.
    await page.goto(`${table.lanUrl}/join?t=${encodeURIComponent(token)}`);
    await expect(page.getByTestId('phone-header')).toContainText('Mira');
    await page.getByRole('tab', { name: 'Map' }).click();
    await expect(hostOf(page)).toHaveAttribute('data-map-state', 'ready');
    // The secret left the address bar as soon as it was read.
    expect(page.url()).not.toContain(token);
    await expectDisc(canvasOf(page), cells.mira, MIRA);

    // A second phone with the same code gets nowhere: the code was used.
    const other = await page
      .context()
      .browser()!
      .newContext({ ...testInfo.project.use });
    const second = await other.newPage();
    await second.goto(`${table.lanUrl}/join?t=${encodeURIComponent(token)}`);
    await expect(second.getByTestId('device-id')).toBeVisible();
    await expect(second.getByTestId('character-picker')).toHaveCount(0);
    await other.close();
    expect(problems).toEqual([]);
  });

  test('a phone chooses its character, and cannot take one another phone holds @check-9', async ({
    page,
    table,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'iPhone (WebKit)', 'A player’s phone only.');
    await makeLevel(table);
    await makeCharacter(table, 'Mira');
    await makeCharacter(table, 'Bran');
    await joinAs(page, table, testInfo.project.name, 'Mira');
    await expect(page.getByTestId('phone-header')).toContainText('Mira');

    // A second phone sees Mira as taken and Bran as free.
    const other = await page
      .context()
      .browser()!
      .newContext({ ...testInfo.project.use });
    const second = await other.newPage();
    await second.goto(`${table.lanUrl}/join`);
    const id = second.getByTestId('device-id');
    await expect(id).toHaveText(/^[A-HJ-NP-Z2-9]{4}$/);
    await table.assign((await id.textContent())!, 'PLAYER');
    await expect(second.getByTestId('character-picker')).toBeVisible();
    await expect(second.getByRole('button', { name: /Play Mira/ })).toBeDisabled();
    await expect(second.getByRole('button', { name: /Play Mira/ })).toContainText('Taken');
    await expect(second.getByRole('button', { name: /Play Bran/ })).toBeEnabled();

    // The first lets go, and the second can have her.
    await page.getByTestId('phone-header').click();
    await page.getByRole('button', { name: 'Change character…' }).click();
    await page.getByRole('button', { name: 'Change character', exact: true }).click();
    await expect(second.getByRole('button', { name: /Play Mira/ })).toBeEnabled();
    await second.getByRole('button', { name: /Play Mira/ }).click();
    await expect(second.getByTestId('phone-header')).toContainText('Mira');
    await other.close();
  });
});

test.describe('characters and tokens in the GM console', () => {
  test('are added, edited and deleted from their cards, with a QR code and a way to free the phone', async ({
    page,
    table,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== 'Desktop Safari (WebKit)',
      'The console runs on the GM’s computer.',
    );
    const problems = watchProblems(page);
    await makeLevel(table);
    await page.goto(`${table.planningUrl}/gm/`);
    await page.getByTestId('nav-charactersTokens').click();
    await expect(page.getByTestId('characters-tokens-screen')).toBeVisible();
    const sheet = page.getByRole('dialog');
    const closeSheet = async () => {
      await sheet.getByRole('button', { name: 'Close' }).click();
      await expect(sheet).toHaveCount(0);
    };

    // A character, from its card: the sheet stays open on the one just made.
    await page.getByRole('button', { name: 'New character' }).click();
    await sheet.getByLabel('Name').fill('Mira');
    await sheet.getByRole('button', { name: 'Add character' }).click();
    await expect(sheet.getByRole('heading', { name: 'Mira' })).toBeVisible();
    await sheet.getByLabel('Name').fill('Mirabel');
    await sheet.getByRole('button', { name: 'Save' }).click();
    await expect(sheet.getByRole('heading', { name: 'Mirabel' })).toBeVisible();

    // Its QR code, drawn here and nowhere else. The session is running.
    await sheet.getByRole('button', { name: 'QR code' }).click();
    await expect(page.getByTestId('character-qr').getByRole('img')).toBeVisible();
    await closeSheet();
    const card = page.getByTestId('character-card');
    await expect(card).toContainText('Mirabel');

    // A phone takes the character, and the GM frees it from the sheet.
    const other = await page.context().browser()!.newContext(devices['iPhone 15']);
    try {
      await joinAs(await other.newPage(), table, 'iPhone (WebKit)', 'Mirabel');
      await expect(card).toContainText('Phone ');
      await card.click();
      await sheet.getByRole('button', { name: 'Free it' }).click();
      await expect(sheet.getByText('No phone holds Mirabel yet.')).toBeVisible();
      await closeSheet();
    } finally {
      await other.close();
    }
    await expect(card).toContainText('No phone yet');
    await expect(card).toContainText('No handouts');

    // A token: a large coin, then its colour and letter.
    await page.getByRole('button', { name: 'New token' }).click();
    await sheet.getByLabel('Name', { exact: true }).fill('Goblin');
    await sheet.getByRole('button', { name: 'Add token' }).click();
    await expect(sheet.getByRole('heading', { name: 'Goblin' })).toBeVisible();
    await sheet.getByLabel('Letter or symbol').fill('H');
    await sheet.getByLabel('Name', { exact: true }).fill('Hobgoblin');
    await sheet.getByRole('button', { name: 'Save' }).click();
    await expect(sheet.getByRole('heading', { name: 'Hobgoblin' })).toBeVisible();
    await closeSheet();
    // The character's own token has no coin: it goes with the character.
    const coin = page.getByTestId('definition-card');
    await expect(coin).toHaveCount(1);
    await expect(coin).toContainText('Not placed');
    await expect(coin.getByTestId('token-chip')).toHaveText('H');

    // Both go, each after a question.
    await coin.click();
    await sheet.getByRole('button', { name: 'Delete' }).click();
    await expect(sheet.getByText('Delete Hobgoblin? It stands on no map.')).toBeVisible();
    await sheet.getByRole('button', { name: 'Yes, delete' }).click();
    await expect(sheet).toHaveCount(0);
    await expect(coin).toHaveCount(0);
    await card.click();
    await sheet.getByRole('button', { name: 'Delete' }).click();
    await sheet.getByRole('button', { name: 'Yes, delete' }).click();
    await expect(sheet).toHaveCount(0);
    await expect(card).toHaveCount(0);
    expect(problems).toEqual([]);
  });

  test('NPC copies are placed while planning, on a map the table is not showing @check-22', async ({
    page,
    table,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== 'Desktop Safari (WebKit)',
      'The console runs on the GM’s computer.',
    );
    const problems = watchProblems(page);
    const mapId = await makeLevel(table);
    await definition(table, 'Goblin', GOBLIN_HEX);
    await page.goto(`${table.planningUrl}/gm/`);
    await page.getByTestId('nav-maps').click();
    await page.getByRole('button', { name: 'Vault of the lich' }).click();
    await expect(hostOf(page)).toHaveAttribute('data-map-state', 'ready');
    await page.getByRole('tab', { name: 'Tokens' }).click();

    // Four goblins from the one token, hidden unless said otherwise.
    await page.getByLabel('How many Goblin').fill('4');
    await page.getByRole('button', { name: '+4 Goblin' }).click();
    const copies = page.getByTestId('studio-copy');
    await expect(copies).toHaveCount(4);
    await expect(copies.getByTestId('copy-code')).toHaveText(['G1', 'G2', 'G3', 'G4']);
    const placed = await tokenDataOf(table);
    expect(placed.instances.map((i) => [i.column, i.row, i.hidden])).toEqual([
      [0, 0, true],
      [1, 0, true],
      [2, 0, true],
      [3, 0, true],
    ]);
    await page.getByRole('button', { name: 'Goblin 2: Hidden' }).click();
    await expect(page.getByRole('button', { name: 'Goblin 2: Visible' })).toBeVisible();

    /** Where the middle of a square is in the window. */
    const spotOf = async (cell: Cell) => {
      const box = (await canvasOf(page).boundingBox())!;
      const spot = screenOf(box, [cell[0] * CELL + CELL / 2, cell[1] * CELL + CELL / 2]);
      return { x: box.x + spot.x, y: box.y + spot.y };
    };
    const dragFrom = async (from: { x: number; y: number }, to: { x: number; y: number }) => {
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move(to.x, to.y, { steps: 6 });
      await page.mouse.up();
    };
    const coinSpot = async () => {
      const box = (await page.getByRole('button', { name: 'Place Goblin' }).boundingBox())!;
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    };

    // A run that would leave the grid is refused whole, in words.
    await dragFrom(await coinSpot(), await spotOf([4, 3]));
    await expect(page.getByTestId('gm-error')).toContainText('inside the grid (6 × 4 squares)');
    expect((await tokenDataOf(table)).instances).toHaveLength(4);

    // The coin dragged onto a square places there; a copy is moved on the map and dropped off it to take it off.
    await page.getByLabel('How many Goblin').fill('1');
    await dragFrom(await coinSpot(), await spotOf([2, 2]));
    await expect.poll(() => where(table, 'Goblin 5')).toEqual([2, 2]);
    await expect(copies).toHaveCount(5);
    await dragFrom(await spotOf([2, 2]), await spotOf([5, 3]));
    await expect.poll(() => where(table, 'Goblin 5')).toEqual([5, 3]);
    await dragFrom(await spotOf([5, 3]), await coinSpot());
    await expect(copies).toHaveCount(4);

    // On the table, the map shows the one copy the GM made visible.
    await table.api('PUT', `${table.scope}/table/map`, { json: { mapId } });
    await expect(page.getByTestId('map-editor').getByText('On the table')).toBeVisible();
    expect((await tokenDataOf(table)).instances.filter((i) => !i.hidden)).toHaveLength(1);
    // The one request the server refused on purpose, above, is the only thing the page complained of.
    expect(problems).toEqual([expect.stringContaining('422')]);
  });
});
