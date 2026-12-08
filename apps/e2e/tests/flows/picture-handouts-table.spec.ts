import type { ConsoleMessage, Locator, Page } from '@playwright/test';
import { decodePng, pngBytes, quadrants, type Rgb } from '@innboard/test-utils';
import { expect, test, type TableServer } from '../fixtures.js';

/*
 * Picture handouts at the table (ticket 07). A phone opens a picture the GM just published, loaded through the
 * gated image route (a decoded image proves the browser was let in); a TV switches to a picture and back, checked
 * on the pixels. What the server decides (who may download it) is covered by the server tests; this is the real
 * browser doing it.
 */

const WIDTH = 420;
const HEIGHT = 280;
const colours = quadrants(WIDTH, HEIGHT);
const PICTURE = pngBytes(WIDTH, HEIGHT, colours);
const GREEN: Rgb = [0, 255, 0];
const BLUE: Rgb = [0, 0, 255];
/** Points inside two quadrants of the picture, away from the borders between them. */
const POINT = { topRight: [315, 105], bottomLeft: [105, 175] } as const;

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

/** Handouts and characters belong to the installation, so they outlive a test: start each with none. */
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

test.beforeEach(async ({ table }) => {
  test.skip(table.lanUrl === null, table.noLanReason ?? 'No LAN address.');
  await clear(table);
});
test.afterEach(async ({ table }) => clear(table));

async function createPicture(table: TableServer, title: string): Promise<string> {
  const created = await table.api(
    'POST',
    `${table.scope}/handouts/image?${new URLSearchParams({ title })}`,
    {
      bytes: PICTURE,
    },
  );
  expect(created.status).toBe(201);
  return idOf(created);
}

/** Whether the browser decoded the picture it was given (it was let through the gated route). */
const decodedWidth = (image: Locator) =>
  image.evaluate((element) => {
    const img = element as HTMLImageElement;
    return img.complete ? img.naturalWidth : 0;
  });

const near = (actual: Rgb, expected: Rgb, tolerance = 14) =>
  actual.every((channel, i) => Math.abs(channel - expected[i]!) <= tolerance);

/** The colour the browser drew at a point of the picture, given that it is contained in the element's box. */
async function expectDrawn(image: Locator, point: readonly [number, number], expected: Rgb) {
  await expect(async () => {
    const box = (await image.boundingBox())!;
    const png = decodePng(await image.screenshot());
    const zoom = Math.min(box.width / WIDTH, box.height / HEIGHT);
    const x = (box.width - WIDTH * zoom) / 2 + point[0] * zoom;
    const y = (box.height - HEIGHT * zoom) / 2 + point[1] * zoom;
    const px = Math.min(png.width - 1, Math.max(0, Math.round((x / box.width) * png.width)));
    const py = Math.min(png.height - 1, Math.max(0, Math.round((y / box.height) * png.height)));
    const seen = png.rgb(px, py);
    expect(near(seen, expected), `at picture point ${point}: wanted ${expected}, saw ${seen}`).toBe(
      true,
    );
  }).toPass();
}

test.describe('a picture handout on a phone', () => {
  test('a newly published picture opens full screen, is zoomable, and closes when the grant is revoked', async ({
    page,
    table,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'iPhone (WebKit)', 'A player’s phone only.');
    const problems = watchProblems(page);
    const mira = idOf(
      await table.api('POST', `${table.scope}/characters`, { json: { name: 'Mira' } }),
    );

    await page.goto(`${table.lanUrl}/join`);
    const shortId = page.getByTestId('device-id');
    await expect(shortId).toHaveText(/^[A-HJ-NP-Z2-9]{4}$/);
    await table.assign((await shortId.textContent())!, 'PLAYER');
    await page.getByRole('button', { name: 'Play Mira' }).click();
    await expect(page.getByTestId('view-player')).toBeVisible();

    const handout = await createPicture(table, 'The garrison');
    await table.api('PUT', `${table.scope}/handouts/${handout}/grants/${mira}`);
    await expect(page.getByTestId('handout-tile')).toHaveCount(0); // a draft reaches no one
    await table.api('POST', `${table.scope}/handouts/${handout}/publish`);

    // The banner opens it, and the browser was let through the gated route: the picture decodes at its own width.
    await page.getByTestId('handout-banner').getByRole('button', { name: 'Read' }).click();
    const reading = page.getByTestId('handout-reading');
    const image = reading.getByRole('img', { name: 'The garrison' });
    await expect(image).toBeVisible();
    await expect.poll(() => decodedWidth(image)).toBe(WIDTH);

    // Zoom is by 44 px touch buttons, and the picture grows.
    const before = (await image.boundingBox())!.width;
    const zoomIn = reading.getByRole('button', { name: 'Zoom in' });
    expect((await zoomIn.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await zoomIn.click();
    await expect.poll(async () => (await image.boundingBox())!.width).toBeGreaterThan(before * 1.5);
    await reading.getByRole('button', { name: 'Fit to screen' }).click();
    await expect
      .poll(async () => (await image.boundingBox())!.width)
      .toBeLessThanOrEqual(before + 1);

    // Revoked, it leaves the phone at once, and its address no longer answers it.
    const url = (await image.getAttribute('src'))!;
    await table.api('DELETE', `${table.scope}/handouts/${handout}/grants/${mira}`);
    await expect(reading).toHaveCount(0);
    await expect(page.getByTestId('handout-tile')).toHaveCount(0);
    // Asked from outside the page, so the probe leaves no line in the page's own console.
    expect((await page.request.get(new URL(url, page.url()).href)).status()).toBe(404);

    expect(problems).toEqual([]);
  });
});

test.describe('a picture handout on a TV', () => {
  test('is shown large, drawn as the picture is, and goes away again', async ({
    page,
    table,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'Desktop Safari (WebKit)', 'A TV only.');
    const problems = watchProblems(page);
    const handout = await createPicture(table, 'The garrison');
    expect((await table.api('POST', `${table.scope}/handouts/${handout}/publish`)).status).toBe(
      204,
    );

    await page.goto(`${table.lanUrl}/join`);
    const shortId = page.getByTestId('device-id');
    await expect(shortId).toHaveText(/^[A-HJ-NP-Z2-9]{4}$/);
    const code = (await shortId.textContent())!;
    await table.assign(code, 'DISPLAY');
    await expect(page.getByTestId('view-display')).toBeVisible();
    const tv = (await table.devices()).find((device) => device.shortId === code)!.id;

    const show = (handoutId: string | null) =>
      table.api('PUT', `${table.scope}/table/screens/${tv}/handout`, { json: { handoutId } });
    expect((await show(handout)).status).toBe(204);

    const shown = page.getByTestId('shown-handout');
    const image = shown.getByRole('img', { name: 'The garrison' });
    await expect(image).toBeVisible();
    await expect.poll(() => decodedWidth(image)).toBe(WIDTH);
    await expect(page.getByRole('button')).toHaveCount(0);
    await expectDrawn(image, POINT.topRight, GREEN);
    await expectDrawn(image, POINT.bottomLeft, BLUE);

    expect((await show(null)).status).toBe(204);
    await expect(shown).toHaveCount(0);
    const address = new URL(`${table.scope}/handouts/${handout}/image`, page.url()).href;
    expect((await page.request.get(address)).status()).toBe(404);

    expect(problems).toEqual([]);
  });
});
