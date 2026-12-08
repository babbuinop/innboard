import { afterEach, describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { openDatabase } from '@innboard/database';
import { extractArchive, writeArchive, type ArchiveManifest } from '../../src/campaign-archive.js';
import {
  bootTestServer,
  gmClientFor,
  gmComputerClientFor,
  TestClient,
  until,
  type TestServer,
} from '../../src/harness/test-server.js';
import { pngBytes } from '@innboard/test-utils';

/*
 * Backups (release 0.10, ADR-038): at End session, at the launch that closes a session left open, and on demand.
 * Driven from outside: HTTP calls, and the files left in the data folder.
 */

const servers: TestServer[] = [];
const dirs: string[] = [];
afterEach(async () => {
  for (const server of servers.splice(0).reverse()) await server.close();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

async function boot() {
  const test = await bootTestServer();
  servers.push(test);
  const gm = await gmComputerClientFor(test.server.url);
  const library = (await gm.get('/api/v1/campaigns')).json as { data: Array<{ id: string }> };
  const id = library.data[0]!.id;
  const backups = join(test.config.dataDir, 'backups', id);
  const zips = () =>
    existsSync(backups)
      ? readdirSync(backups)
          .filter((name) => name.endsWith('.zip'))
          .sort()
      : [];
  const pool = () => readdirSync(join(backups, 'uploads')).sort();
  const open = async (name: string) => {
    const out = mkdtempSync(join(tmpdir(), 'innboard-restore-'));
    dirs.push(out);
    const folder = join(out, 'campaign');
    const manifest: ArchiveManifest = await extractArchive(join(backups, name), folder, {
      schemaVersion: 1000,
    });
    const database = openDatabase(join(folder, 'campaign.sqlite'));
    const sessions = database.sqlite.prepare('select id, status from sessions').all() as Array<{
      id: string;
      status: string;
    }>;
    database.close();
    return { folder, manifest, sessions };
  };
  const backUpNow = () => gm.post(`/api/v1/campaigns/${id}/backups`, { view: 'gm' });
  const upload = async (title: string, shade: number) => {
    const reply = await gm.post(`/api/v1/handouts/image?title=${title}`, {
      bytes: pngBytes(70, 70, () => [shade, 0, 0]),
      view: 'gm',
    });
    expect(reply.status, reply.text).toBe(201);
  };
  return { test, gm, id, backups, zips, pool, open, backUpNow, upload };
}

describe('backups', () => {
  it('End session leaves an automatic backup whose manifest names the session', async () => {
    const here = await boot();
    await here.test.startSession();
    expect((await here.gm.post('/api/v1/session/stop', { view: 'gm' })).status).toBe(200);
    await until(() => here.zips().length === 1, 'the automatic backup');

    const [name] = here.zips();
    expect(name).toBe('2026-11-23T15-00-00.000Z auto.zip');
    const { manifest, sessions, folder } = await here.open(name!);
    expect(manifest).toMatchObject({ format: 1, kind: 'backup', campaignId: here.id });
    expect(sessions).toEqual([{ id: manifest.sessionId, status: 'COMPLETED' }]);
    expect(existsSync(join(folder, 'campaign.lock'))).toBe(false);
  });

  it('closes and backs up at launch a session that was left open', async () => {
    const here = await boot();
    await here.test.server.close();
    const database = openDatabase(join(here.test.campaignDir(), 'campaign.sqlite'));
    database.sqlite
      .prepare(
        `insert into sessions (id, title, notes, status, started_at, ended_at, last_alive_at, created_at, updated_at)
         values ('crashed', null, '', 'ACTIVE', 1, null, 2, 1, 2)`,
      )
      .run();
    database.close();

    const again = await bootTestServer({
      dir: here.test.dir,
      clock: here.test.clock,
      campaign: 'none',
    });
    servers.push(again);

    // No waiting: the backup is made before the campaign opens.
    expect(here.zips()).toHaveLength(1);
    const { manifest, sessions } = await here.open(here.zips()[0]!);
    expect(manifest.sessionId).toBe('crashed');
    expect(sessions).toEqual([{ id: 'crashed', status: 'COMPLETED' }]);
  });

  it('Back up now during a session holds the running session', async () => {
    const here = await boot();
    await here.test.startSession();
    expect((await here.backUpNow()).status).toBe(204);

    expect(here.zips()).toEqual(['2026-11-23T15-00-00.000Z manual.zip']);
    const { manifest, sessions } = await here.open(here.zips()[0]!);
    expect(manifest.sessionId).toBeUndefined();
    expect(sessions).toMatchObject([{ status: 'ACTIVE' }]);
  });

  it('a second backup with one new upload adds one pool file; the zip holds no uploads', async () => {
    const here = await boot();
    await here.upload('One', 10);
    expect((await here.backUpNow()).status).toBe(204);
    expect(here.pool()).toHaveLength(1);

    await here.upload('Two', 200);
    expect((await here.backUpNow()).status).toBe(204);
    expect(here.pool()).toHaveLength(2);

    const { manifest, folder } = await here.open(here.zips()[1]!);
    expect(Object.values(manifest.uploads!).sort()).toEqual(here.pool());
    expect(Object.keys(manifest.uploads!).every((path) => path.startsWith('assets/'))).toBe(true);
    expect(existsSync(join(folder, 'assets', 'images'))).toBe(false);
  });

  it('no table device and no LAN request reaches a backup', async () => {
    const here = await boot();
    const lan = await here.test.startSession();
    expect((await here.backUpNow()).status).toBe(204);
    const name = here.zips()[0]!;

    const phone = new TestClient(lan, 'phone');
    await phone.join();
    const overLan = await gmClientFor(here.test.server.url, 'gm over the LAN');
    const route = `/api/v1/campaigns/${here.id}/backups`;
    expect((await phone.post(route, { view: 'gm' })).status).toBe(403);
    expect((await overLan.post(route, { view: 'gm' })).status).toBe(403);
    for (const path of [`/backups/${here.id}/${encodeURIComponent(name)}`, route]) {
      const reply = await phone.get(path);
      expect(reply.text.startsWith('PK'), path).toBe(false);
    }
    expect(JSON.stringify(phone.received.map((got) => got.payload))).not.toContain('manual.zip');
    expect(here.zips()).toHaveLength(1);
  });
});
type Listed = Array<{ file: string; kind: string; size: number }>;

/** Every file below `root` with its bytes, to say a folder was left alone. */
const contents = (root: string): Record<string, string> =>
  Object.fromEntries(
    readdirSync(root, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => {
        const path = join(entry.parentPath, entry.name);
        return [path, readFileSync(path).toString('base64')];
      }),
  );

async function bootWithList() {
  const here = await boot();
  const route = `/api/v1/campaigns/${here.id}/backups`;
  const list = async () => ((await here.gm.get(route)).json as { data: Listed }).data;
  const restore = (file: string) =>
    here.gm.post(`${route}/${encodeURIComponent(file)}/restore`, { view: 'gm' });
  const remove = (file: string) => here.gm.delete(`${route}/${encodeURIComponent(file)}`);
  const titles = async () =>
    (
      (await here.gm.get('/api/v1/handouts')).json as { data: { handouts: { title: string }[] } }
    ).data.handouts
      .map((handout) => handout.title)
      .sort();
  return { ...here, list, restore, remove, titles };
}

describe('the backups list and restore', () => {
  it('restores in place, with the same id, after backing up what it replaces', async () => {
    const here = await bootWithList();
    await here.upload('One', 10);
    await here.backUpNow();
    const [first] = await here.list();
    await here.upload('Two', 200);
    writeFileSync(join(here.test.campaignDir(), 'later.txt'), 'added since');

    here.test.clock.advance(60_000);
    expect((await here.restore(first!.file)).status).toBe(204);

    expect(await here.titles()).toEqual(['One']);
    expect(existsSync(join(here.test.campaignDir(), 'later.txt'))).toBe(false);
    expect(readdirSync(join(here.test.campaignDir(), 'assets', 'images'))).not.toHaveLength(0);
    const after = await here.list();
    expect(after.map((backup) => backup.kind)).toEqual(['manual', 'manual']);
    const replaced = after.find((backup) => backup.file !== first!.file)!;
    const { manifest, folder } = await here.open(replaced.file);
    expect(manifest.campaignId).toBe(here.id);
    expect(existsSync(join(folder, 'later.txt'))).toBe(true);
    const library = (await here.gm.get('/api/v1/campaigns')).json as {
      data: Array<{ id: string; open: boolean }>;
    };
    expect(library.data).toMatchObject([{ id: here.id, open: true }]);
  });

  it('refuses a restore during a session, or from a damaged pool, and changes nothing', async () => {
    const here = await bootWithList();
    await here.upload('One', 10);
    await here.backUpNow();
    const [{ file }] = (await here.list()) as [Listed[number]];
    const pooled = join(here.backups, 'uploads', here.pool()[0]!);
    const original = readFileSync(pooled);
    const parent = () => readdirSync(join(here.test.campaignDir(), '..')).sort();
    const refused = async (code: string) => {
      const before = [contents(here.test.campaignDir()), parent()];
      const reply = await here.restore(file);
      expect(reply.text).toContain(code);
      expect([contents(here.test.campaignDir()), parent()]).toEqual(before);
      expect(here.zips()).toEqual([file]);
    };

    await here.test.startSession();
    await refused('SESSION_RUNNING');
    await here.gm.post('/api/v1/session/stop', { view: 'gm' });
    await until(() => here.zips().length === 2, 'the automatic backup');
    rmSync(
      join(
        here.backups,
        here.zips().find((name) => name !== file)!,
      ),
    );

    writeFileSync(pooled, 'altered');
    await refused('ALTERED_UPLOAD');
    rmSync(pooled);
    await refused('MISSING_UPLOAD');
    writeFileSync(pooled, original);
    // The same contents under another campaign's name: only the manifest is wrong.
    const { manifest, folder } = await here.open(file);
    const files = readdirSync(folder, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name))
      .map((from) => ({ path: relative(folder, from), from }));
    const own = readFileSync(join(here.backups, file));
    const foreign = { ...manifest, campaignId: 'another' };
    await writeArchive(join(here.backups, file), foreign, files, []);
    await refused('FOREIGN_BACKUP');
    writeFileSync(join(here.backups, file), own);
    expect((await here.restore(file)).status).toBe(204);
  });

  it('a session asked for during a restore starts after it, on the restored campaign', async () => {
    const here = await bootWithList();
    await here.upload('One', 10);
    await here.backUpNow();
    const [{ file }] = (await here.list()) as [Listed[number]];

    const restoring = here.restore(file);
    await new Promise((resolve) => setTimeout(resolve, 5));
    await here.test.startSession();
    expect((await restoring).status).toBe(204);
    const sessions = (await here.gm.get('/api/v1/sessions')).json as { data: unknown[] };
    expect(sessions.data).toHaveLength(1);
  });

  it('deletes a manual backup with its unshared pool files; an automatic one is refused', async () => {
    const here = await bootWithList();
    await here.upload('One', 10);
    await here.backUpNow();
    const shared = here.pool();
    await here.upload('Two', 200);
    here.test.clock.advance(60_000);
    await here.backUpNow();
    const [newer, older] = await here.list();
    // The newer one added its zip and one picture; the shared picture counts for the older.
    const sizeOf = (path: string) => readFileSync(join(here.backups, path)).length;
    const added = here.pool().find((hash) => !shared.includes(hash))!;
    expect(newer!.size).toBe(sizeOf(newer!.file) + sizeOf(`uploads/${added}`));
    expect(older!.size).toBe(sizeOf(older!.file) + sizeOf(`uploads/${shared[0]}`));

    expect((await here.remove(newer!.file)).status).toBe(204);
    expect(here.zips()).toEqual([older!.file]);
    expect(here.pool()).toEqual(shared);

    await here.test.startSession();
    await here.gm.post('/api/v1/session/stop', { view: 'gm' });
    const automatic = (await here.list()).find((backup) => backup.kind === 'auto')!;
    const reply = await here.remove(automatic.file);
    expect(reply.status).toBe(409);
    expect(reply.text).toContain('AUTOMATIC_BACKUP');
    expect(here.zips()).toHaveLength(2);
  });
});

type Library = Array<{ id: string; path: string; availability: string; packConfirmed: boolean }>;
type Orphans = Array<{ id: string; name: string; backups: Listed }>;

async function bootToRebuild() {
  const here = await bootWithList();
  const library = async () =>
    ((await here.gm.get('/api/v1/campaigns')).json as { data: Library }).data;
  const orphans = async () =>
    ((await here.gm.get('/api/v1/campaigns/orphan-backups')).json as { data: Orphans }).data;
  const rebuild = (file: string, path: string) =>
    here.gm.post(`/api/v1/campaigns/${here.id}/backups/${encodeURIComponent(file)}/rebuild`, {
      view: 'gm',
      body: { path },
    });
  const out = mkdtempSync(join(tmpdir(), 'innboard-rebuild-'));
  dirs.push(out);
  await here.upload('One', 10);
  await here.backUpNow();
  const post = (path: string) => here.gm.post(path, { view: 'gm' });
  return { ...here, library, orphans, rebuild, out, post };
}

describe('lost folders and orphan backups', () => {
  it('rebuilds a campaign whose folder was deleted, with the same id', async () => {
    const here = await bootToRebuild();
    const folder = here.test.campaignDir();
    await here.post('/api/v1/campaigns/close');
    rmSync(folder, { recursive: true });
    expect(await here.library()).toMatchObject([{ id: here.id, availability: 'MISSING' }]);
    const [backup] = await here.list();

    const target = join(here.out, 'rebuilt');
    const reply = await here.rebuild(backup!.file, target);
    expect(reply.status, reply.text).toBe(204);

    expect(await here.library()).toMatchObject([
      { id: here.id, path: target, availability: 'AVAILABLE' },
    ]);
    expect((await here.post(`/api/v1/campaigns/${here.id}/open`)).status).toBe(204);
    expect(await here.titles()).toEqual(['One']);
  });

  it('lists the backups of a removed campaign, restores and deletes them', async () => {
    const here = await bootToRebuild();
    expect(await here.orphans()).toEqual([]);
    await here.post(`/api/v1/campaigns/${here.id}/forget`);
    const [orphan] = await here.orphans();
    expect(orphan).toMatchObject({ id: here.id, backups: [{ kind: 'manual' }] });
    const { file: name } = orphan!.backups[0]!;

    const pooled = join(here.backups, 'uploads', here.pool()[0]!);
    const original = readFileSync(pooled);
    writeFileSync(pooled, 'altered');
    expect((await here.rebuild(name, here.out)).text).toContain('ALTERED_UPLOAD');
    expect(readdirSync(here.out)).toEqual([]);
    writeFileSync(pooled, original);

    const reply = await here.rebuild(name, here.out);
    expect(reply.status, reply.text).toBe(204);
    expect(await here.library()).toMatchObject([
      { id: here.id, path: here.out, availability: 'AVAILABLE', packConfirmed: false },
    ]);
    expect(await here.orphans()).toEqual([]);

    await here.post(`/api/v1/campaigns/${here.id}/forget`);
    expect((await here.remove(name)).status).toBe(204);
    expect(await here.orphans()).toEqual([]);
  });
});
