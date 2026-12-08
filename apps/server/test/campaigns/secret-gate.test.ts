import { mkdirSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { gmDevicesResponseSchema } from '@innboard/contracts';
import { expectNoSecret, pngBytes, quadrants } from '@innboard/test-utils';
import {
  bootTestServer,
  gmComputerClientFor,
  openSocket,
  sleep,
  TestClient,
  until,
  type Listening,
  type TestServer,
} from '../../src/harness/test-server.js';

/*
 * The final secret-search pass of release 0.6 (studio ticket 08, ADR-030, spec "Secrecy and robustness", story 53).
 * A campaign whose name and whose folder's path each carry a marker of their own, with a map on the table and two
 * characters. Then every non-GM device (two phones holding different characters, a phone with none, the tablet, two
 * TVs, a waiting device) asks for everything it can and the search runs over all it received, snapshots and
 * responses. What a table device may learn of the campaign is its id and nothing more.
 */

const servers: TestServer[] = [];
const sockets: Listening[] = [];

afterEach(async () => {
  for (const listening of sockets.splice(0)) listening.socket.close();
  for (const server of servers.splice(0).reverse()) await server.close();
});

const idOf = (reply: { json: unknown }) => (reply.json as { data: { id: string } }).data.id;

const NAME_MARKER = 'Marker-campaign-name-5b1e';
const PATH_MARKER = 'Marker-folder-path-c93a';
// Release 0.8: the description is library-level like the name, and as secret.
const DESCRIPTION_MARKER = 'Marker-campaign-description-e41b';
// Release 0.9: a note's name and its text are the GM's alone.
const NOTE_NAME_MARKER = 'Marker-note-name-7d2f';
const NOTE_TEXT_MARKER = 'Marker-note-text-19ac';
// Release 0.9: a session's notes and title are the GM's alone.
const SESSION_NOTES_MARKER = 'Marker-session-notes-3c80';
const SESSION_TITLE_MARKER = 'Marker-session-title-a6d2';
// Release 0.9: the name of a scene marked played is the GM's alone.
const PLAYED_SCENE_MARKER = 'Marker-played-scene-8e4b';

describe('the secret-search gate of release 0.6', () => {
  it('no device but the GM learns the campaign name or the folder path', async () => {
    const test = await bootTestServer({ campaign: 'none' });
    servers.push(test);
    const gm = await gmComputerClientFor(test.server.url);

    // The folder's path carries a marker of its own, different from the name's: made, moved, and added from there.
    const created = idOf(
      await gm.post('/api/v1/campaigns', { body: { name: NAME_MARKER }, view: 'gm' }),
    );
    const made = (
      (await gm.get('/api/v1/campaigns')).json as { data: Array<{ id: string; path: string }> }
    ).data.find((entry) => entry.id === created)!.path;
    expect((await gm.post(`/api/v1/campaigns/${created}/forget`, { view: 'gm' })).status).toBe(204);
    const parent = join(test.dir, PATH_MARKER);
    mkdirSync(parent);
    const folder = join(parent, 'saga');
    renameSync(made, folder);
    expect(
      (await gm.post('/api/v1/campaigns/add-folder', { body: { path: folder }, view: 'gm' }))
        .status,
    ).toBe(201);
    expect((await gm.post(`/api/v1/campaigns/${created}/open`, { view: 'gm' })).status).toBe(204);

    expect(
      (
        await gm.put(`/api/v1/campaigns/${created}/description`, {
          body: { description: DESCRIPTION_MARKER },
          view: 'gm',
        })
      ).status,
    ).toBe(204);

    const noted = await gm.post(`/api/v1/campaigns/${created}/notes`, {
      body: { name: NOTE_NAME_MARKER, kind: 'npc', language: 'en' },
      view: 'gm',
      exact: true,
    });
    expect(noted.status).toBe(201);
    expect(
      (
        await gm.put(`/api/v1/campaigns/${created}/notes/${NOTE_NAME_MARKER}`, {
          body: { content: NOTE_TEXT_MARKER },
          view: 'gm',
          exact: true,
        })
      ).status,
    ).toBe(204);

    // A session with notes and a title: Start and End session write the record, the routes fill it.
    expect((await gm.post('/api/v1/session/start', { view: 'gm' })).status).toBe(200);
    expect(
      (
        await gm.post(`/api/v1/campaigns/${created}/notes`, {
          body: { name: 'Gate script', kind: 'session-script', language: 'en' },
          view: 'gm',
          exact: true,
        })
      ).status,
    ).toBe(201);
    await gm.put(`/api/v1/campaigns/${created}/notes/Gate%20script`, {
      body: { content: `---\nkind: session-script\n---\n## ${PLAYED_SCENE_MARKER}\ntext\n` },
      view: 'gm',
      exact: true,
    });
    expect(
      (
        await gm.put(`/api/v1/campaigns/${created}/scene-marks`, {
          body: { script: 'Gate script', scene: PLAYED_SCENE_MARKER, played: true },
          view: 'gm',
          exact: true,
        })
      ).status,
    ).toBe(204);
    expect((await gm.post('/api/v1/session/stop', { view: 'gm' })).status).toBe(200);
    const recorded = ((await gm.get('/api/v1/sessions')).json as { data: Array<{ id: string }> })
      .data[0]!.id;
    expect(
      (
        await gm.put(`/api/v1/sessions/${recorded}`, {
          body: { title: SESSION_TITLE_MARKER, notes: SESSION_NOTES_MARKER },
        })
      ).status,
    ).toBe(204);

    // Something on the table for the devices to receive: two characters and the active map.
    const mira = idOf(await gm.post('/api/v1/characters', { body: { name: 'Mira' }, view: 'gm' }));
    const jon = idOf(await gm.post('/api/v1/characters', { body: { name: 'Jon' }, view: 'gm' }));
    const dungeon = idOf(await gm.post('/api/v1/dungeons', { body: { name: 'Keep' }, view: 'gm' }));
    const map = idOf(
      await gm.post(`/api/v1/maps?name=Vault&dungeonId=${dungeon}`, {
        bytes: pngBytes(210, 140, quadrants(210, 140)),
        view: 'gm',
      }),
    );
    expect((await gm.put('/api/v1/table/map', { body: { mapId: map } })).status).toBe(204);

    const lan = await test.startSession();
    const deviceIdOf = async (shortId: string) =>
      gmDevicesResponseSchema
        .parse((await gm.get('/api/v1/devices')).json)
        .data.find((d) => d.shortId === shortId)!.id;
    const device = async (name: string, deviceClass?: string) => {
      const client = new TestClient(lan, name);
      const id = await deviceIdOf(await client.join());
      if (deviceClass)
        await gm.post(`/api/v1/devices/${id}/assign`, { body: { deviceClass }, view: 'gm' });
      return { name, client, id };
    };
    const miraPhone = await device('mira-phone', 'PLAYER');
    const jonPhone = await device('jon-phone', 'PLAYER');
    const barePhone = await device('bare-phone', 'PLAYER');
    const tablet = await device('tablet', 'INTERACTIVE');
    const tvA = await device('tv-a', 'DISPLAY');
    const tvB = await device('tv-b', 'DISPLAY');
    const waiting = await device('waiting');
    for (const [who, characterId] of [
      [miraPhone, mira],
      [jonPhone, jon],
    ] as const) {
      expect(
        (
          await who.client.post('/api/v1/devices/me/character', {
            body: { characterId },
            view: 'player',
          })
        ).status,
      ).toBe(200);
    }
    const views = new Map<string, string>([
      [miraPhone.name, 'player'],
      [jonPhone.name, 'player'],
      [barePhone.name, 'player'],
      [tablet.name, 'interactive'],
      [tvA.name, 'display'],
      [tvB.name, 'display'],
      [waiting.name, 'join'],
    ]);
    const everyone = [miraPhone, jonPhone, barePhone, tablet, tvA, tvB, waiting];
    const listening = new Map<string, Listening>();
    for (const who of everyone) {
      const socket = await openSocket(lan, views.get(who.name)!, who.client);
      sockets.push(socket);
      await until(() => socket.snapshots.length > 0, `${who.name}'s first snapshot`);
      listening.set(who.name, socket);
    }
    await sleep(200);

    // Each device asks for everything it could ask for, so responses are searched as well as snapshots.
    for (const who of everyone) {
      await who.client.get('/api/v1/devices/me');
      await who.client.get('/api/v1/devices/me/characters');
      await who.client.get('/api/v1/devices');
      await who.client.get('/api/v1/maps');
      await who.client.get('/api/v1/characters');
      await who.client.get('/api/v1/handouts');
      await who.client.get('/api/v1/campaigns', { exact: true });
      await who.client.get(`/api/v1/campaigns/${created}`, { exact: true });
      await who.client.get(`/api/v1/campaigns/${created}/notes`, { exact: true });
      await who.client.get(`/api/v1/campaigns/${created}/sessions`, { exact: true });
      await who.client.get(`/api/v1/campaigns/${created}/scene-marks`, { exact: true });
      await who.client.get(`/api/v1/campaigns/${created}/sessions/${recorded}`, { exact: true });
      await who.client.get(`/api/v1/campaigns/${created}/notes/${NOTE_NAME_MARKER}`, {
        exact: true,
      });
    }

    // Positive control: the devices of the table did receive the campaign's id, so a clean search means something.
    for (const who of [miraPhone, jonPhone, tablet, tvA, tvB]) {
      const modules = listening.get(who.name)!.snapshots.at(-1)!.modules;
      expect(modules.campaign, who.name).toEqual({ id: created });
    }

    const secrets = [
      NAME_MARKER,
      DESCRIPTION_MARKER,
      NOTE_NAME_MARKER,
      NOTE_TEXT_MARKER,
      SESSION_NOTES_MARKER,
      SESSION_TITLE_MARKER,
      PLAYED_SCENE_MARKER,
      PATH_MARKER,
      folder,
      parent,
      made,
      test.config.dataDir,
    ];
    for (const who of everyone) {
      for (const secret of secrets) expectNoSecret(secret, who.client.received);
    }
  });
});
