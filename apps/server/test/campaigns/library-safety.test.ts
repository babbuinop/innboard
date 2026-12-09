import { afterEach, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  errorEnvelopeSchema,
  gmDevicesResponseSchema,
  gmMapsModuleSchema,
} from '@innboard/contracts';
import { pngBytes } from '@innboard/test-utils';
import { defaultCampaignMigrationsFolder, openDatabase } from '@innboard/database';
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
import { extractArchive } from '../../src/campaign-archive.js';

/*
 * Add from folder, and a library that cannot hurt a campaign (studio ticket 06, ADR-030, API §8): adding, locating,
 * forgetting and renaming, the version checks, the lock, and the library answering only on the GM's own computer.
 * Driven from outside: HTTP calls, the GM's snapshot, and what is on disk.
 */

const servers: TestServer[] = [];
const sockets: Listening[] = [];
const scratch: string[] = [];

afterEach(async () => {
  for (const listening of sockets.splice(0)) listening.socket.close();
  for (const server of servers.splice(0).reverse()) await server.close();
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const errorOf = (reply: { json: unknown }) => errorEnvelopeSchema.parse(reply.json).error;
const idOf = (reply: { json: unknown }) => (reply.json as { data: { id: string } }).data.id;
const NOBODY = '00000000-0000-4000-8000-000000000000';

interface LibraryEntry {
  id: string;
  name: string;
  path: string;
  open: boolean;
  lastOpenedAt: string | null;
  availability: string;
}

/** A server (its own data folder: one InnBoard) with the GM on its own computer. */
async function boot(options: Parameters<typeof bootTestServer>[0] = {}) {
  const test = await bootTestServer({ campaign: 'none', ...options });
  servers.push(test);
  return withGm(test, await gmComputerClientFor(test.server.url));
}

function withGm(test: TestServer, gm: TestClient) {
  const library = async (): Promise<LibraryEntry[]> => {
    const reply = await gm.get('/api/v1/campaigns');
    expect(reply.status).toBe(200);
    return (reply.json as { data: LibraryEntry[] }).data;
  };
  return {
    test,
    gm,
    library,
    create: (name: unknown) => gm.post('/api/v1/campaigns', { body: { name }, view: 'gm' }),
    add: (path: unknown) => gm.post('/api/v1/campaigns/add-folder', { body: { path }, view: 'gm' }),
    locate: (id: string, path: unknown) =>
      gm.post(`/api/v1/campaigns/${id}/locate`, { body: { path }, view: 'gm' }),
    forget: (id: string) => gm.post(`/api/v1/campaigns/${id}/forget`, { view: 'gm' }),
    rename: (id: string, name: unknown) =>
      gm.patch(`/api/v1/campaigns/${id}`, { body: { name }, view: 'gm' }),
    open: (id: string) => gm.post(`/api/v1/campaigns/${id}/open`, { view: 'gm' }),
    close: () => gm.post('/api/v1/campaigns/close', { view: 'gm' }),
    campaignsDir: join(test.config.dataDir, 'campaigns'),
  };
}

/** Stops the server but keeps its data folder (`TestServer.close` would remove it). */
const stop = (test: TestServer) => test.server.close();

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'innboard-library-'));
  scratch.push(dir);
  return dir;
}

/** Every file under a folder with its hash: to prove a refusal touched nothing. */
function fingerprint(folder: string): Record<string, string> {
  const found: Record<string, string> = {};
  const walk = (dir: string, prefix: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path, `${prefix}${entry.name}/`);
      else
        found[`${prefix}${entry.name}`] = createHash('sha256')
          .update(readFileSync(path))
          .digest('hex');
    }
  };
  walk(folder, '');
  return found;
}

/** A campaign made on another InnBoard and closed there, so its folder is free to be added here. */
async function madeElsewhere(name: string, dungeon?: string) {
  const origin = await boot();
  const id = idOf(await origin.create(name));
  await origin.open(id);
  if (dungeon) {
    expect(
      (await origin.gm.post('/api/v1/dungeons', { body: { name: dungeon }, view: 'gm' })).status,
    ).toBe(201);
  }
  await origin.close();
  const entry = (await origin.library()).find((row) => row.id === id)!;
  return { origin, id, path: entry.path };
}

const dungeonsOf = async (gm: TestClient) =>
  gmMapsModuleSchema
    .parse(((await gm.get('/api/v1/maps')).json as { data: unknown }).data)
    .dungeons.map((dungeon) => dungeon.name);

describe('adding a campaign folder', () => {
  it('adds a folder from anywhere on disk, with the name it carries, and opens it @check-10', async () => {
    const { path, id } = await madeElsewhere('Forgotten Keep', 'Cellar');
    const here = await boot();

    const added = await here.add(path);
    expect(added.status).toBe(201);
    expect(idOf(added)).toBe(id);
    expect(await here.library()).toEqual([
      expect.objectContaining({
        id,
        name: 'Forgotten Keep',
        path,
        open: false,
        availability: 'AVAILABLE',
      }),
    ]);

    expect((await here.open(id)).status).toBe(204);
    expect(await dungeonsOf(here.gm)).toEqual(['Cellar']);
  });

  it('refuses a path that is not a folder, or a folder that is not a campaign, and changes nothing', async () => {
    const here = await boot();
    const dir = tempDir();
    const file = join(dir, 'notes.txt');
    writeFileSync(file, 'mine');
    const plain = join(dir, 'Plain folder');
    mkdirSync(plain);
    writeFileSync(join(plain, 'notes.txt'), 'mine');
    const fakeDatabase = join(dir, 'Fake');
    mkdirSync(fakeDatabase);
    writeFileSync(join(fakeDatabase, 'campaign.sqlite'), 'this is not a database');
    const before = [fingerprint(plain), fingerprint(fakeDatabase)];

    for (const [path, detail] of [
      [join(dir, 'nothing-here'), 'NOT_A_FOLDER'],
      [file, 'NOT_A_FOLDER'],
      [plain, 'NOT_A_CAMPAIGN'],
      [fakeDatabase, 'NOT_A_CAMPAIGN'],
    ] as const) {
      const reply = await here.add(path);
      expect(reply.status, path).toBe(422);
      expect(errorOf(reply), path).toMatchObject({
        code: 'CAMPAIGN_FOLDER_INVALID',
        details: [{ code: detail }],
      });
    }

    expect(await here.library()).toEqual([]);
    expect([fingerprint(plain), fingerprint(fakeDatabase)]).toEqual(before);
  });

  it('refuses a bad path as a validation error', async () => {
    const here = await boot();
    for (const path of ['', '   ', 'relative/folder', '/tmp/with\0nul', 42, null]) {
      const reply = await here.add(path);
      expect([reply.status, errorOf(reply).code], String(path)).toEqual([400, 'VALIDATION_ERROR']);
    }
    const missing = await here.gm.post('/api/v1/campaigns/add-folder', { body: {}, view: 'gm' });
    expect([missing.status, errorOf(missing).code]).toEqual([400, 'VALIDATION_ERROR']);
    expect(await here.library()).toEqual([]);
  });

  it('refuses a copy of a campaign already in the library, naming the entry that has it', async () => {
    const here = await boot();
    const id = idOf(await here.create('Original'));
    const original = (await here.library())[0]!.path;
    const copy = join(tempDir(), 'Backup of Original');
    cpSync(original, copy, { recursive: true });
    const before = fingerprint(copy);

    const reply = await here.add(copy);
    expect(reply.status).toBe(409);
    expect(errorOf(reply)).toMatchObject({
      code: 'CAMPAIGN_ALREADY_IN_LIBRARY',
      details: [{ code: 'ALREADY_IN_LIBRARY', params: { id, name: 'Original' } }],
    });
    // The same folder twice is the same refusal.
    expect(errorOf(await here.add(original)).code).toBe('CAMPAIGN_ALREADY_IN_LIBRARY');

    expect(await here.library()).toHaveLength(1);
    expect(fingerprint(copy)).toEqual(before);
  });
});

describe('a folder that moved: Locate…', () => {
  it('shows it missing with its last name, and points it at its new folder', async () => {
    const here = await boot();
    const id = idOf(await here.create('Wanderer'));
    await here.open(id);
    expect(
      (await here.gm.post('/api/v1/dungeons', { body: { name: 'Road' }, view: 'gm' })).status,
    ).toBe(201);
    await here.close();
    const old = (await here.library())[0]!.path;
    const newHome = join(tempDir(), 'Somewhere else');
    renameSync(old, newHome);

    expect(await here.library()).toEqual([
      expect.objectContaining({ id, name: 'Wanderer', path: old, availability: 'MISSING' }),
    ]);

    expect((await here.locate(id, newHome)).status).toBe(204);
    expect(await here.library()).toEqual([
      expect.objectContaining({ id, name: 'Wanderer', path: newHome, availability: 'AVAILABLE' }),
    ]);
    expect((await here.open(id)).status).toBe(204);
    expect(await dungeonsOf(here.gm)).toEqual(['Road']);
  });

  it('refuses a folder holding another campaign, or none, or nothing, and changes nothing', async () => {
    const here = await boot();
    const lost = idOf(await here.create('Lost'));
    const other = idOf(await here.create('Other'));
    const entries = await here.library();
    const lostPath = entries.find((row) => row.id === lost)!.path;
    const otherPath = entries.find((row) => row.id === other)!.path;
    renameSync(lostPath, `${lostPath} (moved)`);
    const plain = join(tempDir(), 'Plain');
    mkdirSync(plain);
    const before = await here.library();
    const otherBefore = fingerprint(otherPath);

    const wrong = await here.locate(lost, otherPath);
    expect(wrong.status).toBe(422);
    expect(errorOf(wrong)).toMatchObject({
      code: 'CAMPAIGN_FOLDER_INVALID',
      details: [{ code: 'NOT_THIS_CAMPAIGN' }],
    });
    for (const [path, detail] of [
      [plain, 'NOT_A_CAMPAIGN'],
      [join(plain, 'nothing'), 'NOT_A_FOLDER'],
    ] as const) {
      const reply = await here.locate(lost, path);
      expect(errorOf(reply).details, path).toEqual([{ code: detail }]);
    }
    const unknown = await here.locate(NOBODY, otherPath);
    expect([unknown.status, errorOf(unknown).code]).toEqual([404, 'CAMPAIGN_NOT_FOUND']);
    const bad = await here.locate(lost, 'relative');
    expect([bad.status, errorOf(bad).code]).toEqual([400, 'VALIDATION_ERROR']);

    expect(await here.library()).toEqual(before);
    expect(fingerprint(otherPath)).toEqual(otherBefore);
  });
});

describe('removing from the library', () => {
  it('forgets the path and deletes nothing on disk', async () => {
    const here = await boot();
    const id = idOf(await here.create('Keepsake'));
    const path = (await here.library())[0]!.path;
    const before = fingerprint(path);

    expect((await here.forget(id)).status).toBe(204);
    expect(await here.library()).toEqual([]);
    expect(fingerprint(path)).toEqual(before);

    const again = await here.forget(id);
    expect([again.status, errorOf(again).code]).toEqual([404, 'CAMPAIGN_NOT_FOUND']);
    // It can be added back, as it was.
    expect(idOf(await here.add(path))).toBe(id);
  });

  it('closes the open campaign first, and lets go of its lock', async () => {
    const here = await boot();
    const id = idOf(await here.create('Open one'));
    await here.open(id);
    const path = (await here.library())[0]!.path;
    expect(existsSync(join(path, 'campaign.lock'))).toBe(true);

    expect((await here.forget(id)).status).toBe(204);
    // Closed and forgotten: nothing is open, and its id is no longer in the library.
    expect(await here.library()).toEqual([]);
    expect(errorOf(await here.gm.get(`/api/v1/campaigns/${id}/maps`, { exact: true })).code).toBe(
      'CAMPAIGN_NOT_FOUND',
    );
    expect(existsSync(join(path, 'campaign.lock'))).toBe(false);
    expect(existsSync(join(path, 'campaign.sqlite'))).toBe(true);
  });
});

describe('renaming the open campaign', () => {
  it('renames it in the folder, the library and the GM snapshot, and keeps the name after a restart', async () => {
    const here = await boot();
    const listening = await openSocket(here.test.server.url, 'gm', here.gm);
    sockets.push(listening);
    const id = idOf(await here.create('Old name'));
    await here.open(id);

    expect((await here.rename(id, '  New name  ')).status).toBe(204);
    expect((await here.library())[0]).toMatchObject({ id, name: 'New name' });
    await until(
      () =>
        (listening.snapshots.at(-1)?.modules as { campaign?: { name?: string } }).campaign?.name ===
        'New name',
      'the renamed snapshot',
    );

    // The folder itself says it: at start-up the library takes the name from the folder.
    const restarted = await here.test.restart();
    servers.push(restarted);
    const gm = await gmComputerClientFor(restarted.server.url);
    const entries = ((await gm.get('/api/v1/campaigns')).json as { data: LibraryEntry[] }).data;
    expect(entries[0]).toMatchObject({ id, name: 'New name', open: true });
  });

  it('refuses a campaign that is not open, an unknown one and a bad name, and changes nothing', async () => {
    const here = await boot();
    const open = idOf(await here.create('Open'));
    const closed = idOf(await here.create('Closed'));
    await here.open(open);
    const before = await here.library();

    const notOpen = await here.rename(closed, 'Nope');
    expect([notOpen.status, errorOf(notOpen).code]).toEqual([409, 'CAMPAIGN_NOT_OPEN']);
    const unknown = await here.rename(NOBODY, 'Nope');
    expect([unknown.status, errorOf(unknown).code]).toEqual([404, 'CAMPAIGN_NOT_FOUND']);
    for (const name of ['', '   ', 'x'.repeat(121), 42]) {
      const reply = await here.rename(open, name);
      expect([reply.status, errorOf(reply).code], String(name)).toEqual([400, 'VALIDATION_ERROR']);
    }
    expect(await here.library()).toEqual(before);
  });
});

/** A copy of the campaign migrations with one more, so a campaign can be "older" or "newer" than the application. */
function migrationsWithOneMore(): string {
  const folder = join(tempDir(), 'campaign-migrations');
  cpSync(defaultCampaignMigrationsFolder(), folder, { recursive: true });
  const journalPath = join(folder, 'meta', '_journal.json');
  const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as {
    entries: Array<{
      idx: number;
      version: string;
      when: number;
      tag: string;
      breakpoints: boolean;
    }>;
  };
  const last = journal.entries.at(-1)!;
  const tag = `${String(last.idx + 1).padStart(4, '0')}_one_more`;
  journal.entries.push({
    idx: last.idx + 1,
    version: last.version,
    when: last.when + 1000,
    tag,
    breakpoints: true,
  });
  writeFileSync(journalPath, JSON.stringify(journal, null, 2));
  writeFileSync(
    join(folder, `${tag}.sql`),
    'CREATE TABLE `one_more` (`id` text PRIMARY KEY NOT NULL);\n',
  );
  return folder;
}

describe('versions', () => {
  it('refuses a campaign written by a newer InnBoard, untouched, whether adding or opening', async () => {
    const newer = migrationsWithOneMore();
    const writer = await boot({ campaignMigrationsFolder: newer });
    const id = idOf(await writer.create('From the future'));
    const path = (await writer.library())[0]!.path;
    const before = fingerprint(path);

    // An older InnBoard adds nothing it cannot read.
    const older = await boot();
    const add = await older.add(path);
    expect(add.status).toBe(409);
    expect(errorOf(add)).toMatchObject({
      code: 'CAMPAIGN_UNAVAILABLE',
      details: [{ code: 'TOO_NEW' }],
    });
    expect(await older.library()).toEqual([]);

    // Already in the library when the application went back a version, the entry says why it cannot open.
    await stop(writer.test);
    const downgraded = await bootTestServer({ dir: writer.test.dir, campaign: 'none' });
    servers.push(downgraded);
    const gm = await gmComputerClientFor(downgraded.server.url);
    const entries = ((await gm.get('/api/v1/campaigns')).json as { data: LibraryEntry[] }).data;
    expect(entries).toMatchObject([{ id, availability: 'TOO_NEW' }]);
    const refused = await gm.post(`/api/v1/campaigns/${id}/open`, { view: 'gm' });
    expect(refused.status).toBe(409);
    expect(errorOf(refused)).toMatchObject({
      code: 'CAMPAIGN_UNAVAILABLE',
      details: [{ code: 'TOO_NEW' }],
    });
    expect(fingerprint(path)).toEqual(before);
    expect(existsSync(join(path, 'campaign.lock'))).toBe(false);
  });

  it('copies the database of an older campaign and then upgrades it when it opens', async () => {
    const old = await boot();
    const id = idOf(await old.create('Aged'));
    await old.open(id);
    expect(
      (await old.gm.post('/api/v1/dungeons', { body: { name: 'Kept through' }, view: 'gm' }))
        .status,
    ).toBe(201);
    await old.close();
    const path = (await old.library())[0]!.path;
    await stop(old.test);
    expect(readdirSync(path).filter((name) => name.includes('.bak-'))).toEqual([]);

    const upgraded = await bootTestServer({
      dir: old.test.dir,
      campaign: 'none',
      campaignMigrationsFolder: migrationsWithOneMore(),
    });
    servers.push(upgraded);
    const gm = await gmComputerClientFor(upgraded.server.url);
    expect((await gm.post(`/api/v1/campaigns/${id}/open`, { view: 'gm' })).status).toBe(204);

    // The copy is named after the version it holds: the application's own migrations, eight since the played scene marks arrived.
    expect(readdirSync(path).filter((name) => name.includes('.bak-'))).toEqual([
      'campaign.sqlite.bak-8',
    ]);
    expect(await dungeonsOf(gm)).toEqual(['Kept through']);

    // The copy is the database as it was: a folder made from it opens with the older application.
    const restored = join(tempDir(), 'restored');
    mkdirSync(restored);
    cpSync(join(path, 'campaign.sqlite.bak-8'), join(restored, 'campaign.sqlite'));
    cpSync(join(path, 'assets'), join(restored, 'assets'), { recursive: true });
    const here = await boot();
    expect((await here.add(restored)).status).toBe(201);
    expect((await here.library())[0]).toMatchObject({ id, availability: 'AVAILABLE' });
    expect((await here.open(id)).status).toBe(204);
    expect(await dungeonsOf(here.gm)).toEqual(['Kept through']);
  });

  /** A campaign closed by this release, and the same data folder under a release with one migration more. */
  async function aged() {
    const old = await boot();
    const id = idOf(await old.create('Aged'));
    await old.open(id);
    await old.close();
    const path = (await old.library())[0]!.path;
    await stop(old.test);
    const upgraded = await bootTestServer({
      dir: old.test.dir,
      campaign: 'none',
      campaignMigrationsFolder: migrationsWithOneMore(),
    });
    servers.push(upgraded);
    const gm = await gmComputerClientFor(upgraded.server.url);
    const backups = join(upgraded.config.dataDir, 'backups', id);
    return { id, path, backups, here: withGm(upgraded, gm) };
  }

  const versionOf = (file: string) => {
    const database = openDatabase(file);
    const version = database.sqlite.pragma('user_version', { simple: true });
    database.close();
    return version;
  };

  it('backs up an older campaign, as it was, before upgrading it', async () => {
    const { id, path, backups, here } = await aged();
    expect((await here.open(id)).status).toBe(204);

    const zips = readdirSync(backups).filter((name) => name.endsWith('.zip'));
    expect(zips).toEqual([expect.stringMatching(/ auto\.zip$/)]);
    const out = join(tempDir(), 'out');
    const manifest = await extractArchive(join(backups, zips[0]!), out, { schemaVersion: 1000 });
    expect(manifest).toMatchObject({ campaignId: id, schemaVersion: 8 });
    expect(versionOf(join(out, 'campaign.sqlite'))).toBe(8);

    await here.close();
    expect(versionOf(join(path, 'campaign.sqlite'))).toBe(9);
    // Current now: opening it again backs up nothing more.
    expect((await here.open(id)).status).toBe(204);
    expect(readdirSync(backups).filter((name) => name.endsWith('.zip'))).toEqual(zips);
  });

  it('refuses to open an older campaign it cannot back up, and leaves it as it was', async () => {
    const { id, path, backups, here } = await aged();
    mkdirSync(join(backups, '..'), { recursive: true });
    writeFileSync(backups, 'a file where the backup folder goes');
    const before = fingerprint(path);

    const refused = await here.open(id);
    expect(refused.status).toBe(409);
    expect(errorOf(refused)).toMatchObject({
      code: 'CAMPAIGN_UNAVAILABLE',
      details: [{ code: 'BACKUP_FAILED' }],
    });
    expect(fingerprint(path)).toEqual(before);
  });
});

const lockOf = (path: string) =>
  JSON.parse(readFileSync(join(path, 'campaign.lock'), 'utf8')) as {
    pid: number;
    installationId: string;
  };

/** A process id nobody holds: the id of a child that has already exited. */
function deadPid(): number {
  const child = spawnSync(process.execPath, ['-e', '0']);
  if (child.pid === undefined) throw new Error('Could not start a child process.');
  return child.pid;
}

describe('the lock', () => {
  it('is held while the campaign is open, and let go on close, on opening another and on quit', async () => {
    const here = await boot();
    const first = idOf(await here.create('First'));
    const second = idOf(await here.create('Second'));
    const firstPath = join(here.campaignsDir, 'First');
    const secondPath = join(here.campaignsDir, 'Second');

    await here.open(first);
    expect(lockOf(firstPath)).toEqual({ pid: process.pid, installationId: expect.any(String) });
    expect(existsSync(join(secondPath, 'campaign.lock'))).toBe(false);

    await here.open(second);
    expect(existsSync(join(firstPath, 'campaign.lock'))).toBe(false);
    expect(existsSync(join(secondPath, 'campaign.lock'))).toBe(true);

    await here.close();
    expect(existsSync(join(secondPath, 'campaign.lock'))).toBe(false);

    await here.open(first);
    expect(existsSync(join(firstPath, 'campaign.lock'))).toBe(true);
    await stop(here.test);
    expect(existsSync(join(firstPath, 'campaign.lock'))).toBe(false);
  });

  it('refuses a second InnBoard on the same folder, and shows it as locked', async () => {
    const holder = await boot();
    const id = idOf(await holder.create('Contended'));
    await holder.open(id);
    const path = (await holder.library())[0]!.path;
    const held = lockOf(path);

    const other = await boot();
    // Adding only reads the folder, so a locked campaign can be added, and says why it cannot be opened.
    expect((await other.add(path)).status).toBe(201);
    expect((await other.library())[0]).toMatchObject({ id, availability: 'LOCKED' });
    const refused = await other.open(id);
    expect(refused.status).toBe(409);
    expect(errorOf(refused)).toMatchObject({
      code: 'CAMPAIGN_UNAVAILABLE',
      details: [{ code: 'LOCKED' }],
    });
    expect(errorOf(await other.gm.get('/api/v1/maps')).code).toBe('CAMPAIGN_NOT_OPEN');
    // The holder's lock is as it was, and its own library still calls the campaign available.
    expect(lockOf(path)).toEqual(held);
    expect((await holder.library())[0]).toMatchObject({
      id,
      availability: 'AVAILABLE',
      open: true,
    });

    // Once the holder lets go, the other can open it.
    await holder.close();
    expect((await other.library())[0]!.availability).toBe('AVAILABLE');
    expect((await other.open(id)).status).toBe(204);
    expect(lockOf(path).installationId).not.toBe(held.installationId);
  });

  it('takes over a lock whose process is gone, and a lock nobody can read', async () => {
    const made = await madeElsewhere('Crashed');
    const here = await boot();
    await here.add(made.path);

    writeFileSync(
      join(made.path, 'campaign.lock'),
      JSON.stringify({ pid: deadPid(), installationId: 'a-crashed-installation' }),
    );
    expect((await here.library())[0]!.availability).toBe('AVAILABLE');
    expect((await here.open(made.id)).status).toBe(204);
    expect(lockOf(made.path).pid).toBe(process.pid);
    await here.close();

    writeFileSync(join(made.path, 'campaign.lock'), '{ half a lock');
    expect((await here.open(made.id)).status).toBe(204);
    expect(lockOf(made.path).pid).toBe(process.pid);
  });
});

describe('the library only answers on the GM’s own computer', () => {
  /** Every library route, as one call each. `id` is a real entry. */
  const routes = (id: string) =>
    [
      ['GET', '/api/v1/campaigns'],
      ['POST', '/api/v1/campaigns', { name: 'Sneaky' }],
      ['POST', '/api/v1/campaigns/add-folder', { path: tmpdir() }],
      ['POST', `/api/v1/campaigns/${id}/locate`, { path: tmpdir() }],
      ['POST', `/api/v1/campaigns/${id}/open`],
      ['POST', '/api/v1/campaigns/close'],
      ['POST', `/api/v1/campaigns/${id}/forget`],
      ['PATCH', `/api/v1/campaigns/${id}`, { name: 'Sneaky' }],
      ['PUT', `/api/v1/campaigns/${id}/description`, { description: 'Sneaky' }],
    ] as const;

  async function refusedTo(client: TestClient, id: string, view: string) {
    for (const [method, path, body] of routes(id)) {
      const reply = await client.request(method, path, { body, view });
      expect([reply.status, errorOf(reply).code], `${method} ${path}`).toEqual([403, 'FORBIDDEN']);
    }
  }

  it('refuses a console holding the GM key over the network, a phone, a tablet, a TV and a waiting device', async () => {
    const here = await boot();
    const id = idOf(await here.create('Private'));
    await here.open(id);
    const before = await here.library();
    const lan = await here.test.startSession();

    await refusedTo(await gmClientFor(here.test.server.url, 'console over the LAN'), id, 'gm');

    const devices = [
      ['phone', 'PLAYER', 'player'],
      ['tablet', 'INTERACTIVE', 'interactive'],
      ['tv', 'DISPLAY', 'display'],
    ] as const;
    for (const [label, deviceClass, view] of devices) {
      const client = new TestClient(lan, label);
      const shortId = await client.join();
      const deviceId = gmDevicesResponseSchema
        .parse((await here.gm.get('/api/v1/devices')).json)
        .data.find((device) => device.shortId === shortId)!.id;
      const assigned = await here.gm.post(`/api/v1/devices/${deviceId}/assign`, {
        body: { deviceClass },
        view: 'gm',
      });
      expect(assigned.status).toBe(200);
      await refusedTo(client, id, view);
    }

    const waiting = new TestClient(lan, 'waiting');
    await waiting.join();
    await refusedTo(waiting, id, 'join');

    expect(await here.library()).toEqual(before);
    expect(lockOf(before[0]!.path).pid).toBe(process.pid);
  });
});

/** Puts a link where a campaign has a file or a folder: to what was there, moved outside. */
function linkOut(path: string): string {
  const outside = join(tempDir(), 'outside');
  // Not a rename: Windows refuses to rename a folder while a file in it is still open, and rmSync retries.
  cpSync(path, outside, { recursive: true });
  rmSync(path, { recursive: true, maxRetries: 10 });
  symlinkSync(outside, path);
  return outside;
}

describe('links in a campaign folder are never followed (threat C3)', () => {
  it('serves no linked picture, from a linked file or a linked folder', async () => {
    const test = await bootTestServer();
    servers.push(test);
    const gm = await gmClientFor(test.server.url);
    const dungeonId = idOf(await gm.post('/api/v1/dungeons', { body: { name: 'D' }, view: 'gm' }));
    const mapId = idOf(
      await gm.post(`/api/v1/maps?name=M&dungeonId=${dungeonId}`, {
        bytes: pngBytes(140, 140, () => [1, 2, 3]),
        view: 'gm',
      }),
    );
    const image = () => gm.get(`/api/v1/maps/${mapId}/image`);
    const images = join(test.assetsDir(), 'images');
    expect((await image()).status).toBe(200);

    const file = join(images, readdirSync(images)[0]!);
    const outside = linkOut(file);
    expect((await image()).status, 'a linked picture').toBe(404);
    rmSync(file);
    renameSync(outside, file);

    linkOut(images);
    expect((await image()).status, 'a linked images folder').toBe(404);
    rmSync(images);
    mkdirSync(images);

    linkOut(test.assetsDir());
    expect((await image()).status, 'a linked assets folder').toBe(404);
  });

  it('neither reads nor writes through a linked notes folder', async () => {
    const test = await bootTestServer();
    servers.push(test);
    const gm = await gmClientFor(test.server.url);
    const outside = tempDir();
    writeFileSync(join(outside, 'private.md'), 'my diary');
    symlinkSync(outside, join(test.campaignDir(), 'notes'));

    expect((await gm.get('/api/v1/notes')).text).not.toContain('private');
    expect((await gm.get('/api/v1/notes/private')).text).not.toContain('my diary');
    const made = await gm.post('/api/v1/notes', {
      body: { name: 'New', kind: 'npc', language: 'en' },
      view: 'gm',
    });
    expect(made.status).toBe(400);
    expect(readdirSync(outside)).toEqual(['private.md']);
  });

  it('refuses a linked database, or a linked file beside it, when adding and when opening', async () => {
    const here = await boot();
    for (const name of ['campaign.sqlite', 'campaign.sqlite-wal']) {
      const { path, id } = await madeElsewhere(`Linked ${name.length}`);
      const file = join(path, name);
      if (!existsSync(file)) writeFileSync(file, '');
      const target = linkOut(file);
      expect(errorOf(await here.add(path)).code, name).toBe('CAMPAIGN_FOLDER_INVALID');
      rmSync(file);
      renameSync(target, file);
      expect((await here.add(path)).status, name).toBe(201);
      // Reading the database may have tidied the side file away.
      if (!existsSync(file)) writeFileSync(file, '');
      linkOut(file);
      expect((await here.open(id)).status, name).not.toBe(204);
    }
  });

  it('leaves the target of a linked upgrade copy untouched', async () => {
    const old = await boot();
    const id = idOf(await old.create('Old'));
    await old.close();
    const path = (await old.library())[0]!.path;
    await stop(old.test);
    const target = join(tempDir(), 'precious.txt');
    writeFileSync(target, 'precious');
    symlinkSync(target, join(path, 'campaign.sqlite.bak-8'));

    const upgraded = await bootTestServer({
      dir: old.test.dir,
      campaign: 'none',
      campaignMigrationsFolder: migrationsWithOneMore(),
    });
    servers.push(upgraded);
    const gm = await gmComputerClientFor(upgraded.server.url);
    expect((await gm.post(`/api/v1/campaigns/${id}/open`, { view: 'gm' })).status).toBe(204);
    expect(readFileSync(target, 'utf8')).toBe('precious');
    expect(lstatSync(join(path, 'campaign.sqlite.bak-8')).isSymbolicLink()).toBe(false);
  });
});

describe('a picture is served as a picture (threat C4)', () => {
  it('takes the type from the stored file, not from what the database says', async () => {
    const test = await bootTestServer();
    servers.push(test);
    const gm = await gmClientFor(test.server.url);
    const bytes = pngBytes(140, 140, () => [1, 2, 3]);
    const dungeonId = idOf(await gm.post('/api/v1/dungeons', { body: { name: 'D' }, view: 'gm' }));
    const map = idOf(
      await gm.post(`/api/v1/maps?name=M&dungeonId=${dungeonId}`, { bytes, view: 'gm' }),
    );
    const handout = idOf(await gm.post('/api/v1/handouts/image?title=H', { bytes, view: 'gm' }));
    const character = idOf(
      await gm.post('/api/v1/characters', { body: { name: 'Mira' }, view: 'gm' }),
    );
    await gm.put(`/api/v1/characters/${character}/portrait`, { bytes });

    const database = openDatabase(join(test.campaignDir(), 'campaign.sqlite'));
    database.sqlite.prepare("UPDATE assets SET mime_type = 'text/html'").run();
    database.close();
    const portrait = /[^"]*\/portraits\/[^"]+/.exec((await gm.get('/api/v1/characters')).text)?.[0];
    expect(portrait).toBeDefined();

    for (const path of [
      `/api/v1/maps/${map}/image`,
      `/api/v1/handouts/${handout}/image`,
      portrait!,
    ]) {
      const reply = await gm.get(path);
      expect(reply.status, path).toBe(200);
      expect(reply.headers.get('content-type'), path).toMatch(/^image\/(png|jpeg)$/);
    }
  });
});
