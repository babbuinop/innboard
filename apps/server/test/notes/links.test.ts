import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { errorEnvelopeSchema, notesResponseSchema } from '@innboard/contracts';
import { pngBytes } from '@innboard/test-utils';
import {
  bootTestServer,
  gmComputerClientFor,
  type TestServer,
} from '../../src/harness/test-server.js';

/*
 * Links, backlinks, rename and search (release 0.9, ticket 02, ADR-037). A real server on a throwaway campaign
 * folder (the fictional demo: a dungeon "The Sunken Archive", maps "Entrance hall" and "Reading room", handouts
 * "A water-stained letter" and "A torn plan"); notes are written to disk and read back over HTTP.
 */

const servers: TestServer[] = [];
afterEach(async () => {
  for (const server of servers.splice(0).reverse()) await server.close();
});

async function openCampaign() {
  const test = await bootTestServer();
  servers.push(test);
  const gm = await gmComputerClientFor(test.server.url);
  const library = (await gm.get('/api/v1/campaigns')).json as { data: Array<{ id: string }> };
  const scope = `/api/v1/campaigns/${library.data[0]!.id}`;
  const notes = join(test.campaignDir(), 'notes');
  const put = (path: string, text: string) => {
    mkdirSync(join(notes, path, '..'), { recursive: true });
    writeFileSync(join(notes, path), text);
  };
  const read = (path: string) => readFileSync(join(notes, path), 'utf8');
  const index = async (q?: string) =>
    notesResponseSchema.parse(
      (
        await gm.get(`${scope}/notes${q === undefined ? '' : `?q=${encodeURIComponent(q)}`}`, {
          exact: true,
        })
      ).json,
    ).data;
  const rename = (name: string, to: string) =>
    gm.post(`${scope}/notes/${encodeURIComponent(name)}/rename`, {
      body: { to },
      view: 'gm',
      exact: true,
    });
  return { gm, notes, put, read, index, rename };
}

describe('links', () => {
  it('resolves a link to a note (name, then alias), a dungeon, a map, a handout, in that order; an unresolved one stays; backlinks follow', async () => {
    const { put, index, gm } = await openCampaign();
    // The dungeon and the handout the script links to.
    const dungeon = await gm.post('/api/v1/dungeons', {
      body: { name: 'The Sunken Archive' },
      view: 'gm',
    });
    const dungeonId = (dungeon.json as { data: { id: string } }).data.id;
    await gm.post(`/api/v1/maps?name=Reading%20room&dungeonId=${dungeonId}`, {
      bytes: pngBytes(70, 70, () => [10, 90, 200]),
      view: 'gm',
    });
    await gm.post('/api/v1/handouts', {
      body: {
        title: 'A torn plan',
        description: 'A plan.',
        gmNotes: '',
        document: { heading: 'Plan', subtitle: '', sections: [], quote: '' },
      },
      view: 'gm',
    });
    put(
      'People/Mira.md',
      '---\nkind: npc\naliases: [Mira the Wise, "The Sage"]\ntags: [ally]\n---\n# Mira\n',
    );
    // A note named like a map wins over the map.
    put(
      'Places/Entrance hall.md',
      '---\nkind: location\n---\nSee [[Mira the Wise]] and [[MIRA|her]].\n',
    );
    put(
      'Script.md',
      [
        '---',
        'kind: session-script',
        '---',
        '## Scene 1',
        '[[Entrance hall]] [[Reading room]] [[the sunken archive|the archive]] [[A torn plan]] [[Nobody]]',
        '',
      ].join('\n'),
    );

    const entries = await index();
    const by = (name: string) => entries.find((e) => e.name === name)!;
    expect(by('Script').links).toEqual([
      { target: 'Entrance hall', resolved: { type: 'note', name: 'Entrance hall' } },
      { target: 'Reading room', resolved: { type: 'map', name: 'Reading room' } },
      {
        target: 'the sunken archive',
        text: 'the archive',
        resolved: { type: 'dungeon', name: 'The Sunken Archive' },
      },
      { target: 'A torn plan', resolved: { type: 'handout', name: 'A torn plan' } },
      { target: 'Nobody', resolved: null },
    ]);
    expect(by('Mira')).toMatchObject({ aliases: ['Mira the Wise', 'The Sage'], tags: ['ally'] });
    expect(by('Entrance hall').links[0]!.resolved).toEqual({ type: 'note', name: 'Mira' }); // by alias
    expect(by('Mira').backlinks).toEqual(['Entrance hall']);
    expect(by('Entrance hall').backlinks).toEqual(['Script']);
  });
});

describe('rename', () => {
  it('rewrites every link to the old name in every folder, keeps shown text and alias links, and moves the file', async () => {
    const { put, read, index, rename, notes } = await openCampaign();
    put('People/Mira.md', '---\naliases: [Sage]\n---\nI am [[Mira]].\n');
    put('A/One.md', '---\nkind: free\n---\n[[Mira]] [[mira|her]] [[Sage]] [[Miranda]]\n');
    put('B/Deep/Two.md', 'Back to [[ MIRA ]].\n');

    expect((await rename('Mira', 'Mirelle')).status).toBe(204);
    expect(read('A/One.md')).toBe(
      '---\nkind: free\n---\n[[Mirelle]] [[Mirelle|her]] [[Sage]] [[Miranda]]\n',
    );
    expect(read('B/Deep/Two.md')).toBe('Back to [[Mirelle]].\n');
    expect(read('People/Mirelle.md')).toBe('---\naliases: [Sage]\n---\nI am [[Mirelle]].\n');
    expect(existsSync(join(notes, 'People', 'Mira.md'))).toBe(false);
    expect((await index()).find((e) => e.name === 'Mirelle')!.backlinks).toEqual(['One', 'Two']);

    // A name that is taken (case aside) is refused and nothing changes.
    const clash = await rename('Mirelle', 'one');
    expect([clash.status, errorEnvelopeSchema.parse(clash.json).error.code]).toEqual([
      409,
      'CONFLICT',
    ]);
    expect(read('A/One.md')).toContain('[[Mirelle]]');
  });

  // Windows ignores a folder's mode, and root ignores every mode.
  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
    'keeps every file as it was when one write fails',
    async () => {
      const { put, read, rename, notes } = await openCampaign();
      put('People/Mira.md', 'I am [[Mira]].\n');
      put('Aaa/First.md', 'Hello [[Mira]].\n');
      put('Locked/Second.md', 'Hello [[Mira]].\n');
      chmodSync(join(notes, 'Locked'), 0o555); // no new file can be made here, so its note cannot be rewritten
      try {
        const reply = await rename('Mira', 'Mirelle');
        expect(reply.status).toBeGreaterThanOrEqual(400);
      } finally {
        chmodSync(join(notes, 'Locked'), 0o755);
      }
      expect(read('Aaa/First.md')).toBe('Hello [[Mira]].\n');
      expect(read('Locked/Second.md')).toBe('Hello [[Mira]].\n');
      expect(read('People/Mira.md')).toBe('I am [[Mira]].\n');
      expect(existsSync(join(notes, 'People', 'Mirelle.md'))).toBe(false);
    },
  );
});

describe('search', () => {
  it('finds notes by name, alias, tag and text, ignoring case', async () => {
    const { put, index } = await openCampaign();
    put(
      'Mira.md',
      '---\naliases: [The Sage]\ntags:\n  - ally\n  - healer\n---\nKeeps a lantern.\n',
    );
    put('Torre.md', 'Cold stone.\n');
    const found = async (q: string) => (await index(q)).map((e) => e.name);

    expect(await found('MIR')).toEqual(['Mira']); // name
    expect(await found('sage')).toEqual(['Mira']); // alias
    expect(await found('Healer')).toEqual(['Mira']); // tag, from a block list
    expect(await found('lantern')).toEqual(['Mira']); // text
    expect(await found('stone')).toEqual(['Torre']);
    expect(await found('dragon')).toEqual([]);
    expect(await found('aliases')).toEqual([]); // the frontmatter's own keys are not text
    expect(await found('')).toEqual(['Mira', 'Torre']);
  });
});
