import type { ConsoleMessage, Page } from '@playwright/test';
import { pngBytes } from '@innboard/test-utils';
import { expect, test, type TableServer } from '../fixtures.js';

interface Handout {
  id: string;
  title: string;
  description: string;
  gmNotes: string;
  contentType: string;
  image: { url: string; width: number; height: number } | null;
}

/** Two flat pictures of different sizes and colours, so what the console shows can be told apart on the pixels. */
const RED = [200, 30, 30] as const;
const BLUE = [10, 90, 200] as const;
const PORTRAIT = pngBytes(210, 140, () => [...RED]);
const LETTER = pngBytes(140, 210, () => [...BLUE]);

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

/** What the browser really decoded and drew: the size of the picture in the preview, and the colour of its middle. */
async function previewOf(page: Page) {
  return page.getByTestId('handout-preview').evaluate(async (node) => {
    const img = node as HTMLImageElement;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const context = canvas.getContext('2d')!;
    context.drawImage(img, 0, 0);
    const [r, g, b] = context.getImageData(
      Math.floor(img.naturalWidth / 2),
      Math.floor(img.naturalHeight / 2),
      1,
      1,
    ).data;
    return { width: img.naturalWidth, height: img.naturalHeight, rgb: [r, g, b] };
  });
}

test.beforeEach(async ({ table }) => {
  // Handouts belong to the installation, so they outlive a test: start each one with an empty library.
  for (const handout of await library(table))
    await table.api('DELETE', `${table.scope}/handouts/${handout.id}`);
});

test.describe('picture handouts in the GM console', () => {
  test('the GM uploads a picture, sees it, edits its words, replaces it, and a refused file changes nothing', async ({
    page,
    table,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== 'Desktop Safari (WebKit)',
      'The console runs on the GM’s computer.',
    );
    const problems = watchProblems(page);
    await page.goto(`${table.planningUrl}/gm/`);
    await page.getByTestId('nav-handouts').click();
    await expect(page.getByTestId('handouts-empty')).toBeVisible();

    // The limit is said before a file is chosen; a file over it is refused here, in words, and nothing is sent.
    await page.getByRole('button', { name: 'New picture' }).click();
    await expect(page.getByText('PNG or JPEG, up to 30 MB.')).toBeVisible();
    await page.getByLabel('Picture (PNG or JPEG)').setInputFiles({
      name: 'huge.png',
      mimeType: 'image/png',
      buffer: Buffer.alloc(31 * 1024 * 1024),
    });
    await page.getByRole('button', { name: 'Upload' }).click();
    await expect(page.getByRole('alert')).toHaveText(
      'That file is over 30 MB. Choose a smaller one.',
    );
    expect(await library(table)).toEqual([]);

    // A real one: the title is typed, the picture really arrives in the editor, at its size and colour.
    await page.getByLabel('Title', { exact: true }).fill('The <i>garrison</i>');
    await page.getByLabel('Picture (PNG or JPEG)').setInputFiles({
      name: 'garrison.png',
      mimeType: 'image/png',
      buffer: Buffer.from(PORTRAIT),
    });
    await page.getByRole('button', { name: 'Upload' }).click();

    const editor = page.getByTestId('handout-editor');
    await expect(page.getByLabel('Title', { exact: true })).toHaveValue('The <i>garrison</i>');
    await expect(
      editor.getByRole('group', { name: 'Status' }).getByRole('button', { name: 'Draft' }),
    ).toHaveAttribute('aria-pressed', 'true');
    await expect(editor.locator('i')).toHaveCount(0);
    await expect(page.getByTestId('handout-preview')).toBeVisible();
    expect(await previewOf(page)).toEqual({ width: 210, height: 140, rgb: [...RED] });

    const [made] = await library(table);
    expect(made).toMatchObject({
      title: 'The <i>garrison</i>',
      contentType: 'IMAGE',
      image: { width: 210, height: 140 },
    });
    const firstAddress = made!.image!.url;

    // Words are edited without touching the picture; the editor has no document fields.
    await expect(page.getByLabel('Heading')).toHaveCount(0);
    await page.getByLabel('Description').fill('Seen from the hill.');
    await page.getByLabel('Your notes').fill('Forty soldiers.');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect
      .poll(async () => (await library(table))[0]?.description)
      .toBe('Seen from the hill.');
    expect((await library(table))[0]).toMatchObject({
      gmNotes: 'Forty soldiers.',
      image: { url: firstAddress },
    });

    // Replaced: the same handout, a new picture, a new address; the preview shows the new one.
    await page.getByLabel('Replace the picture').setInputFiles({
      name: 'letter.png',
      mimeType: 'image/png',
      buffer: Buffer.from(LETTER),
    });
    await expect.poll(async () => (await previewOf(page)).width).toBe(140);
    expect(await previewOf(page)).toEqual({ width: 140, height: 210, rgb: [...BLUE] });
    const [replaced, ...others] = await library(table);
    expect(others).toEqual([]);
    expect(replaced).toMatchObject({
      id: made!.id,
      title: 'The <i>garrison</i>',
      description: 'Seen from the hill.',
      gmNotes: 'Forty soldiers.',
      image: { width: 140, height: 210 },
    });
    expect(replaced!.image!.url).not.toBe(firstAddress);

    // Something that is not a picture is refused by the server, in words, and the picture stays.
    await page.getByLabel('Replace the picture').setInputFiles({
      name: 'notes.png',
      mimeType: 'image/png',
      buffer: Buffer.from('this is not a picture'),
    });
    await expect(page.getByText('Use a PNG or JPEG picture.')).toBeVisible();
    expect((await library(table))[0]!.image).toMatchObject({ url: replaced!.image!.url });

    // WebKit logs the refused upload, which this test provoked on purpose; nothing else may go wrong.
    expect(problems).toEqual([
      'console: Failed to load resource: the server responded with a status of 422 (Unprocessable Entity)',
    ]);
  });
});

test.describe('the picture route in real WebKit at the LAN address', () => {
  test('a device that is not the GM gets the same 404 as for an unknown id', async ({
    page,
    table,
  }, testInfo) => {
    test.skip(table.lanUrl === null, table.noLanReason ?? 'No LAN address.');
    test.skip(
      testInfo.project.name !== 'iPhone (WebKit)',
      'One phone is enough to see what a phone is told.',
    );
    const made = await table.api('POST', `${table.scope}/handouts/image?title=Garrison`, {
      bytes: PORTRAIT,
    });
    expect(made.status).toBe(201);
    const [handout] = await library(table);
    const url = handout!.image!.url;

    // The GM's own address reads it.
    const asGm = await table.api('GET', url);
    expect(asGm.status).toBe(200);
    expect(asGm.bytes.length).toBe(PORTRAIT.length);

    // A phone on the LAN: the plain 404, and nothing it may keep.
    await page.goto(`${table.lanUrl}/join`);
    const known = await page.request.get(`${table.lanUrl}${url}`);
    const unknown = await page.request.get(`${table.lanUrl}${table.scope}/handouts/nope/image`);
    for (const reply of [known, unknown]) {
      expect(reply.status()).toBe(404);
      expect(reply.headers()['cache-control']).toBe('private, no-store');
      expect(reply.headers()['content-type']).not.toMatch(/^image\//);
    }
    const shape = async (reply: typeof known) => {
      const { requestId: _requestId, ...rest } = (await reply.json()).error;
      return JSON.stringify(rest);
    };
    expect(await shape(known)).toBe(await shape(unknown));
  });
});
