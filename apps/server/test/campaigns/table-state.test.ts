import { afterEach, describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { openDatabase } from '@innboard/database';
import {
  gmCharactersModuleSchema,
  gmDevicesResponseSchema,
  gmHandoutsModuleSchema,
  gmMapsModuleSchema,
} from '@innboard/contracts';
import { expectNoSecret } from '@innboard/test-utils';
import {
  bootTestServer,
  gmComputerClientFor,
  openSocket,
  sleep,
  TestClient,
  type Listening,
  type TestServer,
} from '../../src/harness/test-server.js';

/*
 * Each campaign remembers where the last evening ended (studio ticket 05, ADR-030, ADR-023 amended, DOMAIN_MODEL
 * §19.3 and §21.2a). Driven from outside: the GM's HTTP calls, each device's own snapshot, and the campaign's
 * database on disk. The demo campaign is "Demo campaign" (characters Ada and Bram, two maps, two handouts).
 */

const servers: TestServer[] = [];
const sockets: Listening[] = [];
afterEach(async () => {
  for (const listening of sockets.splice(0)) listening.socket.close();
  for (const server of servers.splice(0).reverse()) await server.close();
});

const idOf = (reply: { json: unknown }) => (reply.json as { data: { id: string } }).data.id;

async function boot() {
  let test = await bootTestServer({ campaign: 'demo' });
  servers.push(test);
  let gm = await gmComputerClientFor(test.server.url);
  // A session plays the open campaign, so a switch needs it stopped (ticket 07): it runs only while a phone is in use.
  let lan = '';
  let running = false;
  const phones: TestClient[] = [];
  const data = async (path: string): Promise<unknown> => {
    const reply = await gm.get(path);
    expect(reply.status, path).toBe(200);
    return (reply.json as { data: unknown }).data;
  };
  const library = async () =>
    (
      (await gm.get('/api/v1/campaigns')).json as {
        data: Array<{ id: string; name: string; path: string; open: boolean }>;
      }
    ).data;
  const demoId = (await library())[0]!.id;
  const second = idOf(await gm.post('/api/v1/campaigns', { body: { name: 'Second' }, view: 'gm' }));
  const startSession = async () => {
    if (running) return;
    lan = await test.startSession();
    running = true;
    for (const phone of phones) phone.rebase(lan);
  };
  const stopSession = async () => {
    if (!running) return;
    expect((await gm.post('/api/v1/session/stop', { view: 'gm' })).status).toBe(200);
    running = false;
  };
  const open = async (id: string) => {
    await stopSession();
    expect((await gm.post(`/api/v1/campaigns/${id}/open`, { view: 'gm' })).status).toBe(204);
  };
  const close = async () => {
    await stopSession();
    expect((await gm.post('/api/v1/campaigns/close', { view: 'gm' })).status).toBe(204);
  };
  const characters = async () => gmCharactersModuleSchema.parse(await data('/api/v1/characters'));
  /** Who holds each character of the open campaign, as the GM's list says it: name to short id. */
  const heldBy = async (): Promise<Record<string, string | null>> =>
    Object.fromEntries(
      (await characters()).characters.map((c) => [c.name, c.heldBy?.shortId ?? null]),
    );
  const idByName = async (name: string) =>
    (await characters()).characters.find((c) => c.name === name)!.id;
  const devices = async () => gmDevicesResponseSchema.parse((await gm.get('/api/v1/devices')).json);
  const joinAs = async (label: string, deviceClass: string) => {
    await startSession();
    const client = new TestClient(lan, label);
    phones.push(client);
    const shortId = await client.join();
    const id = (await devices()).data.find((d) => d.shortId === shortId)!.id;
    await gm.post(`/api/v1/devices/${id}/assign`, { body: { deviceClass }, view: 'gm' });
    return { client, shortId, id };
  };
  const claim = async (phone: { client: TestClient }, characterId: string) => {
    await startSession();
    return phone.client.post('/api/v1/devices/me/character', {
      body: { characterId },
      view: 'player',
    });
  };
  const free = async (phone: { client: TestClient }) => {
    await startSession();
    return phone.client.delete('/api/v1/devices/me/character', { view: 'player' });
  };
  const own = async (phone: { client: TestClient }) => {
    await startSession();
    return (
      (await phone.client.get('/api/v1/devices/me/characters')).json as {
        data: { ownCharacterId: string | null };
      }
    ).data.ownCharacterId;
  };
  const restart = async () => {
    test = await test.restart();
    servers.push(test);
    gm = await gmComputerClientFor(test.server.url);
    running = false;
  };
  return {
    get test() {
      return test;
    },
    get gm() {
      return gm;
    },
    get lan() {
      return lan;
    },
    data,
    library,
    demoId,
    second,
    open,
    close,
    startSession,
    free,
    characters,
    heldBy,
    idByName,
    devices,
    joinAs,
    claim,
    own,
    restart,
  };
}
type World = Awaited<ReturnType<typeof boot>>;

/** The campaign's database as the application itself opens it, to look at what is on disk or to plant a row. */
const databaseOf = (folder: string) => openDatabase(join(folder, 'campaign.sqlite'));

/** A character in the second campaign, so a phone has something to hold there. */
async function cleoIn(w: World): Promise<string> {
  await w.open(w.second);
  return idOf(await w.gm.post('/api/v1/characters', { body: { name: 'Cleo' }, view: 'gm' }));
}

describe("a phone's character belongs to the campaign", () => {
  it('comes back when the GM switches to another campaign and back, and the phone keeps one per campaign', async () => {
    const w = await boot();
    const phone = await w.joinAs('phone', 'PLAYER');
    const ada = await w.idByName('Ada');
    expect((await w.claim(phone, ada)).status).toBe(200);
    expect(await w.heldBy()).toEqual({ Ada: phone.shortId, Bram: null });

    // Another campaign: the same phone holds nothing there yet, and takes Cleo.
    const cleo = await cleoIn(w);
    expect(await w.heldBy()).toEqual({ Cleo: null });
    expect(await w.own(phone)).toBeNull();
    expect((await w.claim(phone, cleo)).status).toBe(200);
    expect(await w.own(phone)).toBe(cleo);

    // Back: Ada again, and Cleo is still Cleo's in the other.
    await w.open(w.demoId);
    expect(await w.heldBy()).toEqual({ Ada: phone.shortId, Bram: null });
    expect(await w.own(phone)).toBe(ada);
    await w.open(w.second);
    expect(await w.heldBy()).toEqual({ Cleo: phone.shortId });
    expect(await w.own(phone)).toBe(cleo);
  });

  it('is still held after a restart, and after the GM closes the campaign and opens it again', async () => {
    const w = await boot();
    const phone = await w.joinAs('phone', 'PLAYER');
    expect((await w.claim(phone, await w.idByName('Bram'))).status).toBe(200);

    await w.close();
    await w.open(w.demoId);
    expect(await w.heldBy()).toEqual({ Ada: null, Bram: phone.shortId });

    await w.restart();
    expect(await w.heldBy()).toEqual({ Ada: null, Bram: phone.shortId });
    expect((await w.devices()).data.find((d) => d.id === phone.id)).toMatchObject({
      deviceClass: 'PLAYER',
      characterId: await w.idByName('Bram'),
    });
  });

  it('is freed in one campaign only: Free acts on the open campaign', async () => {
    const w = await boot();
    const phone = await w.joinAs('phone', 'PLAYER');
    await w.claim(phone, await w.idByName('Ada'));
    const cleo = await cleoIn(w);
    await w.claim(phone, cleo);

    expect((await w.free(phone)).status).toBe(204);
    expect(await w.heldBy()).toEqual({ Cleo: null });
    await w.open(w.demoId);
    expect(await w.heldBy()).toEqual({ Ada: phone.shortId, Bram: null });

    // The GM's Free on a phone is the same: it frees the open campaign's hold only.
    await w.open(w.second);
    await w.claim(phone, cleo);
    await w.open(w.demoId);
    expect(
      (await w.gm.delete(`/api/v1/devices/${phone.id}/character`, { view: 'gm' })).status,
    ).toBe(204);
    expect(await w.heldBy()).toEqual({ Ada: null, Bram: null });
    await w.open(w.second);
    expect(await w.heldBy()).toEqual({ Cleo: phone.shortId });
  });

  it('two phones can not hold one character, in a campaign or across a switch', async () => {
    const w = await boot();
    const first = await w.joinAs('first', 'PLAYER');
    const other = await w.joinAs('other', 'PLAYER');
    const ada = await w.idByName('Ada');
    await w.claim(first, ada);
    const taken = await w.claim(other, ada);
    expect(taken.status).toBe(409);
    expect(await w.heldBy()).toEqual({ Ada: first.shortId, Bram: null });
    await cleoIn(w);
    await w.open(w.demoId);
    expect((await w.claim(other, ada)).status).toBe(409);
    expect(await w.own(other)).toBeNull();
  });

  it('is dropped everywhere when the GM disconnects the phone: at once here, on the next open elsewhere', async () => {
    const w = await boot();
    const phone = await w.joinAs('phone', 'PLAYER');
    await w.claim(phone, await w.idByName('Ada'));
    const cleo = await cleoIn(w);
    await w.claim(phone, cleo);
    await w.open(w.demoId);

    expect((await w.gm.post(`/api/v1/devices/${phone.id}/revoke`, { view: 'gm' })).status).toBe(
      200,
    );
    expect(await w.heldBy()).toEqual({ Ada: null, Bram: null });
    // The hold is gone, not merely hidden: another phone can take Ada straight away.
    const early = await w.joinAs('early', 'PLAYER');
    expect((await w.claim(early, await w.idByName('Ada'))).status).toBe(200);
    await w.free(early);

    // Cleo's campaign was closed meanwhile: its row is still there, and it is dropped when the campaign opens.
    const secondPath = (await w.library()).find((entry) => entry.id === w.second)!.path;
    const before = databaseOf(secondPath);
    expect(before.sqlite.prepare('select count(*) as n from character_holds').get()).toEqual({
      n: 1,
    });
    before.close();
    await w.open(w.second);
    expect(await w.heldBy()).toEqual({ Cleo: null });
    const after = databaseOf(secondPath);
    expect(after.sqlite.prepare('select count(*) as n from character_holds').get()).toEqual({
      n: 0,
    });
    after.close();
    // The character is free for another phone.
    const newcomer = await w.joinAs('newcomer', 'PLAYER');
    expect((await w.claim(newcomer, cleo)).status).toBe(200);
  });

  it('is dropped when the GM gives the phone another class: at once here, on the next open elsewhere', async () => {
    const w = await boot();
    const phone = await w.joinAs('phone', 'PLAYER');
    await w.claim(phone, await w.idByName('Ada'));
    const cleo = await cleoIn(w);
    await w.claim(phone, cleo);
    await w.open(w.demoId);

    const assign = (deviceClass: string) =>
      w.gm.post(`/api/v1/devices/${phone.id}/assign`, { body: { deviceClass }, view: 'gm' });
    // The same class again changes nothing.
    expect((await assign('PLAYER')).status).toBe(200);
    expect((await w.heldBy()).Ada).toBe(phone.shortId);

    expect((await assign('INTERACTIVE')).status).toBe(200);
    expect(await w.heldBy()).toEqual({ Ada: null, Bram: null });
    await w.open(w.second);
    expect(await w.heldBy()).toEqual({ Cleo: null });
  });

  it('a hold or a screen naming a device this installation does not know is dropped when the campaign opens', async () => {
    const w = await boot();
    const phone = await w.joinAs('phone', 'PLAYER');
    const ada = await w.idByName('Ada');
    const bram = await w.idByName('Bram');
    await w.claim(phone, ada);
    const handouts = gmHandoutsModuleSchema.parse(await w.data('/api/v1/handouts')).handouts;
    const letter = handouts.find((h) => h.contentType === 'DOCUMENT')!.id;
    await w.gm.post(`/api/v1/handouts/${letter}/publish`, { view: 'gm' });
    await w.gm.put('/api/v1/table/screens/interactive/handout', {
      body: { handoutId: letter },
      view: 'gm',
    });
    await w.close();

    // A folder brought from another computer: a phone and a TV this installation has never seen.
    const path = (await w.library()).find((entry) => entry.id === w.demoId)!.path;
    const db = databaseOf(path);
    db.sqlite
      .prepare('insert into character_holds (character_id, device_id) values (?, ?)')
      .run(bram, 'ghost-phone');
    db.sqlite
      .prepare('insert into screen_handouts (target, handout_id) values (?, ?)')
      .run('ghost-tv', letter);
    db.close();

    await w.open(w.demoId);
    // Control: what belongs here stays (the real phone's hold, the tablets' shared screen).
    expect(await w.heldBy()).toEqual({ Ada: phone.shortId, Bram: null });
    const shown = gmHandoutsModuleSchema
      .parse(await w.data('/api/v1/handouts'))
      .handouts.find((h) => h.id === letter)!.shownOn;
    expect(shown).toEqual(['interactive']);
    const check = databaseOf(path);
    expect(check.sqlite.prepare('select device_id from character_holds').all()).toEqual([
      { device_id: phone.id },
    ]);
    check.close();
  });
});

describe('the table remembers where the last evening ended', () => {
  async function arrange(w: World) {
    const maps = gmMapsModuleSchema.parse(await w.data('/api/v1/maps'));
    const all = maps.dungeons.flatMap((d) => d.maps);
    const reading = all.find((m) => m.name === 'Reading room')!;
    const entrance = all.find((m) => m.name === 'Entrance hall')!;
    const vault = entrance.areas.find((a) => a.hidden)!;
    expect(
      (await w.gm.put('/api/v1/table/map', { body: { mapId: reading.id }, view: 'gm' })).status,
    ).toBe(204);
    expect(
      (await w.gm.patch(`/api/v1/map-areas/${vault.id}`, { body: { hidden: false }, view: 'gm' }))
        .status,
    ).toBe(204);
    const handouts = gmHandoutsModuleSchema.parse(await w.data('/api/v1/handouts')).handouts;
    const letter = handouts.find((h) => h.contentType === 'DOCUMENT')!.id;
    await w.gm.post(`/api/v1/handouts/${letter}/publish`, { view: 'gm' });
    const tv = await w.joinAs('tv', 'DISPLAY');
    expect(
      (
        await w.gm.put(`/api/v1/table/screens/${tv.id}/handout`, {
          body: { handoutId: letter },
          view: 'gm',
        })
      ).status,
    ).toBe(204);
    return { reading, vault, letter, tv };
  }
  async function stateOf(w: World) {
    const maps = gmMapsModuleSchema.parse(await w.data('/api/v1/maps'));
    const handouts = gmHandoutsModuleSchema.parse(await w.data('/api/v1/handouts')).handouts;
    return {
      active: maps.dungeons.flatMap((d) => d.maps).find((m) => m.id === maps.activeMapId)?.name,
      hidden: maps.dungeons.flatMap((d) => d.maps.flatMap((m) => m.areas)).map((a) => a.hidden),
      shownOn: handouts.map((h) => h.shownOn.length).sort(),
    };
  }

  it('keeps the active map, what is revealed and what each screen shows, through a switch, a close and a restart', async () => {
    const w = await boot();
    const { tv } = await arrange(w);
    const expected = { active: 'Reading room', hidden: [false, true], shownOn: [0, 1] };
    expect(await stateOf(w)).toEqual(expected);

    await cleoIn(w);
    // Another campaign has its own table: no map, nothing shown.
    expect((await stateOf(w)).active).toBeUndefined();
    await w.open(w.demoId);
    expect(await stateOf(w)).toEqual(expected);

    await w.close();
    await w.open(w.demoId);
    expect(await stateOf(w)).toEqual(expected);

    await w.restart();
    expect(await stateOf(w)).toEqual(expected);
    // The TV is still a TV and still on the letter: devices never move with a campaign.
    const devices = (await w.devices()).data;
    expect(devices.find((d) => d.id === tv.id)).toMatchObject({
      deviceClass: 'DISPLAY',
      status: 'ASSIGNED',
    });
  });

  it('drops a screen when the TV is disconnected: at once here, and in another campaign when that opens', async () => {
    const w = await boot();
    const { tv, letter } = await arrange(w);
    // A second campaign with its own TV screen, then back.
    await w.open(w.second);
    const note = idOf(
      await w.gm.post('/api/v1/handouts', {
        body: {
          title: 'Note',
          description: '',
          document: { heading: 'Hello', sections: [{ label: 'a', text: 'b' }] },
        },
        view: 'gm',
      }),
    );
    expect((await w.gm.post(`/api/v1/handouts/${note}/publish`, { view: 'gm' })).status).toBe(204);
    expect(
      (
        await w.gm.put(`/api/v1/table/screens/${tv.id}/handout`, {
          body: { handoutId: note },
          view: 'gm',
        })
      ).status,
    ).toBe(204);
    await w.open(w.demoId);

    expect((await w.gm.post(`/api/v1/devices/${tv.id}/revoke`, { view: 'gm' })).status).toBe(200);
    expect((await stateOf(w)).shownOn).toEqual([0, 0]);
    await w.open(w.second);
    const second = gmHandoutsModuleSchema.parse(await w.data('/api/v1/handouts')).handouts;
    expect(second.map((h) => h.shownOn)).toEqual([[]]);
    expect(letter).toBeTruthy();
  });
});

describe('secrecy of holds', () => {
  it('a phone, a TV and a waiting device never learn which device holds a character', async () => {
    const w = await boot();
    const holder = await w.joinAs('holder', 'PLAYER');
    const other = await w.joinAs('other', 'PLAYER');
    const tv = await w.joinAs('tv', 'DISPLAY');
    const waiting = new TestClient(w.lan, 'waiting');
    await waiting.join();
    await w.claim(holder, await w.idByName('Ada'));
    for (const [view, client] of [
      ['player', other.client],
      ['display', tv.client],
      ['join', waiting],
    ] as const)
      sockets.push(await openSocket(w.lan, view, client));
    await sleep(200);

    // Control: the other phone does see that Ada is taken, so the search below can fail.
    const picker = JSON.stringify(sockets[0]!.snapshots.at(-1)!.modules.characters);
    expect(picker).toContain('"taken":true');
    for (const client of [other.client, tv.client, waiting]) {
      expectNoSecret(holder.shortId, client.received);
      expectNoSecret(holder.id, client.received);
    }
  });
});
