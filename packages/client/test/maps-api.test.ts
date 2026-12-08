import { describe, expect, it } from 'vitest';
import { MAX_IMAGE_BYTES } from '@innboard/domain';
import { ApiError, createApi } from '../src/api.js';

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
const headersOf = (call: Call) => call.init.headers as Record<string, string>;
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);

describe('the map calls of the API client', () => {
  it('lists every dungeon, validating the answer against the contract', async () => {
    const { fetchImpl, calls } = fakeFetch(() =>
      json({ data: { activeMapId: null, dungeons: [] } }),
    );
    expect(await createApi({ view: 'gm', fetchImpl, campaignId: () => 'c-1' }).maps()).toEqual({
      activeMapId: null,
      dungeons: [],
    });
    expect(calls[0]).toMatchObject({ url: '/api/v1/campaigns/c-1/maps', init: { method: 'GET' } });
  });

  it('refuses an answer that does not match the contract', async () => {
    const { fetchImpl } = fakeFetch(() => json({ data: { dungeons: 'many' } }));
    await expect(
      createApi({ view: 'gm', fetchImpl, campaignId: () => 'c-1' }).maps(),
    ).rejects.toThrow();
  });

  it('uploads a picture as the raw body, with the name, dungeon and title in the address', async () => {
    const { fetchImpl, calls } = fakeFetch(() => json({ data: { id: 'm-1' } }, 201));
    const id = await createApi({ view: 'gm', fetchImpl, campaignId: () => 'c-1' }).uploadMap({
      bytes: new Blob([PNG], { type: 'image/png' }),
      name: 'Vault & "crypt"',
      dungeonId: 'd 1',
      caption: 'The cellar',
    });
    expect(id).toBe('m-1');
    const [call] = calls;
    expect(call!.url).toBe(
      '/api/v1/campaigns/c-1/maps?name=Vault%20%26%20%22crypt%22&dungeonId=d%201&caption=The%20cellar',
    );
    expect(call!.init.method).toBe('POST');
    expect(headersOf(call!)['content-type']).toBe('image/png');
    expect(headersOf(call!)['x-view']).toBe('gm');
    expect(call!.init.body).toBeInstanceOf(Blob); // sent as it is, never re-encoded as text
  });

  it('leaves the title out of the address when there is none', async () => {
    const { fetchImpl, calls } = fakeFetch(() => json({ data: { id: 'm-1' } }, 201));
    await createApi({ view: 'gm', fetchImpl, campaignId: () => 'c-1' }).uploadMap({
      bytes: PNG,
      name: 'One',
      dungeonId: 'd',
    });
    expect(calls[0]!.url).toBe('/api/v1/campaigns/c-1/maps?name=One&dungeonId=d');
    expect(headersOf(calls[0]!)['content-type']).toBe('application/octet-stream');
  });

  it('does not even try to send a file over the limit: the server would only drop the connection', async () => {
    const { fetchImpl, calls } = fakeFetch(() => noContent());
    const big = { size: MAX_IMAGE_BYTES + 1, type: 'image/png' } as Blob;
    const error = await createApi({ view: 'gm', fetchImpl, campaignId: () => 'c-1' })
      .uploadMap({ bytes: big, name: 'x', dungeonId: 'd' })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      code: 'PAYLOAD_TOO_LARGE',
      details: [{ code: 'TOO_LARGE', params: { maxBytes: MAX_IMAGE_BYTES } }],
    });
    expect(calls).toHaveLength(0);
  });

  it('uses the right method and path for everything else, and sends JSON where a body is JSON', async () => {
    const { fetchImpl, calls } = fakeFetch(({ url }) =>
      url.endsWith('/dungeons') || url.endsWith('/areas')
        ? json({ data: { id: 'new' } }, 201)
        : noContent(),
    );
    const api = createApi({ view: 'gm', fetchImpl, campaignId: () => 'c-1' });
    expect(await api.createDungeon('Keep')).toBe('new');
    await api.renameDungeon('d1', 'Crypt');
    await api.deleteDungeon('d1');
    await api.patchMap('m1', { name: 'N', grid: { cellSize: 90 } });
    await api.deleteMap('m1');
    expect(
      await api.createArea('m1', { name: 'Vault', column: 1, row: 2, width: 3, height: 4 }),
    ).toBe('new');
    await api.patchArea('a1', { hidden: false });
    await api.deleteArea('a1');
    await api.patchDrawn('m1', { revealed: { vault: true }, options: { lights: false } });
    await api.showMap('m1');
    await api.showMap(null);
    await api.removePlayerImage('m1');

    expect(calls.map((c) => `${c.init.method} ${c.url}`)).toEqual([
      'POST /api/v1/campaigns/c-1/dungeons',
      'PATCH /api/v1/campaigns/c-1/dungeons/d1',
      'DELETE /api/v1/campaigns/c-1/dungeons/d1',
      'PATCH /api/v1/campaigns/c-1/maps/m1',
      'DELETE /api/v1/campaigns/c-1/maps/m1',
      'POST /api/v1/campaigns/c-1/maps/m1/areas',
      'PATCH /api/v1/campaigns/c-1/map-areas/a1',
      'DELETE /api/v1/campaigns/c-1/map-areas/a1',
      'PATCH /api/v1/campaigns/c-1/maps/m1/drawn',
      'PUT /api/v1/campaigns/c-1/table/map',
      'PUT /api/v1/campaigns/c-1/table/map',
      'DELETE /api/v1/campaigns/c-1/maps/m1/player-asset',
    ]);
    expect(JSON.parse(calls[3]!.init.body as string)).toEqual({
      name: 'N',
      grid: { cellSize: 90 },
    });
    expect(JSON.parse(calls[8]!.init.body as string)).toEqual({
      revealed: { vault: true },
      options: { lights: false },
    });
    expect(JSON.parse(calls[9]!.init.body as string)).toEqual({ mapId: 'm1' });
    expect(JSON.parse(calls[10]!.init.body as string)).toEqual({ mapId: null });
    expect(headersOf(calls[3]!)['content-type']).toBe('application/json');
    expect(calls.every((c) => headersOf(c)['x-view'] === 'gm')).toBe(true);
  });

  it('replaces the picture and the player version with raw bodies', async () => {
    const { fetchImpl, calls } = fakeFetch(() => noContent());
    const api = createApi({ view: 'gm', fetchImpl, campaignId: () => 'c-1' });
    await api.replaceImage('m1', PNG);
    await api.setPlayerImage('m1', new Blob([PNG], { type: 'image/jpeg' }));
    expect(calls.map((c) => `${c.init.method} ${c.url}`)).toEqual([
      'PUT /api/v1/campaigns/c-1/maps/m1/image',
      'PUT /api/v1/campaigns/c-1/maps/m1/player-asset',
    ]);
    expect(headersOf(calls[1]!)['content-type']).toBe('image/jpeg');
  });

  it("carries the server's reason through, so the console can say why", async () => {
    const { fetchImpl } = fakeFetch(() =>
      json(
        {
          error: {
            code: 'CONFLICT',
            message: 'x',
            details: [{ code: 'IS_ACTIVE' }],
            requestId: 'r',
          },
        },
        409,
      ),
    );
    const error = await createApi({ view: 'gm', fetchImpl, campaignId: () => 'c-1' })
      .deleteMap('m1')
      .catch((e: unknown) => e);
    expect(error).toMatchObject({
      status: 409,
      code: 'CONFLICT',
      details: [{ code: 'IS_ACTIVE' }],
    });
  });

  it('reports a network failure as such', async () => {
    const fetchImpl = (async () => {
      throw new TypeError('Load failed');
    }) as unknown as typeof fetch;
    const error = await createApi({ view: 'gm', fetchImpl, campaignId: () => 'c-1' })
      .uploadMap({ bytes: PNG, name: 'x', dungeonId: 'd' })
      .catch((e: unknown) => e);
    expect(error).toMatchObject({ code: 'NETWORK' });
  });
});

describe('the campaign a content call is addressed to', () => {
  it('is the one the page last read from its snapshot, read again on every call', async () => {
    const { fetchImpl, calls } = fakeFetch(() => noContent());
    let id: string | null = 'first';
    const api = createApi({ view: 'gm', fetchImpl, campaignId: () => id });
    await api.deleteMap('m1');
    id = 'second one';
    await api.deleteMap('m1');
    expect(calls.map((call) => call.url)).toEqual([
      '/api/v1/campaigns/first/maps/m1',
      '/api/v1/campaigns/second%20one/maps/m1',
    ]);
  });

  it('is refused here as CAMPAIGN_NOT_OPEN when the snapshot names none, and nothing is sent', async () => {
    const { fetchImpl, calls } = fakeFetch(() => noContent());
    const api = createApi({ view: 'gm', fetchImpl, campaignId: () => null });
    await expect(api.deleteMap('m1')).rejects.toMatchObject({
      status: 409,
      code: 'CAMPAIGN_NOT_OPEN',
    });
    await expect(createApi({ view: 'gm', fetchImpl }).maps()).rejects.toMatchObject({
      code: 'CAMPAIGN_NOT_OPEN',
    });
    expect(calls).toEqual([]);
  });

  it('leaves the device-wide calls unscoped', async () => {
    const { fetchImpl, calls } = fakeFetch(() => noContent());
    await createApi({ view: 'gm', fetchImpl, campaignId: () => null }).closeCampaign();
    expect(calls[0]!.url).toBe('/api/v1/campaigns/close');
  });
});
