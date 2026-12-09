import type { ConsoleMessage, Page } from '@playwright/test';
import { expect, test } from '../fixtures.js';

/** The class and view a device of each project plays: a phone, the shared tablet, a TV. */
const ROLE_BY_PROJECT: Record<
  string,
  { deviceClass: 'PLAYER' | 'INTERACTIVE' | 'DISPLAY'; view: string }
> = {
  'iPhone (WebKit)': { deviceClass: 'PLAYER', view: 'player' },
  'iPad (WebKit)': { deviceClass: 'INTERACTIVE', view: 'interactive' },
  'Desktop Safari (WebKit)': { deviceClass: 'DISPLAY', view: 'display' },
};

test.beforeEach(({ table }) => {
  test.skip(table.lanUrl === null, table.noLanReason ?? 'No LAN address.');
});

/** Everything the page complains about, so a test can assert there was nothing. */
function watchProblems(page: Page): string[] {
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));
  page.on('console', (message: ConsoleMessage) => {
    if (message.type() === 'error') problems.push(`console: ${message.text()}`);
  });
  return problems;
}

const roleOf = (projectName: string) => ROLE_BY_PROJECT[projectName]!;

/** The device's short ID, once the page has really joined (until then it shows placeholder dots). */
async function shortIdOf(page: Page): Promise<string> {
  const id = page.getByTestId('device-id');
  await expect(id).toHaveText(/^[A-HJ-NP-Z2-9]{4}$/);
  return (await id.textContent())!;
}

test.describe('a device on the LAN', () => {
  test('joins over plain HTTP, which is NOT a secure context, and shows its ID and the QR code @check-4', async ({
    page,
    table,
  }) => {
    const problems = watchProblems(page);
    await page.goto(`${table.lanUrl}/join`);

    await expect(page.getByTestId('device-id')).toHaveText(/^[A-HJ-NP-Z2-9]{4}$/);
    // The point of testing at the LAN address: 127.0.0.1 would be a secure context and hide what breaks at the table.
    expect(await page.evaluate(() => window.isSecureContext)).toBe(false);
    expect(await page.evaluate(() => typeof (crypto as { randomUUID?: unknown }).randomUUID)).toBe(
      'undefined',
    );

    await expect(page.locator('svg[role="img"]')).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.lang)).toMatch(/^(en|it)$/);
    expect(problems).toEqual([]);
  });

  test('moves on to its view by itself when the GM assigns it, and stays there after a reload @check-5', async ({
    page,
    table,
  }, testInfo) => {
    const { deviceClass, view } = roleOf(testInfo.project.name);
    const problems = watchProblems(page);
    await table.api('PUT', `${table.scope}/table/map`, { json: { mapId: null } });
    await page.goto(`${table.lanUrl}/join`);
    const shortId = await shortIdOf(page);

    await table.assign(shortId, deviceClass);
    await expect(page).toHaveURL(new RegExp(`/${view}$`));
    await expect(page.getByTestId(`view-${view}`)).toBeVisible();
    // A screen with no map (a TV, the tablet) asks for the join code once it is connected. WebKit calls a request cut off by a reload a
    // page error, so the reload waits for the answer.
    if (view !== 'player') await expect(page.getByTestId('idle-address')).toBeVisible();

    await page.reload();
    await expect(page.getByTestId(`view-${view}`)).toBeVisible();
    expect(new URL(page.url()).pathname).toBe(`/${view}`);
    expect(problems).toEqual([]);
  });

  test('is sent back to /join with a new identity when the GM disconnects it', async ({
    page,
    table,
  }, testInfo) => {
    const { deviceClass, view } = roleOf(testInfo.project.name);
    await page.goto(`${table.lanUrl}/join`);
    const before = await shortIdOf(page);
    await table.assign(before, deviceClass);
    await expect(page.getByTestId(`view-${view}`)).toBeVisible();

    await table.revoke(before);
    await expect(page).toHaveURL(/\/join$/);
    await expect(page.getByTestId('device-id')).toHaveText(/^[A-HJ-NP-Z2-9]{4}$/);
    await expect(page.getByTestId('device-id')).not.toHaveText(before);
  });

  test('cannot open a table view it was not assigned: it is sent to /join', async ({
    page,
    table,
  }) => {
    await page.goto(`${table.lanUrl}/join`);
    await expect(page.getByTestId('device-id')).toHaveText(/^[A-HJ-NP-Z2-9]{4}$/);
    await page.goto(`${table.lanUrl}/display`);
    await expect(page).toHaveURL(/\/join$/);
    await expect(page.getByTestId('view-join')).toBeVisible();
  });

  test('is refused the GM console and the GM APIs, as a page and as data', async ({
    page,
    table,
  }) => {
    await page.goto(`${table.lanUrl}/join`);
    const response = await page.goto(`${table.lanUrl}/gm/`);
    expect(response!.status()).toBe(403);
    expect(await page.content()).not.toContain('<div id="root">');

    const api = await page.evaluate(
      async (base) => (await fetch(`${base}/api/v1/devices`)).status,
      table.lanUrl,
    );
    expect(api).toBe(403);
    const key = await page.evaluate(
      async (base) => (await fetch(`${base}/api/v1/join-qr/gm`)).status,
      table.lanUrl,
    );
    expect(key).toBe(403);
  });

  test('becomes the tablet by opening the tablet QR link, once, and the token leaves the address bar @check-6', async ({
    page,
    table,
  }) => {
    const token = await table.tabletToken();
    await page.goto(`${table.lanUrl}/join?t=${encodeURIComponent(token)}`);
    await expect(page).toHaveURL(/\/interactive$/);
    await expect(page.getByTestId('view-interactive')).toBeVisible();
    expect(page.url()).not.toContain(token);

    // The same link on a second device does nothing: it was single use.
    const second = await page.context().browser()!.newContext();
    const other = await second.newPage();
    await other.goto(`${table.lanUrl}/join?t=${encodeURIComponent(token)}`);
    await expect(other.getByTestId('join-problem')).toBeVisible();
    await expect(other.getByTestId('view-join')).toBeVisible();
    await second.close();
  });

  test('says so when the session ends, and recovers when it starts again @check-7', async ({
    page,
    table,
  }, testInfo) => {
    const { deviceClass, view } = roleOf(testInfo.project.name);
    await page.goto(`${table.lanUrl}/join`);
    const shortId = await shortIdOf(page);
    await table.assign(shortId, deviceClass);
    await expect(page.getByTestId(`view-${view}`)).toBeVisible();
    await expect(page.getByTestId('connection-status')).toHaveCount(0);

    // The TV and the tablet say goodbye (DESIGN_SYSTEM §9.7.1, §9.8.1); a phone says it is reconnecting.
    const notice = page.getByTestId(view === 'player' ? 'connection-status' : 'closing-card');
    await table.stopSession();
    await expect(notice).toBeVisible({ timeout: 25_000 });

    await table.startSession();
    await expect(notice).toHaveCount(0, { timeout: 25_000 });
    await expect(page.getByTestId(`view-${view}`)).toBeVisible();
  });

  test('has touch targets of at least 44 px on everything it can tap', async ({ page, table }) => {
    await page.goto(`${table.lanUrl}/join`);
    await expect(page.getByTestId('device-id')).toHaveText(/^[A-HJ-NP-Z2-9]{4}$/);
    const small = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('button, a[href], input, select, [role="button"]')]
        .map((element) => ({
          label: element.textContent?.trim() ?? element.tagName,
          box: element.getBoundingClientRect(),
        }))
        .filter(({ box }) => box.width > 0 && (box.height < 44 || box.width < 44)),
    );
    expect(small).toEqual([]);
  });
});
