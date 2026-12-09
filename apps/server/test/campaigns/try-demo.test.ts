import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { writeDemoExports } from '../../src/harness/demo-exports.js';
import {
  bootTestServer,
  gmClientFor,
  gmComputerClientFor,
  type TestServer,
} from '../../src/harness/test-server.js';

/* Try the demo campaign (spec 1.0 "The Demo Table"): a copy made from the export the build ships. */

const demoDir = mkdtempSync(join(tmpdir(), 'innboard-demo-exports-'));
const broken = mkdtempSync(join(tmpdir(), 'innboard-demo-broken-'));
const servers: TestServer[] = [];
beforeAll(() => writeDemoExports(demoDir), 60_000);
afterAll(() => {
  for (const dir of [demoDir, broken]) rmSync(dir, { recursive: true, force: true });
});
afterEach(async () => {
  for (const server of servers.splice(0)) await server.close();
});

type Entry = { id: string; name: string; open: boolean; packConfirmed: boolean; hasPack: boolean };

async function boot(from = demoDir) {
  const test = await bootTestServer({ campaign: 'none', demoDir: from });
  servers.push(test);
  const gm = await gmComputerClientFor(test.server.url);
  const get = async <T>(path: string) =>
    ((await gm.get(path, { exact: true })).json as { data: T }).data;
  const library = () => get<Entry[]>('/api/v1/campaigns');
  const tried = async () => (await get<{ tried: boolean }>('/api/v1/campaigns/demo')).tried;
  const tryDemo = (language = 'en', client = gm) =>
    client.post('/api/v1/campaigns/demo', { body: { language }, view: 'gm' });
  const folders = () => {
    const root = join(test.config.dataDir, 'campaigns');
    return readdirSync(root);
  };
  return { test, gm, get, library, tried, tryDemo, folders };
}

describe('try the demo campaign', () => {
  it.each([
    ['en', true],
    ['it', false],
  ])('opens a ready copy in %s, with its pack on', async (language, english) => {
    const here = await boot();
    expect(await here.tried()).toBe(false);

    const reply = await here.tryDemo(language);

    expect(reply.status).toBe(201);
    const [copy, ...others] = await here.library();
    expect(others).toEqual([]);
    expect(copy).toMatchObject({ open: true, hasPack: true, packConfirmed: true });
    expect(copy!.name === 'Demo campaign').toBe(english);
    expect(await here.tried()).toBe(true);
    const scope = `/api/v1/campaigns/${copy!.id}`;
    const maps = await here.get<{ activeMapId: string | null }>(`${scope}/maps`);
    expect(maps.activeMapId).not.toBeNull();
    expect(JSON.stringify(maps)).toContain('"hidden":true');
    expect(JSON.stringify(maps)).not.toContain('"error":"');
    const tokens = JSON.stringify(await here.get(`${scope}/token-definitions`));
    expect(tokens).toContain('"hidden":true');
    const handouts = JSON.stringify(await here.get(`${scope}/handouts`));
    expect(handouts).toContain('PUBLISHED');
    expect(handouts).toContain('DRAFT');
    await here.test.startSession();
  });

  it('makes a second, numbered copy and leaves the first alone', async () => {
    const here = await boot();
    await here.tryDemo();
    const first = (await here.library())[0]!;

    expect((await here.tryDemo()).status).toBe(201);

    const library = await here.library();
    expect(library.map((entry) => entry.name).sort()).toEqual(['Demo campaign', 'Demo campaign 2']);
    expect(library.find((entry) => entry.open)!.name).toBe('Demo campaign 2');
    expect(library.find((entry) => entry.id === first.id)!.name).toBe('Demo campaign');
    expect(here.folders().sort()).toEqual(['Demo campaign', 'Demo campaign 2']);
  });

  it('does not lend its pack confirmation to the same export imported by hand', async () => {
    const here = await boot();

    await here.gm.post('/api/v1/campaigns/import', {
      bytes: readFileSync(join(demoDir, 'demo-en.zip')),
      contentType: 'application/zip',
      view: 'gm',
    });

    expect((await here.library())[0]).toMatchObject({ hasPack: true, packConfirmed: false });
  });

  it('is refused during a session, from the LAN, and for an unknown language', async () => {
    const here = await boot();
    const lan = await gmClientFor(here.test.server.url);
    expect((await here.tryDemo('en', lan)).status).toBe(403);
    expect((await here.tryDemo('../en')).status).toBe(400);
    expect(await here.library()).toEqual([]);

    await here.tryDemo();
    await here.test.startSession();
    const refused = await here.tryDemo();
    expect(refused.status).toBe(409);
    expect(refused.json).toMatchObject({ error: { code: 'SESSION_RUNNING' } });
    expect(await here.library()).toHaveLength(1);
  });

  it('leaves nothing when the export cannot be read', async () => {
    writeFileSync(join(broken, 'demo-en.zip'), 'not a zip');
    const here = await boot(broken);

    expect((await here.tryDemo()).status).toBe(422);

    expect(await here.library()).toEqual([]);
    expect(await here.tried()).toBe(false);
  });

  it('keeps the campaign that was open when it fails', async () => {
    const here = await boot();
    await here.tryDemo();
    const [first] = await here.library();
    rmSync(join(here.test.config.dataDir, 'demo-tried'));
    mkdirSync(join(here.test.config.dataDir, 'demo-tried'));

    expect((await here.tryDemo()).status).toBe(500);

    expect(await here.library()).toMatchObject([{ id: first!.id, open: true }]);
  });

  it('answers 404 where no export is shipped', async () => {
    const here = await boot(join(broken, 'nothing-here'));
    expect((await here.tryDemo()).status).toBe(404);
  });

  it('leaves nothing when it fails after the campaign is in place', async () => {
    const here = await boot();
    // The last step, remembering the demo was tried, cannot write over a folder.
    mkdirSync(join(here.test.config.dataDir, 'demo-tried'));

    expect((await here.tryDemo()).status).toBe(500);

    expect(await here.library()).toEqual([]);
    expect(here.folders()).toEqual([]);
    expect(await here.tried()).toBe(false);
  });
});
