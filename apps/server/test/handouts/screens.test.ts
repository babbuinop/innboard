import { afterEach, describe, expect, it } from 'vitest';
import {
  errorEnvelopeSchema,
  gmDevicesResponseSchema,
  gmHandoutsModuleSchema,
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
 * Showing document handouts on the screens (ticket 06, ADR-028). Driven from outside, as a device would: HTTP for
 * the GM, and the snapshot a tablet or a TV receives for what it displays. Pictures on screens are ticket 07.
 */

const servers: TestServer[] = [];
const sockets: Listening[] = [];

afterEach(async () => {
  for (const listening of sockets.splice(0)) listening.socket.close();
  for (const server of servers.splice(0).reverse()) await server.close();
});

const errorOf = (reply: { json: unknown }) => errorEnvelopeSchema.parse(reply.json).error;
const idOf = (reply: { json: unknown }) => (reply.json as { data: { id: string } }).data.id;

const card = (title: string) => ({
  title,
  description: `About ${title}.`,
  gmNotes: `Notes of ${title}.`,
  document: {
    heading: `Heading of ${title}`,
    subtitle: `Subtitle of ${title}`,
    sections: [{ label: 'Looks', text: `Looks of ${title}` }],
    quote: `Quote of ${title}`,
  },
});

/** What a screen may receive of the handout it shows: the phone's shape, and nothing about status or grants. */
const SCREEN_KEYS = ['contentType', 'description', 'document', 'id', 'title', 'updatedAt'];

interface ShownHandout {
  id: string;
  title: string;
  document: { heading: string };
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
    const id = await deviceIdOf(shortId);
    if (deviceClass) {
      await gm.post(`/api/v1/devices/${id}/assign`, { body: { deviceClass }, view: 'gm' });
    }
    return { client, shortId, id };
  };
  const listen = async (view: string, client: TestClient) => {
    const listening = await openSocket(lan, view, client);
    sockets.push(listening);
    return listening;
  };

  /** A tablet or a TV that is connected, with what it currently displays. */
  const screen = async (label: string, deviceClass: 'INTERACTIVE' | 'DISPLAY') => {
    const made = await device(label, deviceClass);
    const listening = await listen(
      deviceClass === 'INTERACTIVE' ? 'interactive' : 'display',
      made.client,
    );
    await until(() => listening.snapshots.length > 0, `${label}'s first snapshot`);
    const shown = (): ShownHandout | null =>
      (listening.snapshots.at(-1)!.modules.handouts as { shown: ShownHandout | null } | undefined)
        ?.shown ?? null;
    return { ...made, listening, shown };
  };

  const create = async (title: string) =>
    idOf(await gm.post('/api/v1/handouts', { body: card(title), view: 'gm' }));
  const publish = (id: string) => gm.post(`/api/v1/handouts/${id}/publish`, { view: 'gm' });
  const publishedHandout = async (title: string) => {
    const id = await create(title);
    expect((await publish(id)).status).toBe(204);
    return id;
  };
  const show = (target: string, handoutId: string | null) =>
    gm.put(`/api/v1/table/screens/${target}/handout`, { body: { handoutId } });
  const library = async () =>
    gmHandoutsModuleSchema.parse(
      ((await gm.get('/api/v1/handouts')).json as { data: unknown }).data,
    );

  return {
    test,
    lan,
    gm,
    device,
    listen,
    screen,
    create,
    publish,
    publishedHandout,
    show,
    library,
  };
}

describe('showing a handout on a screen', () => {
  it('puts it on the tablet and on one TV while the other TV keeps the map', async () => {
    const t = await table();
    const letter = await t.publishedHandout('Letter');
    const tablet = await t.screen('tablet', 'INTERACTIVE');
    const tvA = await t.screen('tv-a', 'DISPLAY');
    const tvB = await t.screen('tv-b', 'DISPLAY');
    expect([tablet.shown(), tvA.shown(), tvB.shown()]).toEqual([null, null, null]);

    expect((await t.show('interactive', letter)).status).toBe(204);
    expect((await t.show(tvA.id, letter)).status).toBe(204);

    await until(() => tablet.shown() !== null && tvA.shown() !== null, 'the screens to show it');
    expect(tablet.shown()).toMatchObject({ id: letter, title: 'Letter' });
    expect(tvA.shown()).toMatchObject({ id: letter, title: 'Letter' });
    expect(Object.keys(tvA.shown()!).sort()).toEqual(SCREEN_KEYS);
    await sleep(150);
    expect(tvB.shown()).toBeNull();
  });

  it('replaces what a screen showed, and null sends it back to the map', async () => {
    const t = await table();
    const first = await t.publishedHandout('First');
    const second = await t.publishedHandout('Second');
    const tv = await t.screen('tv', 'DISPLAY');

    await t.show(tv.id, first);
    await until(() => tv.shown()?.id === first, 'the first handout');
    await t.show(tv.id, second);
    await until(() => tv.shown()?.id === second, 'the second replacing it');

    expect((await t.show(tv.id, null)).status).toBe(204);
    await until(() => tv.shown() === null, 'the map again');
    // Back to the map when nothing is shown is not an error.
    expect((await t.show(tv.id, null)).status).toBe(204);
  });

  it('refuses a handout that is not published as BUSINESS_RULE_VIOLATION and changes nothing', async () => {
    const t = await table();
    const shownNow = await t.publishedHandout('Shown');
    const draft = await t.create('Draft');
    const archived = await t.create('Archived');
    await t.gm.post(`/api/v1/handouts/${archived}/archive`, { view: 'gm' });
    const tv = await t.screen('tv', 'DISPLAY');
    await t.show(tv.id, shownNow);
    await until(() => tv.shown()?.id === shownNow, 'the shown handout');

    for (const id of [draft, archived]) {
      const reply = await t.show(tv.id, id);
      expect(reply.status).toBe(422);
      expect(errorOf(reply).code).toBe('BUSINESS_RULE_VIOLATION');
    }
    await sleep(150);
    expect(tv.shown()?.id).toBe(shownNow);
    const library = await t.library();
    expect(library.handouts.find((h) => h.id === shownNow)!.shownOn).toEqual([tv.id]);
    expect(library.handouts.find((h) => h.id === draft)!.shownOn).toEqual([]);
  });

  it('answers 404 for an unknown handout, an unknown target, and a device that is not a TV or the tablet class', async () => {
    const t = await table();
    const letter = await t.publishedHandout('Letter');
    const tv = await t.screen('tv', 'DISPLAY');
    const phone = await t.device('phone', 'PLAYER');
    const waiting = await t.device('waiting');

    const unknownHandout = await t.show(tv.id, 'no-such-handout');
    expect(unknownHandout.status).toBe(404);
    expect(errorOf(unknownHandout).code).toBe('HANDOUT_NOT_FOUND');
    for (const target of ['no-such-screen', phone.id, waiting.id]) {
      const reply = await t.show(target, letter);
      expect(reply.status, target).toBe(404);
      expect(errorOf(reply).code, target).toBe('NOT_FOUND');
    }
    // "Back to the map" on an unknown target is just as unknown.
    expect((await t.show('no-such-screen', null)).status).toBe(404);
    expect((await t.library()).handouts[0]!.shownOn).toEqual([]);
  });

  it('refuses a body that is not { handoutId }', async () => {
    const t = await table();
    expect((await t.gm.put('/api/v1/table/screens/interactive/handout', { body: {} })).status).toBe(
      400,
    );
    expect(
      (await t.gm.put('/api/v1/table/screens/interactive/handout', { body: { handoutId: 3 } }))
        .status,
    ).toBe(400);
  });
});

describe('what sends a screen back to the map', () => {
  it('archiving the handout clears every screen showing it, and only those', async () => {
    const t = await table();
    const letter = await t.publishedHandout('Letter');
    const other = await t.publishedHandout('Other');
    const tablet = await t.screen('tablet', 'INTERACTIVE');
    const tvA = await t.screen('tv-a', 'DISPLAY');
    const tvB = await t.screen('tv-b', 'DISPLAY');
    await t.show('interactive', letter);
    await t.show(tvA.id, letter);
    await t.show(tvB.id, other);
    await until(() => !!tablet.shown() && !!tvA.shown() && !!tvB.shown(), 'every screen');

    expect((await t.gm.post(`/api/v1/handouts/${letter}/archive`, { view: 'gm' })).status).toBe(
      204,
    );
    await until(() => tablet.shown() === null && tvA.shown() === null, 'the maps again');
    expect(tvB.shown()?.id).toBe(other);
    // Unarchiving and publishing it again does not put it back on a screen: archiving forgot where it was shown.
    await t.gm.post(`/api/v1/handouts/${letter}/unarchive`, { view: 'gm' });
    await t.publish(letter);
    await sleep(150);
    expect([tablet.shown(), tvA.shown()]).toEqual([null, null]);
    expect((await t.library()).handouts.find((h) => h.id === letter)!.shownOn).toEqual([]);
  });

  it('deleting the handout clears every screen showing it', async () => {
    const t = await table();
    const letter = await t.publishedHandout('Letter');
    const tablet = await t.screen('tablet', 'INTERACTIVE');
    const tv = await t.screen('tv', 'DISPLAY');
    await t.show('interactive', letter);
    await t.show(tv.id, letter);
    await until(() => !!tablet.shown() && !!tv.shown(), 'both screens');

    expect((await t.gm.delete(`/api/v1/handouts/${letter}`)).status).toBe(204);
    await until(() => tablet.shown() === null && tv.shown() === null, 'the maps again');
  });

  it('disconnecting a TV forgets what it showed, so it joins again on the map', async () => {
    const t = await table();
    const letter = await t.publishedHandout('Letter');
    const tv = await t.screen('tv', 'DISPLAY');
    await t.show(tv.id, letter);
    await until(() => tv.shown()?.id === letter, 'the TV to show it');

    expect((await t.gm.post(`/api/v1/devices/${tv.id}/revoke`, { view: 'gm' })).status).toBe(200);
    expect((await t.library()).handouts[0]!.shownOn).toEqual([]);
    // The same address becomes a TV again, as the GM assigns the class once more: still the map.
    const again = await t.device('tv-again', 'DISPLAY');
    const listening = await t.listen('display', again.client);
    await until(() => listening.snapshots.length > 0, 'the new TV');
    expect(listening.snapshots.at(-1)!.modules.handouts).toEqual({ shown: null });
  });

  it('giving a TV another class forgets what it showed', async () => {
    const t = await table();
    const letter = await t.publishedHandout('Letter');
    const tv = await t.screen('tv', 'DISPLAY');
    await t.show(tv.id, letter);
    await until(() => tv.shown()?.id === letter, 'the TV to show it');

    await t.gm.post(`/api/v1/devices/${tv.id}/assign`, {
      body: { deviceClass: 'PLAYER' },
      view: 'gm',
    });
    await t.gm.post(`/api/v1/devices/${tv.id}/assign`, {
      body: { deviceClass: 'DISPLAY' },
      view: 'gm',
    });
    expect((await t.library()).handouts[0]!.shownOn).toEqual([]);
  });

  it('choosing the same class again keeps what a TV shows', async () => {
    const t = await table();
    const letter = await t.publishedHandout('Letter');
    const tv = await t.screen('tv', 'DISPLAY');
    await t.show(tv.id, letter);
    await until(() => tv.shown()?.id === letter, 'the TV to show it');

    await t.gm.post(`/api/v1/devices/${tv.id}/assign`, {
      body: { deviceClass: 'DISPLAY' },
      view: 'gm',
    });
    expect((await t.library()).handouts[0]!.shownOn).toEqual([tv.id]);
  });

  it('survives a restart: the tablet and the TV still show it, and the other TV still shows the map', async () => {
    const t = await table();
    const letter = await t.publishedHandout('Letter');
    const tablet = await t.device('tablet', 'INTERACTIVE');
    const tv = await t.device('tv', 'DISPLAY');
    const otherTv = await t.device('other-tv', 'DISPLAY');
    await t.show('interactive', letter);
    await t.show(tv.id, letter);

    const restarted = await t.test.restart();
    servers.splice(servers.indexOf(t.test), 1, restarted);
    const lan = await restarted.startSession();
    const gm = await gmClientFor(restarted.server.url);
    const library = gmHandoutsModuleSchema.parse(
      ((await gm.get('/api/v1/handouts')).json as { data: unknown }).data,
    );
    expect(library.handouts[0]!.shownOn.sort()).toEqual(['interactive', tv.id].sort());

    const shownTo = async (view: string, who: { client: TestClient }) => {
      const listening = await openSocket(lan, view, who.client);
      sockets.push(listening);
      await until(() => listening.snapshots.length > 0, `${view} snapshot`);
      return (listening.snapshots.at(-1)!.modules.handouts as { shown: ShownHandout | null }).shown;
    };
    expect((await shownTo('interactive', tablet))?.id).toBe(letter);
    expect((await shownTo('display', tv))?.id).toBe(letter);
    expect(await shownTo('display', otherTv)).toBeNull();
  });
});

describe('who may use the route', () => {
  it('only the GM: a phone, a tablet, a TV and a waiting device are each refused, and nothing changes', async () => {
    const t = await table();
    const letter = await t.publishedHandout('Letter');
    const tv = await t.device('tv', 'DISPLAY');
    for (const [label, deviceClass, view] of [
      ['phone', 'PLAYER', 'player'],
      ['tablet', 'INTERACTIVE', 'interactive'],
      ['tv', 'DISPLAY', 'display'],
      ['waiting', undefined, 'join'],
    ] as const) {
      const { client } = await t.device(label, deviceClass);
      for (const target of ['interactive', tv.id]) {
        const reply = await client.put(`/api/v1/table/screens/${target}/handout`, {
          body: { handoutId: letter },
          view,
        });
        expect(reply.status, `${label} → ${target}`).toBe(403);
      }
    }
    const stranger = new TestClient(t.lan, 'stranger');
    expect(
      (
        await stranger.put('/api/v1/table/screens/interactive/handout', {
          body: { handoutId: letter },
        })
      ).status,
    ).toBe(403);
    expect((await t.library()).handouts[0]!.shownOn).toEqual([]);
  });
});

describe('the secret-search gate', () => {
  it('a TV never receives what another target shows, nor a draft, GM notes or grants', async () => {
    const t = await table();
    const MARK = {
      tablet: 'Marker-tablet-5c21',
      tvA: 'Marker-tv-a-93de',
      tvB: 'Marker-tv-b-e07a',
      draft: 'Marker-draft-1b6f',
    };
    const make = async (marker: string, publish = true) => {
      const id = idOf(
        await t.gm.post('/api/v1/handouts', {
          view: 'gm',
          body: {
            title: marker,
            description: marker,
            gmNotes: `${marker}-notes`,
            document: {
              heading: marker,
              subtitle: marker,
              sections: [{ label: marker, text: marker }],
              quote: marker,
            },
          },
        }),
      );
      if (publish) await t.publish(id);
      return id;
    };
    const onTablet = await make(MARK.tablet);
    const onA = await make(MARK.tvA);
    const onB = await make(MARK.tvB);
    const draft = await make(MARK.draft, false);

    const tablet = await t.screen('tablet', 'INTERACTIVE');
    const tvA = await t.screen('tv-a', 'DISPLAY');
    const tvB = await t.screen('tv-b', 'DISPLAY');
    const gmSocket = await t.listen('gm', t.gm);
    await t.show('interactive', onTablet);
    await t.show(tvA.id, onA);
    await t.show(tvB.id, onB);
    await t.gm.put(
      `/api/v1/handouts/${onA}/grants/${idOf(await t.gm.post('/api/v1/characters', { body: { name: 'Mira' }, view: 'gm' }))}`,
    );
    await until(
      () =>
        gmHandoutsModuleSchema
          .parse(gmSocket.snapshots.at(-1)?.modules.handouts ?? { handouts: [] })
          .handouts.filter((h) => h.shownOn.length > 0).length === 3,
      'the GM to see every screen',
    );
    await until(() => !!tablet.shown() && !!tvA.shown() && !!tvB.shown(), 'every screen');
    await sleep(200);
    for (const who of [tablet, tvA, tvB]) {
      await who.client.get('/api/v1/handouts');
      await who.client.get(`/api/v1/handouts/${onA}/image`);
    }

    // What each screen shows is its own; every other marker, every id and every note must be absent.
    const own = new Map([
      [tablet, [MARK.tablet, onTablet]],
      [tvA, [MARK.tvA, onA]],
      [tvB, [MARK.tvB, onB]],
    ]);
    const everything = [
      ...Object.values(MARK),
      ...Object.values(MARK).map((m) => `${m}-notes`),
      onTablet,
      onA,
      onB,
      draft,
    ];
    for (const [who, mine] of own) {
      for (const secret of everything) {
        if (mine.includes(secret)) continue;
        expectNoSecret(secret, who.client.received);
      }
      // Its own handout's notes never reach it either, and nothing says what the other screens show.
      expectNoSecret(`${mine[0]}-notes`, who.client.received);
    }
    expectNoSecret(tvA.id, tvB.client.received);
    expectNoSecret(tvB.id, tvA.client.received);
    expectNoSecret('shownOn', tvA.client.received);
    expectNoSecret('grantedTo', tvA.client.received);
  });
});

describe('the table closing the handout shown on the tablet (ADR-034)', () => {
  const CLOSE = '/api/v1/devices/me/screen/handout';
  const close = (client: TestClient, view = 'interactive') => client.delete(CLOSE, { view });

  it('sends the tablet back to the map, tells the console, and never touches a TV', async () => {
    const t = await table();
    const letter = await t.publishedHandout('Letter');
    const tablet = await t.screen('tablet', 'INTERACTIVE');
    const tv = await t.screen('tv', 'DISPLAY');
    await t.show('interactive', letter);
    await t.show(tv.id, letter);
    await until(() => !!tablet.shown() && !!tv.shown(), 'both screens');

    expect((await close(tablet.client)).status).toBe(204);

    await until(() => tablet.shown() === null, 'the map again');
    await sleep(150);
    expect(tv.shown()?.id).toBe(letter);
    expect((await t.library()).handouts[0]!.shownOn).toEqual([tv.id]);
    // A second finger on the same button is not an error.
    expect((await close(tablet.client)).status).toBe(204);
  });

  it('takes no target and no handout: whatever is sent with it, only the tablet is emptied', async () => {
    const t = await table();
    const letter = await t.publishedHandout('Letter');
    const other = await t.publishedHandout('Other');
    const tablet = await t.screen('tablet', 'INTERACTIVE');
    const tv = await t.screen('tv', 'DISPLAY');
    await t.show('interactive', letter);
    await t.show(tv.id, letter);
    await until(() => !!tablet.shown() && !!tv.shown(), 'both screens');

    const reply = await tablet.client.delete(`${CLOSE}?target=${tv.id}`, {
      view: 'interactive',
      body: { target: tv.id, handoutId: other },
    });
    expect(reply.status).toBe(204);

    await until(() => tablet.shown() === null, 'the map again');
    await sleep(150);
    expect(tv.shown()?.id).toBe(letter);
  });

  it('refuses a TV, a phone, a waiting device and a browser that never joined, and changes nothing', async () => {
    const t = await table();
    const letter = await t.publishedHandout('Letter');
    const tablet = await t.screen('tablet', 'INTERACTIVE');
    const tv = await t.screen('tv', 'DISPLAY');
    const phone = await t.device('phone', 'PLAYER');
    const waiting = await t.device('waiting');
    await t.show('interactive', letter);
    await t.show(tv.id, letter);
    await until(() => !!tablet.shown() && !!tv.shown(), 'both screens');

    const refused = [
      ['TV', tv.client, 'display', 403, 'FORBIDDEN'],
      // A TV that claims to be the tablet is still a TV: the class is the GM's assignment, never the header.
      ['TV posing as the tablet', tv.client, 'interactive', 403, 'FORBIDDEN'],
      ['phone', phone.client, 'player', 403, 'FORBIDDEN'],
      ['waiting device', waiting.client, 'join', 403, 'FORBIDDEN'],
      ['stranger', new TestClient(t.lan, 'stranger'), 'interactive', 401, 'UNAUTHORIZED'],
    ] as const;
    for (const [who, client, view, status, code] of refused) {
      const reply = await close(client, view);
      expect(reply.status, who).toBe(status);
      expect(errorOf(reply).code, who).toBe(code);
    }

    await sleep(150);
    expect([tablet.shown()?.id, tv.shown()?.id]).toEqual([letter, letter]);
    expect((await t.library()).handouts[0]!.shownOn.sort()).toEqual(['interactive', tv.id].sort());
  });

  it('lets the GM’s computer stand in for the tablet, and forgets a disconnected one', async () => {
    const t = await table();
    const letter = await t.publishedHandout('Letter');
    const tablet = await t.screen('tablet', 'INTERACTIVE');
    await t.show('interactive', letter);

    expect((await close(t.gm)).status).toBe(204);
    expect((await t.library()).handouts[0]!.shownOn).toEqual([]);

    await t.show('interactive', letter);
    await t.gm.post(`/api/v1/devices/${tablet.id}/revoke`, { view: 'gm' });
    const reply = await close(tablet.client);
    expect(reply.status).toBe(401);
    expect(errorOf(reply).code).toBe('UNAUTHORIZED');
    expect((await t.library()).handouts[0]!.shownOn).toEqual(['interactive']);
  });
});
