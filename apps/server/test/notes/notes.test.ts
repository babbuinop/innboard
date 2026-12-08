import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { errorEnvelopeSchema, noteResponseSchema, notesResponseSchema } from '@innboard/contracts';
import {
  bootTestServer,
  gmComputerClientFor,
  type TestClient,
  type TestServer,
} from '../../src/harness/test-server.js';

/*
 * Notes on disk (release 0.9, ticket 01, ADR-037). A real server on a throwaway campaign folder; the GM asks over HTTP
 * and the files are read back from disk. Only what loses or leaks data is tested here.
 */

const servers: TestServer[] = [];
afterEach(async () => {
  for (const server of servers.splice(0).reverse()) await server.close();
});

const errorOf = (reply: { status: number; json: unknown }) => {
  const envelope = errorEnvelopeSchema.safeParse(reply.json);
  if (!envelope.success) throw new Error(`expected a refusal, the server answered ${reply.status}`);
  return envelope.data.error;
};

async function openCampaign() {
  const test = await bootTestServer();
  servers.push(test);
  const gm = await gmComputerClientFor(test.server.url);
  const library = (await gm.get('/api/v1/campaigns')).json as { data: Array<{ id: string }> };
  return {
    test,
    gm,
    scope: `/api/v1/campaigns/${library.data[0]!.id}`,
    notes: join(test.campaignDir(), 'notes'),
  };
}

const create = (gm: TestClient, scope: string, body: Record<string, unknown>) =>
  gm.post(`${scope}/notes`, {
    body: { kind: 'npc', language: 'en', ...body },
    view: 'gm',
    exact: true,
  });

/** Every file under a folder, so a test can prove that a refusal changed nothing. */
const files = (dir: string): string[] =>
  existsSync(dir)
    ? readdirSync(dir, { recursive: true, withFileTypes: true })
        .filter((e) => e.isFile())
        .map((e) => join(e.parentPath, e.name))
        .sort()
    : [];
const worldOf = (test: TestServer) => files(test.dir).filter((path) => !path.includes('.sqlite'));

describe('portable names (ADR-038)', () => {
  it('refuses a note, a folder and a campaign name with the code and the culprit, writing nothing', async () => {
    const { test, gm, scope } = await openCampaign();
    const before = worldOf(test);

    for (const [reply, field, code, params] of [
      [await create(gm, scope, { name: 'Why?' }), 'name', 'BAD_NAME', { character: '?' }],
      [
        await create(gm, scope, { name: 'Mira', folder: 'a/Aux' }),
        'folder',
        'RESERVED',
        { word: 'Aux' },
      ],
      [
        await gm.post('/api/v1/campaigns', {
          body: { name: 'Session 3: The Tower' },
          view: 'gm',
          exact: true,
        }),
        'name',
        'BAD_NAME',
        { character: ':' },
      ],
    ] as const) {
      expect(reply.status, code).toBe(400);
      expect(errorOf(reply).details).toEqual([{ field, code, params }]);
    }
    expect(worldOf(test)).toEqual(before);
  });

  it.skipIf(process.platform === 'win32')(
    'lists a dropped-in bad name after reopening, and leaves it as it is',
    async () => {
      const { gm, scope, notes } = await openCampaign();
      const id = scope.split('/').pop()!;
      mkdirSync(notes, { recursive: true });
      const dropped = join(notes, 'Who is it?.md');
      writeFileSync(dropped, 'hello');
      const post = (path: string) => gm.post(path, { exact: true });
      expect((await post('/api/v1/campaigns/close')).status).toBe(204);
      expect((await post(`/api/v1/campaigns/${id}/open`)).status).toBe(204);

      const reply = await gm.get(`${scope}/name-problems`, { exact: true });
      expect(reply.json).toEqual({
        data: [{ path: 'notes/Who is it?.md', code: 'BAD_NAME', params: { character: '?' } }],
      });
      expect(readFileSync(dropped, 'utf8')).toBe('hello');
    },
  );
});

describe('what a note may be called, and where it may go', () => {
  it('refuses a path escape and every kind of bad name with a stable code, and writes nothing', async () => {
    const { test, gm, scope } = await openCampaign();
    const before = worldOf(test);

    const names = [
      '../evil',
      'a/b',
      '..',
      '.hidden',
      'end.',
      'a|b',
      'a[b',
      'CON',
      'nul.txt',
      '',
      ' ',
      'bell' + String.fromCharCode(7),
      'x'.repeat(81),
    ];
    for (const name of names) {
      const reply = await create(gm, scope, { name });
      expect([reply.status, errorOf(reply).code], JSON.stringify(name)).toEqual([
        400,
        'VALIDATION_ERROR',
      ]);
      expect(errorOf(reply).details?.[0]?.field).toBe('name');
    }

    // The same through the folder of a new note, through a move, and through the address of a note.
    for (const folder of ['..', '../outside', 'a/../../b', '/abs', 'a//b']) {
      const reply = await create(gm, scope, { name: 'Mira', folder });
      expect([reply.status, errorOf(reply).code], folder).toEqual([400, 'VALIDATION_ERROR']);
    }
    expect((await create(gm, scope, { name: 'Mira', kind: 'dragon' })).status).toBe(400);
    expect((await create(gm, scope, { name: 'Mira' })).status).toBe(201);
    const moved = await gm.post(`${scope}/notes/Mira/move`, {
      body: { folder: '../outside' },
      view: 'gm',
      exact: true,
    });
    expect([moved.status, errorOf(moved).code]).toEqual([400, 'VALIDATION_ERROR']);
    for (const method of ['get', 'delete'] as const) {
      const reply = await gm[method](`${scope}/notes/..%2F..%2Fcampaign.sqlite`, {
        view: 'gm',
        exact: true,
      });
      expect([reply.status, errorOf(reply).code], method).toEqual([400, 'VALIDATION_ERROR']);
    }
    const put = await gm.put(`${scope}/notes/..%2Fevil`, {
      body: { content: 'x' },
      view: 'gm',
      exact: true,
    });
    expect(put.status).toBe(400);

    // Only the one good note exists anywhere.
    expect(worldOf(test).filter((path) => !before.includes(path))).toEqual([
      join(test.campaignDir(), 'notes', 'NPCs', 'Mira.md'),
    ]);
  });

  it('refuses a folder that is a link leading out of the notes folder', async () => {
    const { test, gm, scope, notes } = await openCampaign();
    const outside = join(test.dir, 'outside');
    mkdirSync(outside);
    mkdirSync(notes);
    symlinkSync(outside, join(notes, 'door'));

    const reply = await create(gm, scope, { name: 'Escaped', folder: 'door' });
    expect(reply.status).toBe(400);
    expect(files(outside)).toEqual([]);
  });

  it('refuses a name that differs from another only by case, in any folder, and changes nothing', async () => {
    const { test, gm, scope } = await openCampaign();
    expect((await create(gm, scope, { name: 'Mira', folder: 'Allies' })).status).toBe(201);
    const before = worldOf(test);

    for (const [name, folder] of [
      ['MIRA', 'Allies'],
      ['mira', 'Elsewhere'],
      ['mIrA', undefined],
    ] as const) {
      const reply = await create(gm, scope, { name, folder, kind: 'item' });
      expect([reply.status, errorOf(reply).code], name).toEqual([409, 'CONFLICT']);
      expect(errorOf(reply).details?.[0]).toMatchObject({ field: 'name', code: 'NAME_TAKEN' });
    }
    expect(worldOf(test)).toEqual(before);
  });
});

describe('notes written outside the app, and the text of every note', () => {
  it('shows a file dropped into the folder after the campaign opens again, as a free note without a kind', async () => {
    const { test, gm, scope, notes } = await openCampaign();
    mkdirSync(join(notes, 'Mine'), { recursive: true });
    writeFileSync(join(notes, 'Mine', 'Dropped.md'), '# Just text, no frontmatter\n');
    writeFileSync(join(notes, 'Declared.md'), '---\nkind: location\n---\n# A place\n');
    writeFileSync(join(notes, 'ignored.txt'), 'not a note');

    // Close and open again, as the GM does between evenings.
    await gm.post('/api/v1/campaigns/close', { view: 'gm', exact: true });
    const id = scope.split('/').at(-1)!;
    expect(
      (await gm.post(`/api/v1/campaigns/${id}/open`, { view: 'gm', exact: true })).status,
    ).toBe(204);

    const list = notesResponseSchema.parse(
      (await gm.get(`${scope}/notes`, { exact: true })).json,
    ).data;
    expect(list.map(({ name, folder, kind }) => ({ name, folder, kind }))).toEqual([
      { name: 'Declared', folder: '', kind: 'location' },
      { name: 'Dropped', folder: 'Mine', kind: 'free' },
    ]);
    expect(test.dir).toBeTruthy();
  });

  it('keeps every byte of a note the GM saves or moves, unknown frontmatter included, and its kind', async () => {
    const { gm, scope, notes } = await openCampaign();
    const text =
      '---\r\nkind: enemy\r\nstats:\r\n  - {name: HP,   value: 11}\r\nx-unknown:   [a,  b]\r\n# a comment\r\n---\r\n\r\nBody  with trailing spaces  \r\n';
    mkdirSync(join(notes, 'Old'), { recursive: true });
    writeFileSync(join(notes, 'Old', 'Skeleton.md'), text);

    const put = await gm.put(`${scope}/notes/Skeleton`, {
      body: { content: text },
      view: 'gm',
      exact: true,
    });
    expect(put.status).toBe(204);
    expect(readFileSync(join(notes, 'Old', 'Skeleton.md'), 'utf8')).toBe(text);

    const moved = await gm.post(`${scope}/notes/Skeleton/move`, {
      body: { folder: 'New/Deeper' },
      view: 'gm',
      exact: true,
    });
    expect(moved.status).toBe(204);
    expect(existsSync(join(notes, 'Old', 'Skeleton.md'))).toBe(false);
    expect(readFileSync(join(notes, 'New', 'Deeper', 'Skeleton.md'), 'utf8')).toBe(text);

    const read = noteResponseSchema.parse(
      (await gm.get(`${scope}/notes/Skeleton`, { exact: true })).json,
    ).data;
    expect(read).toEqual({ name: 'Skeleton', folder: 'New/Deeper', kind: 'enemy', content: text });
  });

  it('refuses a note over the size cap and keeps the old text', async () => {
    const { gm, scope, notes } = await openCampaign();
    expect((await create(gm, scope, { name: 'Mira' })).status).toBe(201);
    const before = readFileSync(join(notes, 'NPCs', 'Mira.md'), 'utf8');

    const reply = await gm.put(`${scope}/notes/Mira`, {
      body: { content: 'x'.repeat(256 * 1024 + 1) },
      view: 'gm',
      exact: true,
    });
    expect([reply.status, errorOf(reply).code]).toEqual([413, 'PAYLOAD_TOO_LARGE']);
    expect(readFileSync(join(notes, 'NPCs', 'Mira.md'), 'utf8')).toBe(before);
  });

  it('puts a new note in the default folder of its kind, in the language asked, and keeps the kind in the file', async () => {
    const { gm, scope, notes } = await openCampaign();
    const made = noteResponseSchema.parse(
      (await create(gm, scope, { name: 'Torre', kind: 'location', language: 'it' })).json,
    ).data;
    expect(made).toMatchObject({ name: 'Torre', folder: 'Luoghi', kind: 'location' });
    expect(readFileSync(join(notes, 'Luoghi', 'Torre.md'), 'utf8')).toBe(made.content);
    expect((await gm.delete(`${scope}/notes/torre`, { view: 'gm', exact: true })).status).toBe(204);
    expect(existsSync(join(notes, 'Luoghi', 'Torre.md'))).toBe(false);
    expect((await gm.get(`${scope}/notes/Torre`, { exact: true })).status).toBe(404);
  });
});
