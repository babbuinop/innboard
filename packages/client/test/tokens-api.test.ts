import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApi } from '../src/api.js';
import { connect, type SocketLike } from '../src/realtime.js';

type Call = { url: string; init: RequestInit };

function fakeFetch(respond: (call: Call) => Response) {
  const calls: Call[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return respond({ url, init });
  }) as unknown as typeof fetch;
  return { fetchImpl, calls };
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const noContent = () => new Response(null, { status: 204 });
const bodyOf = (call: Call) => JSON.parse(call.init.body as string) as unknown;

describe('the character and token calls of the API client', () => {
  it('lists characters for the GM, validating the answer', async () => {
    const { fetchImpl, calls } = fakeFetch(() =>
      json({ data: { characters: [{ id: 'c-1', name: 'Mira', portrait: null, heldBy: null }] } }),
    );
    const result = await createApi({ view: 'gm', fetchImpl, campaignId: () => 'c-1' }).characters();
    expect(result.characters).toEqual([{ id: 'c-1', name: 'Mira', portrait: null, heldBy: null }]);
    expect(calls[0]).toMatchObject({
      url: '/api/v1/campaigns/c-1/characters',
      init: { method: 'GET' },
    });
  });

  it('creates, renames and deletes a character', async () => {
    const { fetchImpl, calls } = fakeFetch((call) =>
      call.init.method === 'POST' ? json({ data: { id: 'c-1' } }, 201) : noContent(),
    );
    const api = createApi({ view: 'gm', fetchImpl, campaignId: () => 'c-1' });
    expect(await api.createCharacter('Mira')).toBe('c-1');
    await api.renameCharacter('c 1', 'Mirabel');
    await api.deleteCharacter('c-1');
    expect(calls.map((c) => [c.init.method, c.url])).toEqual([
      ['POST', '/api/v1/campaigns/c-1/characters'],
      ['PATCH', '/api/v1/campaigns/c-1/characters/c%201'],
      ['DELETE', '/api/v1/campaigns/c-1/characters/c-1'],
    ]);
    expect(bodyOf(calls[0]!)).toEqual({ name: 'Mira' });
  });

  it('sends a portrait as the raw picture body, and removes it', async () => {
    const { fetchImpl, calls } = fakeFetch(() => noContent());
    const api = createApi({ view: 'gm', fetchImpl, campaignId: () => 'c-1' });
    const picture = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    await api.setCharacterPortrait('c 1', picture);
    await api.removeCharacterPortrait('c 1');
    expect(calls.map((c) => [c.init.method, c.url])).toEqual([
      ['PUT', '/api/v1/campaigns/c-1/characters/c%201/portrait'],
      ['DELETE', '/api/v1/campaigns/c-1/characters/c%201/portrait'],
    ]);
    expect(calls[0]!.init.body).toBe(picture);
  });

  it('asks for a character QR code and frees a phone’s character', async () => {
    const { fetchImpl, calls } = fakeFetch((call) =>
      call.url.includes('join-qr')
        ? json({
            data: {
              url: 'http://192.168.1.50:47821/join?t=abc',
              qr: { size: 21, path: 'M0 0' },
              expiresAt: '2026-11-24T10:05:00.000Z',
            },
          })
        : noContent(),
    );
    const api = createApi({ view: 'gm', fetchImpl, campaignId: () => 'c-1' });
    expect((await api.characterQr('c-1')).url).toContain('/join?t=');
    await api.freeDeviceCharacter('d-1');
    expect(calls.map((c) => [c.init.method, c.url])).toEqual([
      ['POST', '/api/v1/campaigns/c-1/join-qr/character/c-1'],
      ['DELETE', '/api/v1/campaigns/c-1/devices/d-1/character'],
    ]);
  });

  it('places four numbered instances of one definition in a single call', async () => {
    const { fetchImpl, calls } = fakeFetch(() =>
      json({ data: { ids: ['a', 'b', 'c', 'd'] } }, 201),
    );
    const ids = await createApi({ view: 'gm', fetchImpl, campaignId: () => 'c-1' }).placeTokens(
      'm-1',
      {
        definitionId: 'def-1',
        column: 2,
        row: 3,
        count: 4,
        hidden: true,
      },
    );
    expect(ids).toEqual(['a', 'b', 'c', 'd']);
    expect(calls[0]).toMatchObject({
      url: '/api/v1/campaigns/c-1/maps/m-1/tokens',
      init: { method: 'POST' },
    });
    expect(bodyOf(calls[0]!)).toEqual({
      definitionId: 'def-1',
      column: 2,
      row: 3,
      count: 4,
      hidden: true,
    });
  });

  it('manages definitions and instances', async () => {
    const { fetchImpl, calls } = fakeFetch((call) =>
      call.init.method === 'POST' ? json({ data: { id: 'def-1' } }, 201) : noContent(),
    );
    const api = createApi({ view: 'gm', fetchImpl, campaignId: () => 'c-1' });
    expect(await api.createTokenDefinition({ name: 'Goblin', glyph: 'G', color: '#b23a3a' })).toBe(
      'def-1',
    );
    await api.patchTokenDefinition('def-1', { color: '#112233' });
    await api.deleteTokenDefinition('def-1');
    await api.patchToken('t-1', { hidden: true });
    await api.deleteToken('t-1');
    expect(calls.map((c) => [c.init.method, c.url])).toEqual([
      ['POST', '/api/v1/campaigns/c-1/token-definitions'],
      ['PATCH', '/api/v1/campaigns/c-1/token-definitions/def-1'],
      ['DELETE', '/api/v1/campaigns/c-1/token-definitions/def-1'],
      ['PATCH', '/api/v1/campaigns/c-1/map-tokens/t-1'],
      ['DELETE', '/api/v1/campaigns/c-1/map-tokens/t-1'],
    ]);
  });

  it('lists token definitions and refuses an answer that breaks the contract', async () => {
    const good = fakeFetch(() => json({ data: { definitions: [], instances: [] } }));
    expect(
      await createApi({ view: 'gm', fetchImpl: good.fetchImpl, campaignId: () => 'c-1' }).tokens(),
    ).toEqual({
      definitions: [],
      instances: [],
    });
    const bad = fakeFetch(() => json({ data: { definitions: 'many' } }));
    await expect(
      createApi({ view: 'gm', fetchImpl: bad.fetchImpl, campaignId: () => 'c-1' }).tokens(),
    ).rejects.toThrow();
  });

  it('a phone lists, takes and lets go of a character', async () => {
    const picker = {
      characters: [{ id: 'c-1', name: 'Mira', taken: false, portrait: null }],
      ownCharacterId: null,
    };
    const { fetchImpl, calls } = fakeFetch((call) =>
      call.init.method === 'DELETE' ? noContent() : json({ data: picker }),
    );
    const api = createApi({ view: 'player', fetchImpl, campaignId: () => 'c-1' });
    expect(await api.myCharacters()).toEqual(picker);
    await api.claimCharacter('c-1');
    await api.releaseMyCharacter();
    expect(calls.map((c) => [c.init.method, c.url])).toEqual([
      ['GET', '/api/v1/campaigns/c-1/devices/me/characters'],
      ['POST', '/api/v1/campaigns/c-1/devices/me/character'],
      ['DELETE', '/api/v1/campaigns/c-1/devices/me/character'],
    ]);
    // The body names the character to take and nothing else: who is asking is the session.
    expect(bodyOf(calls[1]!)).toEqual({ characterId: 'c-1' });
  });

  it('the table closes the handout shown on it, naming neither a screen nor a handout', async () => {
    const { fetchImpl, calls } = fakeFetch(() => noContent());
    await createApi({
      view: 'interactive',
      fetchImpl,
      campaignId: () => 'c-1',
    }).closeShownHandout();
    expect(calls.map((c) => [c.init.method, c.url, c.init.body])).toEqual([
      ['DELETE', '/api/v1/campaigns/c-1/devices/me/screen/handout', undefined],
    ]);
    expect(new Headers(calls[0]!.init.headers).get('x-view')).toBe('interactive');
  });

  it('refuses a phone’s answer that reveals who holds a character', async () => {
    const { fetchImpl } = fakeFetch(() =>
      json({
        data: {
          characters: [{ id: 'c-1', name: 'Mira', taken: true, portrait: null, deviceId: 'd-9' }],
          ownCharacterId: null,
        },
      }),
    );
    await expect(
      createApi({ view: 'player', fetchImpl, campaignId: () => 'c-1' }).myCharacters(),
    ).rejects.toThrow();
  });
});

/** A socket that records what is sent and lets the test answer, or not. */
class AckSocket implements SocketLike {
  connected = true;
  sent: Array<{ event: string; payload: unknown; acknowledge: (response: unknown) => void }> = [];
  on() {
    return this;
  }
  emit(event: string, payload: unknown, acknowledge: (response: unknown) => void) {
    this.sent.push({ event, payload, acknowledge });
  }
  close() {
    this.connected = false;
  }
}

function connection(socket: AckSocket) {
  return connect({
    view: 'interactive',
    createSocket: () => socket,
    onForeground: () => () => undefined,
    onSnapshot: () => undefined,
    onStatus: () => undefined,
    onAssigned: () => undefined,
    onDisconnected: () => undefined,
    onDenied: () => undefined,
  });
}

describe('moving a token over the connection', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('sends the token and the square, and nothing about who asks, and returns the answer', async () => {
    const socket = new AckSocket();
    const pending = connection(socket).moveToken({ instanceId: 't-1', column: 3, row: 4 });
    expect(socket.sent).toHaveLength(1);
    expect(socket.sent[0]).toMatchObject({
      event: 'map.token.move',
      payload: { instanceId: 't-1', column: 3, row: 4 },
    });
    expect(Object.keys(socket.sent[0]!.payload as object).sort()).toEqual([
      'column',
      'instanceId',
      'row',
    ]);
    socket.sent[0]!.acknowledge({ ok: true });
    expect(await pending).toEqual({ ok: true });
  });

  it('hands back the server’s refusal code', async () => {
    const socket = new AckSocket();
    const pending = connection(socket).moveToken({ instanceId: 't-1', column: 0, row: 0 });
    socket.sent[0]!.acknowledge({ ok: false, code: 'FORBIDDEN' });
    expect(await pending).toEqual({ ok: false, code: 'FORBIDDEN' });
  });

  it('does not trust an answer that is not an acknowledgement', async () => {
    const socket = new AckSocket();
    const pending = connection(socket).moveToken({ instanceId: 't-1', column: 0, row: 0 });
    socket.sent[0]!.acknowledge({ whatever: true });
    expect(await pending).toEqual({ ok: false, code: 'INTERNAL_ERROR' });
  });

  it('gives up after a few seconds when nobody answers, so a drag never hangs', async () => {
    const socket = new AckSocket();
    const pending = connection(socket).moveToken({ instanceId: 't-1', column: 0, row: 0 });
    await vi.advanceTimersByTimeAsync(4001);
    expect(await pending).toEqual({ ok: false, code: 'SERVICE_UNAVAILABLE' });
    // A late answer changes nothing.
    socket.sent[0]!.acknowledge({ ok: true });
  });

  it('says so at once when there is no connection to ask on', async () => {
    const socket = new AckSocket();
    socket.connected = false;
    const answer = await connection(socket).moveToken({ instanceId: 't-1', column: 0, row: 0 });
    expect(answer).toEqual({ ok: false, code: 'SERVICE_UNAVAILABLE' });
    expect(socket.sent).toHaveLength(0);
  });
});
