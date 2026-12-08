import { devices, type BrowserContext, type Page } from '@playwright/test';
import {
  buildLargeCampaign,
  decodePng,
  LARGE,
  LARGE_TABLE_MAP,
  PERFORMANCE_ON,
  reportBudget as report,
  type LargeCampaign,
} from '@innboard/test-utils';
import { expect, test, type TableServer } from '../fixtures.js';

/*
 * The performance budgets that need a browser, on the large campaign. Only with INNBOARD_PERF=1, and a budget
 * that is over is reported, never failed (ADR-040): shared machines are noisy.
 */

const GRAPH_BUDGET_MS = 1000;
const MOVE_BUDGET_MS = 300;

let large: LargeCampaign | undefined;
let lanUrl: string;

/** A device of the table, joined at the LAN address and given its class. */
async function join(page: Page, table: TableServer, deviceClass: string) {
  await page.goto(`${lanUrl}/join`);
  const id = page.getByTestId('device-id');
  await expect(id).toHaveText(/^[A-HJ-NP-Z2-9]{4}$/);
  await table.assign((await id.textContent())!, deviceClass);
}

test.describe('performance budgets', () => {
  // The large campaign takes the worker's server for these tests, and gives it back as it was.
  test.beforeAll(async ({ table }, testInfo) => {
    if (!PERFORMANCE_ON || table.lanUrl === null || testInfo.project.name === 'iPhone (WebKit)')
      return;
    await table.stopSession();
    large = await buildLargeCampaign(table.planningUrl, null);
    lanUrl = await table.startSession();
  });
  test.afterAll(async ({ table }) => {
    if (!large) return;
    large = undefined;
    await table.stopSession();
    const id = table.scope.split('/').at(-1)!;
    expect((await table.api('POST', `/api/v1/campaigns/${id}/open`)).status).toBe(204);
    await table.startSession();
  });

  test.beforeEach(({ table }) => {
    test.skip(!PERFORMANCE_ON, 'Performance budgets: only with INNBOARD_PERF=1.');
    test.skip(table.lanUrl === null, table.noLanReason ?? 'No LAN address.');
  });

  test('the Campaign manager draws its graph in under 1 s', async ({ page, table }, testInfo) => {
    test.skip(testInfo.project.name !== 'Desktop Safari (WebKit)', 'The console only.');
    const dots = page.locator('[data-testid^="graph-node-"]');
    // Resolves after the frame that holds what is in the page now.
    const painted = () =>
      page.evaluate(() => new Promise((done) => requestAnimationFrame(() => setTimeout(done))));

    let started = performance.now();
    await page.goto(`${table.planningUrl}/gm/`);
    await dots.first().waitFor();
    await painted();
    report('graph first paint', Math.round(performance.now() - started), GRAPH_BUDGET_MS);

    // The whole campaign, not only what the first script links: the largest graph the GM can ask for.
    started = performance.now();
    await page.getByTestId('manager-show-all').click();
    await expect.poll(() => dots.count(), { intervals: [20] }).toBeGreaterThanOrEqual(LARGE.notes);
    await painted();
    report('graph of the whole campaign', Math.round(performance.now() - started), GRAPH_BUDGET_MS);
  });

  test('a token moved on one tablet shows on another in under 300 ms', async ({
    page,
    browser,
    table,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'iPad (WebKit)', 'The tablets only.');
    const others: BrowserContext[] = [];
    const device = async (kind: string, deviceClass: string) => {
      const context = await browser.newContext(devices[kind]);
      others.push(context);
      const other = await context.newPage();
      await join(other, table, deviceClass);
      return other;
    };
    try {
      for (const name of large!.characterNames) {
        const phone = await device('iPhone 15', 'PLAYER');
        await phone.getByRole('button', { name: `Play ${name}` }).click();
      }
      await device('Desktop Safari', 'DISPLAY');
      const second = await device('iPad Pro 11', 'INTERACTIVE');
      await join(page, table, 'INTERACTIVE');
      for (const tablet of [page, second])
        await expect(tablet.getByTestId('map-host')).toHaveAttribute(
          'data-token-count',
          String(LARGE.tokens),
        );

      // Where a square's middle (or, off centre, a plain point of its token's disc) is on a tablet's screen.
      const { width, height, cell } = LARGE_TABLE_MAP;
      const spot = async (tablet: Page, column: number, row: number, offCentre = 0) => {
        const box = (await tablet.locator('[data-testid="map-host"] canvas').boundingBox())!;
        const zoom = Math.min((box.width - 16) / width, (box.height - 16) / height);
        return {
          x: box.x + (box.width - width * zoom) / 2 + (column + 0.5 + offCentre) * cell * zoom,
          y: box.y + (box.height - height * zoom) / 2 + (row + 0.5) * cell * zoom,
        };
      };
      const watched = await spot(second, 2, 5, 0.28);
      const isSky = async () => {
        const shot = await second.screenshot({ clip: { ...watched, width: 1, height: 1 } });
        const [r, g, b] = decodePng(shot).rgb(0, 0);
        return Math.abs(r - 10) + Math.abs(g - 90) + Math.abs(b - 200) < 30;
      };
      await expect.poll(isSky).toBe(true);

      // The first character's token, from the first square to an empty one on the last row.
      const from = await spot(page, 0, 0);
      const to = await spot(page, 2, 5);
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move(to.x, to.y, { steps: 6 });
      const started = performance.now();
      await page.mouse.up();
      while (await isSky())
        if (performance.now() - started > 5000) throw new Error('the token never arrived');
      report('tablet to tablet', Math.round(performance.now() - started), MOVE_BUDGET_MS);
    } finally {
      for (const context of others) await context.close();
    }
  });
});
