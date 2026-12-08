import { afterEach, describe, expect, it } from 'vitest';
import { appendFileSync, cpSync, existsSync, mkdirSync, renameSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { expectNoSecret, fictionalPackDir } from '@innboard/test-utils';
import {
  bootTestServer,
  gmClientFor,
  gmComputerClientFor,
  openSocket,
  TestClient,
  until,
  type Listening,
  type TestServer,
} from '../../src/harness/test-server.js';
import { markPackConfirmedHere } from '../../src/campaign-folders.js';

/*
 * A campaign folder's pack code runs on this computer only after the GM confirms it (ticket audit-fixes/06, ADR-032):
 * the answer is the installation's, never the folder's, and no table device ever learns it.
 */

const servers: TestServer[] = [];
const sockets: Listening[] = [];
afterEach(async () => {
  for (const { socket } of sockets.splice(0)) socket.close();
  while (servers.length > 0) await servers.pop()!.close();
});

interface Entry {
  id: string;
  path: string;
  hasPack: boolean;
  packConfirmed: boolean;
}

/** A campaign folder with the fictional pack, made elsewhere: the pack writes a file when its code runs. */
async function foreignCampaign() {
  const test = await bootTestServer({ campaign: 'none' });
  servers.push(test);
  const library = await gmComputerClientFor(test.server.url);
  const made = await library.post('/api/v1/campaigns', { body: { name: 'Elsewhere' }, view: 'gm' });
  const id = (made.json as { data: { id: string } }).data.id;
  const entries = async () =>
    ((await library.get('/api/v1/campaigns')).json as { data: Entry[] }).data;
  const path = (await entries()).find((entry) => entry.id === id)!.path;
  // Moved out of the data folder and added back: to the library it is now a folder from elsewhere.
  await library.post(`/api/v1/campaigns/${id}/forget`, { view: 'gm' });
  const folder = join(test.dir, 'elsewhere');
  mkdirSync(folder);
  const moved = join(folder, 'saga');
  renameSync(path, moved);
  cpSync(fictionalPackDir, join(moved, 'pack'), { recursive: true });
  const ran = join(test.dir, 'pack-ran');
  appendFileSync(
    join(moved, 'pack', 'index.js'),
    `\nimport { writeFileSync } from 'node:fs';\nwriteFileSync(${JSON.stringify(ran)}, 'ran');\n`,
  );
  const add = () =>
    library.post('/api/v1/campaigns/add-folder', { body: { path: moved }, view: 'gm' });
  return { test, library, id, moved, ran, entries, add };
}

describe("the GM confirms a campaign's pack code before it runs", () => {
  it('opens an unconfirmed campaign without running its pack, then runs it once confirmed', async () => {
    const c = await foreignCampaign();
    expect((await c.add()).status).toBe(201);
    expect((await c.entries()).find((e) => e.id === c.id)).toMatchObject({
      hasPack: true,
      packConfirmed: false,
    });

    expect((await c.library.post(`/api/v1/campaigns/${c.id}/open`, { view: 'gm' })).status).toBe(
      204,
    );
    expect(existsSync(c.ran), 'the pack code must not have run').toBe(false);
    const gm = await gmClientFor(c.test.server.url);
    const dungeon = (
      (await gm.post('/api/v1/dungeons', { body: { name: 'Keep' }, view: 'gm' })).json as {
        data: { id: string };
      }
    ).data.id;
    const drawn = () =>
      gm.post('/api/v1/maps/drawn', {
        body: { name: 'Hall', caption: '', dungeonId: dungeon, drawingRef: 'fictional/rooms' },
        view: 'gm',
      });
    expect((await drawn()).status, 'a drawn map is not available yet').not.toBe(201);
    // The campaign is usable for image maps: its own routes answer.
    expect((await gm.get('/api/v1/maps')).status).toBe(200);

    // Nothing of this reaches a table device.
    const lan = await c.test.startSession();
    const tablet = new TestClient(lan, 'tablet');
    await tablet.join();
    const devices = (await gm.get('/api/v1/devices')).json as { data: Array<{ id: string }> };
    await gm.post(`/api/v1/devices/${devices.data[0]!.id}/assign`, {
      body: { deviceClass: 'INTERACTIVE' },
      view: 'gm',
    });
    const socket = await openSocket(lan, 'interactive', tablet);
    sockets.push(socket);
    await until(() => socket.snapshots.length > 0, 'the tablet snapshot');
    for (const secret of [c.moved, 'packConfirmed', 'hasPack'])
      expectNoSecret(secret, [{ label: 'the tablet snapshot', payload: socket.snapshots }]);
    expect((await gm.post('/api/v1/session/stop', { view: 'gm' })).status).toBe(200);

    expect(
      (await c.library.post(`/api/v1/campaigns/${c.id}/confirm-pack`, { view: 'gm' })).status,
    ).toBe(204);
    expect(existsSync(c.ran), 'confirmed: the pack code runs').toBe(true);
    expect((await drawn()).status).toBe(201);
    expect((await c.entries()).find((e) => e.id === c.id)!.packConfirmed).toBe(true);
  });

  it('counts a folder this installation marked as confirmed, and asks for one marked by another', async () => {
    const mine = await foreignCampaign();
    markPackConfirmedHere(mine.moved, mine.test.config.dataDir);
    expect((await mine.add()).status).toBe(201);
    expect((await mine.entries()).find((e) => e.id === mine.id)!.packConfirmed).toBe(true);

    const theirs = await foreignCampaign();
    const other = join(theirs.test.dir, 'another-computer');
    mkdirSync(other);
    markPackConfirmedHere(theirs.moved, other);
    expect((await theirs.add()).status).toBe(201);
    expect((await theirs.entries()).find((e) => e.id === theirs.id)!.packConfirmed).toBe(false);
  });

  it('asks again when a confirmed campaign is located elsewhere, unless this computer marked that folder', async () => {
    const c = await foreignCampaign();
    await c.add();
    await c.library.post(`/api/v1/campaigns/${c.id}/confirm-pack`, { view: 'gm' });
    const locate = (path: string) =>
      c.library.post(`/api/v1/campaigns/${c.id}/locate`, { body: { path }, view: 'gm' });
    const confirmed = async () => (await c.entries()).find((e) => e.id === c.id)!.packConfirmed;
    const copy = join(c.test.dir, 'copy');
    cpSync(c.moved, copy, { recursive: true });

    expect((await locate(copy)).status).toBe(204);
    expect(await confirmed()).toBe(false);
    await c.library.post(`/api/v1/campaigns/${c.id}/open`, { view: 'gm' });
    expect(existsSync(c.ran), 'the pack code of the new folder must not have run').toBe(false);

    await c.library.post('/api/v1/campaigns/close', { view: 'gm' });
    markPackConfirmedHere(c.moved, c.test.config.dataDir);
    expect((await locate(c.moved)).status).toBe(204);
    expect(await confirmed()).toBe(true);
  });

  it('is not fooled by a marker that is a link to this computer own id (threat C3)', async () => {
    const c = await foreignCampaign();
    symlinkSync(join(c.test.config.dataDir, 'installation-id'), join(c.moved, '.pack-confirmed'));
    await c.add();
    expect((await c.entries()).find((e) => e.id === c.id)!.packConfirmed).toBe(false);
  });

  it('never asks for a campaign created here', async () => {
    const test = await bootTestServer({ campaign: 'none' });
    servers.push(test);
    const library = await gmComputerClientFor(test.server.url);
    await library.post('/api/v1/campaigns', { body: { name: 'Mine' }, view: 'gm' });
    const [entry] = ((await library.get('/api/v1/campaigns')).json as { data: Entry[] }).data;
    expect(entry).toMatchObject({ hasPack: false, packConfirmed: true });
  });
});
