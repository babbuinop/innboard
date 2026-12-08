import { afterEach, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { openDatabase } from '@innboard/database';
import { pngBytes } from '@innboard/test-utils';
import { ARCHIVE_LIMITS } from '../../src/campaign-archive.js';
import {
  bootTestServer,
  gmClientFor,
  gmComputerClientFor,
  TestClient,
  type TestServer,
} from '../../src/harness/test-server.js';
import { MANIFEST, removeZips, zipOf } from '../support/zip.js';

/*
 * Export and import (release 0.10, ADR-038), driven from outside: HTTP calls, and the files in the data folder.
 */

const servers: TestServer[] = [];
const limits = { ...ARCHIVE_LIMITS };
afterEach(async () => {
  Object.assign(ARCHIVE_LIMITS, limits);
  for (const server of servers.splice(0).reverse()) await server.close();
  removeZips();
});

type Entry = { id: string; path: string; hasPack: boolean; packConfirmed: boolean };

async function boot() {
  const test = await bootTestServer();
  servers.push(test);
  const gm = await gmComputerClientFor(test.server.url);
  const library = async () => ((await gm.get('/api/v1/campaigns')).json as { data: Entry[] }).data;
  const id = (await library())[0]!.id;
  const exportRoute = `/api/v1/campaigns/${id}/export`;
  const exportNow = () => gm.post(exportRoute, { view: 'gm' });
  const importZip = (bytes: Uint8Array, client = gm) =>
    client.post('/api/v1/campaigns/import', {
      bytes,
      contentType: 'application/zip',
      view: 'gm',
    });
  /** Everything an import could leave behind. */
  const written = async () => ({
    campaigns: readdirSync(join(test.config.dataDir, 'campaigns')).sort(),
    temporary: readdirSync(test.config.dataDir).filter((name) => name.startsWith('.')),
    library: (await library()).map((entry) => entry.id),
  });
  return { test, gm, id, library, exportRoute, exportNow, importZip, written };
}

/** Every file below `root`, with its bytes. */
const files = (root: string): Record<string, string> =>
  Object.fromEntries(
    readdirSync(root, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => {
        const path = join(entry.parentPath, entry.name);
        return [path.slice(root.length), readFileSync(path).toString('base64')];
      }),
  );

/** Every row of the campaign's own content. */
function rows(folder: string) {
  const database = openDatabase(join(folder, 'campaign.sqlite'));
  const tables = database.sqlite
    .prepare("select name from sqlite_master where type = 'table' and name != 'campaign'")
    .pluck()
    .all() as string[];
  const found: Record<string, unknown[]> = Object.fromEntries(
    tables.map((name) => [name, database.sqlite.prepare(`select * from "${name}"`).all()]),
  );
  database.close();
  return found;
}

describe('export and import', () => {
  it('makes a second campaign: new id, same content, pack code unconfirmed', async () => {
    const here = await boot();
    const picture = { bytes: pngBytes(70, 70, () => [9, 0, 0]), view: 'gm' as const };
    const dungeon = await here.gm.post('/api/v1/dungeons', { body: { name: 'Keep' }, view: 'gm' });
    const dungeonId = (dungeon.json as { data: { id: string } }).data.id;
    const map = await here.gm.post(`/api/v1/maps?name=Hall&dungeonId=${dungeonId}`, picture);
    expect(map.status, map.text).toBe(201);
    expect((await here.gm.post('/api/v1/handouts/image?title=Seal', picture)).status).toBe(201);
    const note = await here.gm.post('/api/v1/notes', {
      body: { name: 'Prologue', kind: 'session-script', language: 'en' },
      view: 'gm',
    });
    expect(note.status, note.text).toBe(201);
    const original = here.test.campaignDir();
    mkdirSync(join(original, 'pack'));
    writeFileSync(join(original, 'pack', 'index.js'), 'export function drawings() {}');

    const exported = await here.exportNow();
    expect(exported.status).toBe(200);
    expect(exported.headers.get('content-disposition')).toContain('2026-11-23.zip');
    const imported = await here.importZip(exported.bytes);
    expect(imported.status, imported.text).toBe(201);

    const entries = await here.library();
    expect(entries).toHaveLength(2);
    const copy = entries.find((entry) => entry.id !== here.id)!;
    expect(copy.id).toBe((imported.json as { data: { id: string } }).data.id);
    expect(copy).toMatchObject({ hasPack: true, packConfirmed: false });
    expect(copy.path.startsWith(join(here.test.config.dataDir, 'campaigns'))).toBe(true);
    for (const folder of ['notes', 'assets', 'pack'])
      expect(files(join(copy.path, folder)), folder).toEqual(files(join(original, folder)));
    expect(existsSync(join(copy.path, '.pack-confirmed'))).toBe(false);
    const content = rows(copy.path);
    expect(content).toEqual(rows(original));
    expect(content.maps).toHaveLength(1);
    const opened = await here.gm.post(`/api/v1/campaigns/${copy.id}/open`, { view: 'gm' });
    expect(opened.status).toBe(204);
    expect((await here.written()).temporary).toEqual([]);
  });

  it('refuses each bad archive and leaves no folder and no library entry', async () => {
    const here = await boot();
    const good = (await here.exportNow()).bytes;
    await here.gm.post(`/api/v1/campaigns/${here.id}/backups`, { view: 'gm' });
    const backups = join(here.test.config.dataDir, 'backups', here.id);
    const name = readdirSync(backups).find((file) => file.endsWith('.zip'))!;
    const manifest = { ...MANIFEST, kind: 'export', schemaVersion: 1 };
    const crafted = async (...input: Parameters<typeof zipOf>) =>
      readFileSync((await zipOf(...input)).zip);
    const before = await here.written();

    const refusals: Array<[string, Uint8Array]> = [
      ['UNSAFE_PATH', await crafted({ '../escaped': 'x' }, { manifest })],
      ['SYMLINK', await crafted({}, { manifest, symlink: 'link' })],
      ['BAD_NAME', await crafted({ 'notes/a:b.md': 'x' }, { manifest })],
      ['TOO_NEW', await crafted({}, { manifest: { ...manifest, schemaVersion: 9999 } })],
      ['NO_MANIFEST', await crafted({ a: '' }, { manifest: null })],
      ['NOT_AN_EXPORT', readFileSync(join(backups, name))],
      ['UNREADABLE', await crafted({ 'campaign.sqlite': 'not a database' }, { manifest })],
      ['UNREADABLE', Buffer.from('not a zip')],
    ];
    for (const [code, bytes] of refusals) {
      const reply = await here.importZip(bytes);
      expect(reply.status, code).toBe(422);
      expect(reply.text).toContain(code);
      expect(await here.written(), code).toEqual(before);
    }
    ARCHIVE_LIMITS.bytes = good.length - 1;
    expect((await here.importZip(good)).text).toContain('TOO_LARGE');
    expect(await here.written()).toEqual(before);
  });

  it.skipIf(process.platform === 'win32')(
    'refuses an export while a name on disk would not travel, naming it',
    async () => {
      const here = await boot();
      mkdirSync(join(here.test.campaignDir(), 'notes'), { recursive: true });
      const bad = join(here.test.campaignDir(), 'notes', 'a:b.md');
      writeFileSync(bad, '');
      const reply = await here.exportNow();
      expect(reply.status).toBe(409);
      expect(reply.text).toContain('UNPORTABLE_NAMES');
      expect(reply.text).toContain('notes/a:b.md');
      rmSync(bad);
      expect((await here.exportNow()).status).toBe(200);
    },
  );

  it('no table device and no LAN request reaches export or import', async () => {
    const here = await boot();
    const good = (await here.exportNow()).bytes;
    const lan = await here.test.startSession();
    const phone = new TestClient(lan, 'phone');
    await phone.join();
    const overLan = await gmClientFor(here.test.server.url, 'gm over the LAN');
    const before = await here.written();
    for (const [who, client] of Object.entries({ phone, overLan })) {
      expect((await client.post(here.exportRoute, { view: 'gm' })).status, who).toBe(403);
      expect((await here.importZip(good, client)).status, who).toBe(403);
    }
    expect((await phone.get(here.exportRoute)).text.startsWith('PK')).toBe(false);
    expect(await here.written()).toEqual(before);
  });
});
