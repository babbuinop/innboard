import { afterEach, describe, expect, it } from 'vitest';
import {
  errorEnvelopeSchema,
  gmDevicesResponseSchema,
  gmHandoutsModuleSchema,
  type GmHandout,
} from '@innboard/contracts';
import { expectNoSecret } from '@innboard/test-utils';
import {
  bootTestServer,
  gmClientFor,
  openSocket,
  sleep,
  TestClient,
  until,
  type Listening,
  type TestServer,
} from '../../src/harness/test-server.js';

/*
 * Publish, archive, unarchive and grants (ticket 04, ADR-028). Driven from outside, as a device would: HTTP for
 * the GM, and the snapshot a phone receives for what the table sees. The phone's own screens are ticket 05.
 */

const servers: TestServer[] = [];
const sockets: Listening[] = [];

afterEach(async () => {
  for (const listening of sockets.splice(0)) listening.socket.close();
  for (const server of servers.splice(0).reverse()) await server.close();
});

const errorOf = (reply: { json: unknown }) => errorEnvelopeSchema.parse(reply.json).error;
const idOf = (reply: { json: unknown }) => (reply.json as { data: { id: string } }).data.id;

const card = (title: string, extra: Record<string, unknown> = {}) => ({
  title,
  description: `About ${title}.`,
  gmNotes: `Notes of ${title}.`,
  document: {
    heading: `Heading of ${title}`,
    subtitle: `Subtitle of ${title}`,
    sections: [{ label: 'Looks', text: `Looks of ${title}` }],
    quote: `Quote of ${title}`,
  },
  ...extra,
});

/** What a phone may receive of a handout: nothing about its status, grants, notes or asset. */
const PHONE_KEYS = ['contentType', 'description', 'document', 'id', 'title', 'updatedAt'];

interface PhoneHandout {
  id: string;
  title: string;
  description: string;
  contentType: string;
  document: unknown;
  updatedAt: string;
}

async function table() {
  const test = await bootTestServer();
  servers.push(test);
  const lan = await test.startSession();
  const gm = await gmClientFor(test.server.url);

  const deviceIdOf = async (shortId: string) =>
    gmDevicesResponseSchema
      .parse((await gm.get('/api/v1/devices')).json)
      .data.find((d) => d.shortId === shortId)!.id;
  const device = async (label: string, deviceClass?: string) => {
    const client = new TestClient(lan, label);
    const shortId = await client.join();
    if (deviceClass) {
      await gm.post(`/api/v1/devices/${await deviceIdOf(shortId)}/assign`, {
        body: { deviceClass },
        view: 'gm',
      });
    }
    return { client, shortId };
  };
  const listen = async (view: string, client: TestClient) => {
    const listening = await openSocket(lan, view, client);
    sockets.push(listening);
    return listening;
  };
  const character = async (name: string) =>
    idOf(await gm.post('/api/v1/characters', { body: { name }, view: 'gm' }));
  const claim = (client: TestClient, characterId: string) =>
    client.post('/api/v1/devices/me/character', { body: { characterId }, view: 'player' });

  /** A phone that holds `characterId` (when given) and is connected, with its snapshots. */
  const phone = async (label: string, characterId?: string) => {
    const made = await device(label, 'PLAYER');
    if (characterId) expect((await claim(made.client, characterId)).status).toBe(200);
    const listening = await listen('player', made.client);
    await until(() => listening.snapshots.length > 0, `${label}'s first snapshot`);
    const handouts = (): PhoneHandout[] =>
      (listening.snapshots.at(-1)!.modules.handouts as { handouts: PhoneHandout[] }).handouts;
    const titles = () => handouts().map((h) => h.title);
    return { ...made, listening, handouts, titles };
  };

  const create = async (title: string, extra: Record<string, unknown> = {}) =>
    idOf(await gm.post('/api/v1/handouts', { body: card(title, extra), view: 'gm' }));
  const act = (id: string, action: 'publish' | 'archive' | 'unarchive') =>
    gm.post(`/api/v1/handouts/${id}/${action}`, { view: 'gm' });
  const grant = (id: string, characterId: string) =>
    gm.put(`/api/v1/handouts/${id}/grants/${characterId}`);
  const revoke = (id: string, characterId: string) =>
    gm.delete(`/api/v1/handouts/${id}/grants/${characterId}`);
  const library = async (): Promise<GmHandout[]> =>
    gmHandoutsModuleSchema.parse(
      ((await gm.get('/api/v1/handouts')).json as { data: unknown }).data,
    ).handouts;
  const one = async (id: string) => (await library()).find((h) => h.id === id)!;

  return {
    test,
    lan,
    gm,
    device,
    deviceIdOf,
    listen,
    character,
    claim,
    phone,
    create,
    act,
    grant,
    revoke,
    library,
    one,
  };
}

describe('publish, archive and unarchive', () => {
  it('moves a handout draft → published → archived → draft, and each step shows in the library', async () => {
    const t = await table();
    const id = await t.create('Letter');
    expect((await t.one(id)).status).toBe('DRAFT');

    expect((await t.act(id, 'publish')).status).toBe(204);
    expect((await t.one(id)).status).toBe('PUBLISHED');
    expect((await t.act(id, 'archive')).status).toBe(204);
    expect((await t.one(id)).status).toBe('ARCHIVED');
    expect((await t.act(id, 'unarchive')).status).toBe(204);
    expect((await t.one(id)).status).toBe('DRAFT');

    // A draft can also be archived straight away, without ever being published.
    expect((await t.act(id, 'archive')).status).toBe(204);
    expect((await t.one(id)).status).toBe('ARCHIVED');
  });

  it('refuses every other transition as BUSINESS_RULE_VIOLATION and changes nothing', async () => {
    const t = await table();
    const draft = await t.create('Draft');
    const published = await t.create('Published');
    await t.act(published, 'publish');
    const archived = await t.create('Archived');
    await t.act(archived, 'archive');

    const forbidden: Array<[string, 'publish' | 'archive' | 'unarchive']> = [
      [published, 'publish'],
      [archived, 'publish'],
      [archived, 'archive'],
      [draft, 'unarchive'],
      [published, 'unarchive'],
    ];
    const before = await t.library();
    t.test.clock.advance(60_000);
    for (const [id, action] of forbidden) {
      const reply = await t.act(id, action);
      expect(reply.status, `${action} on ${(await t.one(id)).status}`).toBe(422);
      expect(errorOf(reply).code).toBe('BUSINESS_RULE_VIOLATION');
    }
    expect(await t.library()).toEqual(before);
  });

  it('answers HANDOUT_NOT_FOUND for an unknown handout', async () => {
    const t = await table();
    const mira = await t.character('Mira');
    for (const reply of [
      await t.act('nope', 'publish'),
      await t.act('nope', 'archive'),
      await t.act('nope', 'unarchive'),
      await t.grant('nope', mira),
      await t.revoke('nope', mira),
    ]) {
      expect(reply.status).toBe(404);
      expect(errorOf(reply).code).toBe('HANDOUT_NOT_FOUND');
    }
  });

  it('survives a restart', async () => {
    const t = await table();
    const mira = await t.character('Mira');
    const id = await t.create('Letter');
    await t.grant(id, mira);
    await t.act(id, 'publish');
    const before = await t.library();

    const restarted = await t.test.restart();
    servers.splice(servers.indexOf(t.test), 1, restarted);
    const gm = await gmClientFor(restarted.server.url);
    expect(
      gmHandoutsModuleSchema.parse(
        ((await gm.get('/api/v1/handouts')).json as { data: unknown }).data,
      ).handouts,
    ).toEqual(before);
    expect(before[0]).toMatchObject({ status: 'PUBLISHED', grantedTo: [mira] });
  });
});

describe('grants', () => {
  it('grants and revokes per character, both idempotent, and the GM sees who holds one', async () => {
    const t = await table();
    const mira = await t.character('Mira');
    const bran = await t.character('Bran');
    const id = await t.create('Letter');

    expect((await t.one(id)).grantedTo).toEqual([]);
    expect((await t.grant(id, mira)).status).toBe(204);
    expect((await t.grant(id, mira)).status).toBe(204); // idempotent
    expect((await t.grant(id, bran)).status).toBe(204);
    expect((await t.one(id)).grantedTo.sort()).toEqual([bran, mira].sort());

    expect((await t.revoke(id, mira)).status).toBe(204);
    expect((await t.revoke(id, mira)).status).toBe(204); // idempotent: nothing to revoke any more
    expect((await t.one(id)).grantedTo).toEqual([bran]);
  });

  it('an unknown character is a 404, for a grant and for a revoke, and nothing changes', async () => {
    const t = await table();
    const id = await t.create('Letter');
    for (const reply of [await t.grant(id, 'nobody'), await t.revoke(id, 'nobody')]) {
      expect(reply.status).toBe(404);
      expect(errorOf(reply).code).toBe('NOT_FOUND');
    }
    expect((await t.one(id)).grantedTo).toEqual([]);
  });

  it('can be made on any status, and survives archive and unarchive', async () => {
    const t = await table();
    const mira = await t.character('Mira');
    const id = await t.create('Letter');
    await t.act(id, 'archive');
    expect((await t.grant(id, mira)).status).toBe(204); // granted while archived
    await t.act(id, 'unarchive');
    await t.act(id, 'publish');
    await t.act(id, 'archive');
    await t.act(id, 'unarchive');
    expect((await t.one(id)).grantedTo).toEqual([mira]);
  });

  it('deleting a character removes its grants; deleting a handout leaves the others untouched', async () => {
    const t = await table();
    const mira = await t.character('Mira');
    const bran = await t.character('Bran');
    const first = await t.create('First');
    const second = await t.create('Second');
    for (const id of [first, second]) {
      await t.grant(id, mira);
      await t.grant(id, bran);
    }

    expect((await t.gm.delete(`/api/v1/characters/${mira}`)).status).toBe(204);
    expect((await t.one(first)).grantedTo).toEqual([bran]);
    expect((await t.one(second)).grantedTo).toEqual([bran]);

    expect((await t.gm.delete(`/api/v1/handouts/${first}`)).status).toBe(204);
    expect((await t.one(second)).grantedTo).toEqual([bran]);
  });
});

describe('what a phone receives', () => {
  it('only the published handouts granted to the character it holds, in the library order', async () => {
    const t = await table();
    const mira = await t.character('Mira');
    const bran = await t.character('Bran');
    const draft = await t.create('Draft');
    const live = await t.create('Live');
    const other = await t.create('Other');
    const archived = await t.create('Archived');
    for (const id of [draft, live, archived]) await t.grant(id, mira);
    await t.grant(other, bran);
    await t.act(live, 'publish');
    await t.act(other, 'publish');
    await t.act(archived, 'archive');

    const miraPhone = await t.phone('mira', mira);
    expect(miraPhone.titles()).toEqual(['Live']);
    const branPhone = await t.phone('bran', bran);
    expect(branPhone.titles()).toEqual(['Other']);
  });

  it('carries the id, title, description, content type, document and updatedAt, and nothing else', async () => {
    const t = await table();
    const mira = await t.character('Mira');
    const id = await t.create('Letter');
    await t.grant(id, mira);
    await t.act(id, 'publish');

    const phone = await t.phone('mira', mira);
    const [handout] = phone.handouts();
    expect(Object.keys(handout!).sort()).toEqual(PHONE_KEYS);
    expect(handout).toEqual({
      id,
      title: 'Letter',
      description: 'About Letter.',
      contentType: 'DOCUMENT',
      document: card('Letter').document,
      updatedAt: (await t.one(id)).updatedAt,
    });
  });

  it('a phone with no character receives an empty list, and a grant on a draft has no effect until publish', async () => {
    const t = await table();
    const mira = await t.character('Mira');
    const id = await t.create('Letter');
    await t.grant(id, mira);

    const bare = await t.phone('bare');
    const holder = await t.phone('mira', mira);
    expect(bare.handouts()).toEqual([]);
    expect(holder.handouts()).toEqual([]);

    await t.act(id, 'publish');
    await until(() => holder.titles().length === 1, 'the publish to reach the phone');
    expect(holder.titles()).toEqual(['Letter']);
    expect(bare.handouts()).toEqual([]);
  });

  it('revoke, archive and delete take effect on the very next snapshot', async () => {
    const t = await table();
    const mira = await t.character('Mira');
    const a = await t.create('A');
    const b = await t.create('B');
    const c = await t.create('C');
    for (const id of [a, b, c]) {
      await t.grant(id, mira);
      await t.act(id, 'publish');
    }
    const phone = await t.phone('mira', mira);
    expect(phone.titles()).toEqual(['A', 'B', 'C']);

    await t.revoke(a, mira);
    await until(() => phone.titles().length === 2, 'the revoke');
    expect(phone.titles()).toEqual(['B', 'C']);

    await t.act(b, 'archive');
    await until(() => phone.titles().length === 1, 'the archive');
    expect(phone.titles()).toEqual(['C']);

    await t.gm.delete(`/api/v1/handouts/${c}`);
    await until(() => phone.titles().length === 0, 'the delete');

    // Unarchived, it is a draft again: still nothing, until it is published once more.
    await t.act(b, 'unarchive');
    await sleep(100);
    expect(phone.titles()).toEqual([]);
    await t.act(b, 'publish');
    await until(() => phone.titles().length === 1, 'the second publish');
  });

  it('an edit reaches the phone with a newer updatedAt and the same id', async () => {
    const t = await table();
    const mira = await t.character('Mira');
    const id = await t.create('Letter');
    await t.grant(id, mira);
    await t.act(id, 'publish');
    const phone = await t.phone('mira', mira);
    const before = phone.handouts()[0]!;

    t.test.clock.advance(60_000);
    await t.gm.patch(`/api/v1/handouts/${id}`, { body: { title: 'Letter, corrected' } });
    await until(() => phone.titles()[0] === 'Letter, corrected', 'the edit');
    const after = phone.handouts()[0]!;
    expect(after.id).toBe(before.id);
    expect(Date.parse(after.updatedAt) - Date.parse(before.updatedAt)).toBe(60_000);
  });

  it('a grant follows the character: free it, another phone takes it, and the handout moves with it', async () => {
    const t = await table();
    const mira = await t.character('Mira');
    const id = await t.create('Letter');
    await t.grant(id, mira);
    await t.act(id, 'publish');

    const oldPhone = await t.phone('old', mira);
    expect(oldPhone.titles()).toEqual(['Letter']);
    const newPhone = await t.phone('new');
    expect(newPhone.handouts()).toEqual([]);

    await t.gm.delete(`/api/v1/devices/${await t.deviceIdOf(oldPhone.shortId)}/character`);
    await until(() => oldPhone.handouts().length === 0, 'the old phone to lose the handout');
    expect((await t.claim(newPhone.client, mira)).status).toBe(200);
    await until(() => newPhone.titles().length === 1, 'the new phone to get the handout');
    expect(newPhone.titles()).toEqual(['Letter']);
    expect(oldPhone.handouts()).toEqual([]);
  });

  it('the character comes from the device record, never from a request', async () => {
    const t = await table();
    const mira = await t.character('Mira');
    const id = await t.create('Letter');
    await t.grant(id, mira);
    await t.act(id, 'publish');
    const bare = await t.phone('bare');

    // Nothing a phone sends can name a character for the handouts: not a header, a query nor a body.
    const reply = await bare.client.get(`/api/v1/handouts?characterId=${mira}`, {
      headers: { 'x-character-id': mira },
    });
    expect(reply.status).toBe(403);
    expect(bare.handouts()).toEqual([]);
  });

  it('a deleted character takes its handouts off its phone', async () => {
    const t = await table();
    const mira = await t.character('Mira');
    const id = await t.create('Letter');
    await t.grant(id, mira);
    await t.act(id, 'publish');
    const phone = await t.phone('mira', mira);
    expect(phone.titles()).toEqual(['Letter']);

    await t.gm.delete(`/api/v1/characters/${mira}`);
    await until(() => phone.handouts().length === 0, 'the character to go');
  });

  it('a tablet and a TV show the map, and a waiting device gets no handouts slice, even for a published granted handout', async () => {
    const t = await table();
    const mira = await t.character('Mira');
    const id = await t.create('Letter');
    await t.grant(id, mira);
    await t.act(id, 'publish');

    const tablet = await t.device('tablet', 'INTERACTIVE');
    const tv = await t.device('tv', 'DISPLAY');
    const waiting = await t.device('waiting');
    for (const [view, who] of [
      ['interactive', tablet],
      ['display', tv],
      ['join', waiting],
    ] as const) {
      const listening = await t.listen(view, who.client);
      await until(() => listening.snapshots.length > 0, `${view} snapshot`);
      const modules = listening.snapshots.at(-1)!.modules;
      // Granting is not showing: a screen learns nothing of the handout, and only the waiting device has no slice.
      if (view === 'join') expect(Object.keys(modules), view).not.toContain('handouts');
      else expect(modules.handouts, view).toEqual({ shown: null });
    }
  });

  it('a phone is not sent a new snapshot when the GM only writes drafts', async () => {
    const t = await table();
    const mira = await t.character('Mira');
    const phone = await t.phone('mira', mira);
    const gmSocket = await t.listen('gm', t.gm);
    await until(() => gmSocket.snapshots.length > 0, 'the GM snapshot');
    const seen = phone.listening.snapshots.length;

    const id = await t.create('Draft');
    await t.grant(id, mira);
    await t.gm.patch(`/api/v1/handouts/${id}`, { body: { title: 'Draft, edited' } });
    await until(
      () => gmSocket.snapshots.at(-1)!.revision > gmSocket.snapshots[0]!.revision + 2,
      'the GM to see every change',
    );
    await sleep(200);
    expect(phone.listening.snapshots.length).toBe(seen);
  });
});

describe('who may use the new routes', () => {
  it('only the GM: a phone, a tablet, a TV and a waiting device are each refused', async () => {
    const t = await table();
    const mira = await t.character('Mira');
    const id = await t.create('Letter');
    for (const [label, deviceClass, view] of [
      ['phone', 'PLAYER', 'player'],
      ['tablet', 'INTERACTIVE', 'interactive'],
      ['tv', 'DISPLAY', 'display'],
      ['waiting', undefined, 'join'],
    ] as const) {
      const { client } = await t.device(label, deviceClass);
      const attempts = [
        client.post(`/api/v1/handouts/${id}/publish`, { view }),
        client.post(`/api/v1/handouts/${id}/archive`, { view }),
        client.post(`/api/v1/handouts/${id}/unarchive`, { view }),
        client.put(`/api/v1/handouts/${id}/grants/${mira}`, { view }),
        client.delete(`/api/v1/handouts/${id}/grants/${mira}`, { view }),
      ];
      for (const reply of await Promise.all(attempts)) expect(reply.status, label).toBe(403);
    }
    const stranger = new TestClient(t.lan, 'stranger');
    expect((await stranger.post(`/api/v1/handouts/${id}/publish`, { view: 'gm' })).status).toBe(
      403,
    );
    expect((await stranger.put(`/api/v1/handouts/${id}/grants/${mira}`)).status).toBe(403);

    expect(await t.one(id)).toMatchObject({ status: 'DRAFT', grantedTo: [] });
  });
});

describe('the secret-search gate', () => {
  it('no marker of an archived handout, a draft or a handout granted to someone else reaches a phone, a tablet, a TV or a waiting device', async () => {
    const t = await table();
    const mira = await t.character('Mira');
    const bran = await t.character('Bran');

    const MARKERS = {
      archived: 'Marker-archived-4d1e',
      draft: 'Marker-draft-77b0',
      other: 'Marker-other-c3a9',
      notes: 'Marker-notes-0f52',
      own: 'Marker-own-ee18',
    };
    const make = (marker: string) =>
      t.create(marker, {
        description: marker,
        gmNotes: `${marker}-notes`,
        document: {
          heading: marker,
          subtitle: marker,
          sections: [{ label: marker, text: marker }],
          quote: marker,
        },
      });

    const miraPhone = await t.phone('mira', mira);
    const branPhone = await t.phone('bran', bran);
    const tablet = await t.device('tablet', 'INTERACTIVE');
    const tv = await t.device('tv', 'DISPLAY');
    const waiting = await t.device('waiting');
    const others = [tablet, tv, waiting];
    const listening: Listening[] = [];
    for (const [view, who] of [
      ['interactive', tablet],
      ['display', tv],
      ['join', waiting],
    ] as const)
      listening.push(await t.listen(view, who.client));
    await until(() => listening.every((l) => l.snapshots.length > 0), 'every first snapshot');
    const gmSocket = await t.listen('gm', t.gm);

    // Mira's own handout is the one thing she may read; the rest must stay hidden from her.
    const own = await make(MARKERS.own);
    await t.grant(own, mira);
    await t.act(own, 'publish');
    const archived = await make(MARKERS.archived);
    await t.grant(archived, mira);
    // Archived straight from a draft, never published: if it were published first, Mira's phone could
    // legitimately receive it for a moment (she holds the grant), and the search below would call that a leak.
    await t.act(archived, 'archive');
    const draft = await make(MARKERS.draft);
    await t.grant(draft, mira);
    const other = await make(MARKERS.other);
    await t.grant(other, bran); // granted to Bran only, and published
    await t.act(other, 'publish');
    await t.gm.patch(`/api/v1/handouts/${own}`, { body: { gmNotes: MARKERS.notes } });

    await until(
      () =>
        gmHandoutsModuleSchema
          .parse(gmSocket.snapshots.at(-1)?.modules.handouts ?? { handouts: [] })
          .handouts.some((h) => h.gmNotes === MARKERS.notes),
      'the GM to see every change',
    );
    await until(
      () => miraPhone.titles().length === 1 && branPhone.titles().length === 1,
      'the phones to settle',
    );
    await sleep(200);
    for (const who of [miraPhone, branPhone, ...others]) await who.client.get('/api/v1/handouts');

    // Mira reads only her own handout, and Bran only his.
    expect(miraPhone.titles()).toEqual([MARKERS.own]);
    expect(branPhone.titles()).toEqual([MARKERS.other]);

    const hiddenFromMira = [
      MARKERS.archived,
      MARKERS.draft,
      MARKERS.other,
      MARKERS.notes,
      `${MARKERS.own}-notes`,
      archived,
      draft,
      other,
    ];
    for (const secret of hiddenFromMira) expectNoSecret(secret, miraPhone.client.received);
    const hiddenFromBran = [
      MARKERS.archived,
      MARKERS.draft,
      MARKERS.own,
      MARKERS.notes,
      `${MARKERS.other}-notes`,
      archived,
      draft,
      own,
    ];
    for (const secret of hiddenFromBran) expectNoSecret(secret, branPhone.client.received);
    // A screen or a waiting device gets none of it, whoever it is granted to.
    for (const secret of [
      ...Object.values(MARKERS),
      ...Object.values(MARKERS).map((m) => `${m}-notes`),
      own,
      archived,
      draft,
      other,
      mira,
      bran,
    ])
      for (const who of others) expectNoSecret(secret, who.client.received);
  });
});
