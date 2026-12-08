import { afterEach, describe, expect, it } from 'vitest';
import { buildLargeCampaign, LARGE, PERFORMANCE_ON, reportBudget } from '@innboard/test-utils';
import {
  bootTestServer,
  GM_COMPUTER_HEADER,
  TEST_GM_KEY,
  TestClient,
  type TestServer,
} from '../../src/harness/test-server.js';

/* The performance budget that needs no browser; the others are in apps/e2e. Opt-in, reports only (ADR-040). */

const OPEN_BUDGET_MS = 2000;

let server: TestServer | null = null;
afterEach(async () => {
  await server?.close();
  server = null;
});

describe.skipIf(!PERFORMANCE_ON)('performance budgets on a large campaign', () => {
  it('times opening it with its notes listed', async () => {
    server = await bootTestServer({ campaign: 'none' });
    const headers = { [GM_COMPUTER_HEADER]: '1' };
    const large = await buildLargeCampaign(server.server.url, TEST_GM_KEY, headers);
    const gm = new TestClient(server.server.url, 'gm');
    await gm.gmSession();
    const open = (id: string) => gm.post(`/api/v1/campaigns/${id}/open`, { view: 'gm', headers });
    // Another campaign takes the slot, so the large one is really opened again.
    const other = await gm.post('/api/v1/campaigns', {
      view: 'gm',
      headers,
      body: { name: 'Other' },
    });
    expect((await open((other.json as { data: { id: string } }).data.id)).status).toBe(204);

    const started = performance.now();
    const opened = await open(large.campaignId);
    // What the console reads first: without it nothing of the campaign is on screen.
    const index = await gm.get(`/api/v1/campaigns/${large.campaignId}/notes`);
    const took = Math.round(performance.now() - started);

    expect(opened.status).toBe(204);
    expect((index.json as { data: unknown[] }).data).toHaveLength(LARGE.notes);
    reportBudget('campaign open', took, OPEN_BUDGET_MS);
  }, 60_000);
});
