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

const servers: TestServer[] = [];
const sockets: Listening[] = [];

afterEach(async () => {
  for (const listening of sockets.splice(0)) listening.socket.close();
  for (const server of servers.splice(0).reverse()) await server.close();
});

const errorOf = (reply: { json: unknown }) => errorEnvelopeSchema.parse(reply.json).error;
const idOf = (reply: { json: unknown }) => (reply.json as { data: { id: string } }).data.id;

/** An NPC card from the demo campaign: every field of a document filled in. */
const CARD = {
  title: 'The ferryman',
  description: 'Met at the river crossing.',
  gmNotes: 'He works for the smugglers.',
  document: {
    heading: 'Oswin the ferryman',
    subtitle: 'Keeper of the river crossing',
    sections: [
      { label: 'Looks', text: 'Grey beard, one boot.' },
      { label: 'Wants', text: 'A quiet river.' },
    ],
    quote: 'Two coppers, or swim.',
  },
};

/** A running table, the GM, and helpers for devices and handouts. */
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
  const create = (body: unknown) => gm.post('/api/v1/handouts', { body, view: 'gm' });
  const library = async (): Promise<GmHandout[]> =>
    gmHandoutsModuleSchema.parse(
      ((await gm.get('/api/v1/handouts')).json as { data: unknown }).data,
    ).handouts;

  return { test, lan, gm, device, listen, create, library };
}

describe('the handout library', () => {
  it('the GM writes a document handout, and it waits in the library as a draft', async () => {
    const t = await table();
    const reply = await t.create(CARD);
    expect(reply.status).toBe(201);

    const [handout, ...others] = await t.library();
    expect(others).toEqual([]);
    expect(handout).toMatchObject({
      id: idOf(reply),
      title: 'The ferryman',
      description: 'Met at the river crossing.',
      gmNotes: 'He works for the smugglers.',
      contentType: 'DOCUMENT',
      status: 'DRAFT',
      document: CARD.document,
    });
  });

  it('only a heading is needed: the subtitle, the sections, the quote and the notes are optional', async () => {
    const t = await table();
    expect(
      (await t.create({ title: 'Rumours', document: { heading: 'Heard at the inn' } })).status,
    ).toBe(201);
    expect((await t.library())[0]).toMatchObject({
      description: '',
      gmNotes: '',
      document: { heading: 'Heard at the inn', subtitle: '', sections: [], quote: '' },
    });
  });

  it('refuses an empty title, nine sections and over-long fields, naming each, and changes nothing', async () => {
    const t = await table();
    await t.create(CARD);
    const before = await t.library();
    const section = { label: 'Clue', text: 'Something.' };

    const cases: Array<[string, unknown, string, string]> = [
      ['an empty title', { ...CARD, title: '   ' }, 'title', 'REQUIRED'],
      ['a title of 81', { ...CARD, title: 'x'.repeat(81) }, 'title', 'TOO_LONG'],
      [
        'a description of 1001',
        { ...CARD, description: 'x'.repeat(1001) },
        'description',
        'TOO_LONG',
      ],
      ['GM notes of 1001', { ...CARD, gmNotes: 'x'.repeat(1001) }, 'gmNotes', 'TOO_LONG'],
      ['no heading', { ...CARD, document: { heading: '' } }, 'document.heading', 'REQUIRED'],
      [
        'a subtitle of 161',
        { ...CARD, document: { heading: 'H', subtitle: 'x'.repeat(161) } },
        'document.subtitle',
        'TOO_LONG',
      ],
      [
        'nine sections',
        { ...CARD, document: { heading: 'H', sections: Array(9).fill(section) } },
        'document.sections',
        'TOO_MANY',
      ],
      [
        'a label of 31',
        { ...CARD, document: { heading: 'H', sections: [{ label: 'x'.repeat(31), text: 't' }] } },
        'document.sections.0.label',
        'TOO_LONG',
      ],
      [
        'a section text of 601',
        {
          ...CARD,
          document: { heading: 'H', sections: [section, { label: 'L', text: 'x'.repeat(601) }] },
        },
        'document.sections.1.text',
        'TOO_LONG',
      ],
      [
        'a quote of 401',
        { ...CARD, document: { heading: 'H', quote: 'x'.repeat(401) } },
        'document.quote',
        'TOO_LONG',
      ],
    ];
    const id = before[0]!.id;
    for (const [what, body, field, code] of cases) {
      for (const reply of [
        await t.create(body),
        await t.gm.patch(`/api/v1/handouts/${id}`, { body }),
      ]) {
        expect(reply.status, what).toBe(400);
        const error = errorOf(reply);
        expect(error.code, what).toBe('VALIDATION_ERROR');
        expect(error.details, what).toContainEqual(expect.objectContaining({ field, code }));
      }
    }
    // Eight sections at their longest are fine: the limits are inclusive.
    const full = {
      ...CARD,
      document: {
        heading: 'H',
        sections: Array(8).fill({ label: 'x'.repeat(30), text: 'y'.repeat(600) }),
      },
    };
    expect(
      (await t.gm.patch(`/api/v1/handouts/${id}`, { body: { document: full.document } })).status,
    ).toBe(204);
    await t.gm.patch(`/api/v1/handouts/${id}`, { body: { document: CARD.document } });

    expect((await t.library()).map(({ updatedAt: _u, ...rest }) => rest)).toEqual(
      before.map(({ updatedAt: _u, ...rest }) => rest),
    );
    // A field the contract does not know, or the content type, cannot be slipped in either.
    expect((await t.create({ ...CARD, status: 'PUBLISHED' })).status).toBe(400);
    expect(
      (await t.gm.patch(`/api/v1/handouts/${id}`, { body: { contentType: 'IMAGE' } })).status,
    ).toBe(400);
  });

  it('the GM edits any field, and deletes a handout for good', async () => {
    const t = await table();
    const id = idOf(await t.create(CARD));
    await t.create({ title: 'Second', document: { heading: 'Two' } });
    const created = (await t.library())[0]!;
    t.test.clock.advance(60_000);

    const edited = await t.gm.patch(`/api/v1/handouts/${id}`, {
      body: {
        title: 'The old ferryman',
        gmNotes: '',
        document: { ...CARD.document, sections: [{ label: 'Looks', text: 'Two boots now.' }] },
      },
    });
    expect(edited.status).toBe(204);
    const after = (await t.library())[0]!;
    expect(after).toMatchObject({
      title: 'The old ferryman',
      description: CARD.description,
      gmNotes: '',
      status: 'DRAFT',
      document: {
        heading: CARD.document.heading,
        sections: [{ label: 'Looks', text: 'Two boots now.' }],
      },
    });
    expect(Date.parse(after.updatedAt) - Date.parse(created.updatedAt)).toBe(60_000);

    expect((await t.gm.delete(`/api/v1/handouts/${id}`)).status).toBe(204);
    expect((await t.library()).map((h) => h.title)).toEqual(['Second']);
  });

  it('an unknown handout is HANDOUT_NOT_FOUND', async () => {
    const t = await table();
    for (const reply of [
      await t.gm.patch('/api/v1/handouts/nope', { body: { title: 'X' } }),
      await t.gm.delete('/api/v1/handouts/nope'),
    ]) {
      expect(reply.status).toBe(404);
      expect(errorOf(reply).code).toBe('HANDOUT_NOT_FOUND');
    }
  });

  it('survives a restart', async () => {
    const t = await table();
    await t.create(CARD);
    const before = await t.library();
    const restarted = await t.test.restart();
    servers.splice(servers.indexOf(t.test), 1, restarted);
    const gm = await gmClientFor(restarted.server.url);
    expect(
      gmHandoutsModuleSchema.parse(
        ((await gm.get('/api/v1/handouts')).json as { data: unknown }).data,
      ).handouts,
    ).toEqual(before);
  });

  it('only the GM reads or changes the library: a phone, a tablet, a TV and a waiting device are refused', async () => {
    const t = await table();
    const id = idOf(await t.create(CARD));
    for (const [label, deviceClass, view] of [
      ['phone', 'PLAYER', 'player'],
      ['tablet', 'INTERACTIVE', 'interactive'],
      ['tv', 'DISPLAY', 'display'],
      ['waiting', undefined, 'join'],
    ] as const) {
      const { client } = await t.device(label, deviceClass);
      const attempts = [
        client.get('/api/v1/handouts'),
        client.post('/api/v1/handouts', { body: CARD, view }),
        client.patch(`/api/v1/handouts/${id}`, { body: { title: 'Hacked' }, view }),
        client.delete(`/api/v1/handouts/${id}`, { view }),
      ];
      for (const reply of await Promise.all(attempts)) expect(reply.status, label).toBe(403);
    }
    expect((await new TestClient(t.lan, 'stranger').get('/api/v1/handouts')).status).toBe(403);
    expect(await t.library()).toEqual([expect.objectContaining({ title: CARD.title })]);
  });

  it('keeps every text exactly as written, spacing and line breaks included; only the ends are trimmed', async () => {
    const t = await table();
    const spaced = 'Two  spaces,\ta tab,\nand a line break.';
    await t.create({
      title: `  ${spaced}  `,
      description: spaced,
      document: {
        heading: spaced,
        subtitle: spaced,
        sections: [{ label: 'A  b', text: spaced }],
        quote: spaced,
      },
    });
    expect((await t.library())[0]).toMatchObject({
      title: spaced,
      description: spaced,
      document: {
        heading: spaced,
        subtitle: spaced,
        sections: [{ label: 'A  b', text: spaced }],
        quote: spaced,
      },
    });
  });

  it('far over a limit is still refused with its reason, not a vague one', async () => {
    const t = await table();
    const huge = await t.create({ ...CARD, description: 'x'.repeat(5000) });
    expect(errorOf(huge).details).toContainEqual({
      field: 'description',
      code: 'TOO_LONG',
      params: { max: 1000 },
    });
    const many = await t.create({
      ...CARD,
      document: { heading: 'H', sections: Array(60).fill({ label: 'L', text: 'T' }) },
    });
    expect(errorOf(many).details).toContainEqual({
      field: 'document.sections',
      code: 'TOO_MANY',
      params: { max: 8 },
    });
    expect(await t.library()).toEqual([]);
  });

  it('text that looks like markup arrives byte-identical', async () => {
    const t = await table();
    const markup = '<img src=x onerror="alert(1)"> & <b>bold</b> &amp; </script>';
    const id = idOf(
      await t.create({
        title: '<script>alert("t")</script>',
        description: markup,
        gmNotes: markup,
        document: {
          heading: '<h1>H</h1>',
          subtitle: markup,
          sections: [{ label: '<i>', text: markup }],
          quote: markup,
        },
      }),
    );
    const gmSocket = await t.listen('gm', t.gm);
    await until(() => gmSocket.snapshots.length > 0, 'the GM snapshot');
    const fromSnapshot = gmHandoutsModuleSchema.parse(
      gmSocket.snapshots.at(-1)!.modules.handouts,
    ).handouts;
    for (const handout of [(await t.library())[0]!, fromSnapshot[0]!]) {
      expect(handout).toMatchObject({
        id,
        title: '<script>alert("t")</script>',
        description: markup,
        gmNotes: markup,
        document: {
          heading: '<h1>H</h1>',
          subtitle: markup,
          sections: [{ label: '<i>', text: markup }],
          quote: markup,
        },
      });
    }
  });
});

describe('the handouts slice of the snapshot', () => {
  it('the GM receives the whole library, GM notes included, and every change at once', async () => {
    const t = await table();
    const gmSocket = await t.listen('gm', t.gm);
    await until(() => gmSocket.snapshots.length > 0, 'the GM snapshot');
    expect(
      gmHandoutsModuleSchema.parse(gmSocket.snapshots.at(-1)!.modules.handouts).handouts,
    ).toEqual([]);

    const id = idOf(await t.create(CARD));
    const handouts = () =>
      gmHandoutsModuleSchema.parse(gmSocket.snapshots.at(-1)!.modules.handouts).handouts;
    await until(() => handouts().length === 1, 'the new handout in the GM snapshot');
    expect(handouts()[0]).toMatchObject({ id, gmNotes: CARD.gmNotes, status: 'DRAFT' });

    await t.gm.patch(`/api/v1/handouts/${id}`, { body: { title: 'Renamed' } });
    await until(() => handouts()[0]?.title === 'Renamed', 'the edit in the GM snapshot');
    await t.gm.delete(`/api/v1/handouts/${id}`);
    await until(() => handouts().length === 0, 'the deletion in the GM snapshot');
  });

  it('secret search: a GM note and a draft never reach a phone, a tablet, a TV or a waiting device', async () => {
    const t = await table();
    const NOTE = 'Marker-note-7f3a: the ferryman is the smugglers’ boss';
    const DRAFT_TITLE = 'Marker-draft-91c2';
    const DRAFT_TEXT = 'Marker-text-c55e';

    const phone = await t.device('phone', 'PLAYER');
    const tablet = await t.device('tablet', 'INTERACTIVE');
    const tv = await t.device('tv', 'DISPLAY');
    const waiting = await t.device('waiting');
    const everyone = [phone, tablet, tv, waiting];
    const sockets: Listening[] = [];
    for (const [view, who] of [
      ['player', phone],
      ['interactive', tablet],
      ['display', tv],
      ['join', waiting],
    ] as const)
      sockets.push(await t.listen(view, who.client));
    await until(() => sockets.every((s) => s.snapshots.length > 0), 'every first snapshot');

    // Made and edited while every device is connected. The gateway sends a device a snapshot only when its view
    // changes, so a leak would show up as new snapshots; the GM's socket tells when every change has gone out.
    const gmSocket = await t.listen('gm', t.gm);
    const id = idOf(
      await t.create({
        title: DRAFT_TITLE,
        gmNotes: NOTE,
        document: { heading: DRAFT_TEXT, sections: [{ label: 'Secret', text: DRAFT_TEXT }] },
      }),
    );
    const other = idOf(await t.create({ ...CARD, gmNotes: NOTE }));
    await t.gm.patch(`/api/v1/handouts/${other}`, { body: { description: 'Edited.' } });
    await until(
      () =>
        gmHandoutsModuleSchema
          .parse(gmSocket.snapshots.at(-1)?.modules.handouts ?? { handouts: [] })
          .handouts.some((h) => h.description === 'Edited.'),
      'the GM to see every change',
    );
    await sleep(200);
    for (const who of everyone) await who.client.get('/api/v1/handouts');

    for (const secret of [NOTE, 'Marker-note-7f3a', DRAFT_TITLE, DRAFT_TEXT, id, other, CARD.title])
      for (const who of everyone) expectNoSecret(secret, who.client.received);
    // A waiting device must not even learn that the slice exists. A phone gets an empty list (it holds no character,
    // and nothing is published), and a tablet or a TV gets "the map": nothing is shown on a screen.
    const [phoneSocket, tabletSocket, tvSocket, waitingSocket] = sockets;
    expect(Object.keys(waitingSocket!.snapshots.at(-1)!.modules)).not.toContain('handouts');
    expect(phoneSocket!.snapshots.at(-1)!.modules.handouts).toEqual({ handouts: [] });
    for (const socket of [tabletSocket, tvSocket])
      expect(socket!.snapshots.at(-1)!.modules.handouts).toEqual({ shown: null });
  });
});
