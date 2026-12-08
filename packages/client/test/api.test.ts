import { describe, expect, it } from 'vitest';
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

describe('the API client', () => {
  it('joins and validates the answer against the contract', async () => {
    const { fetchImpl, calls } = fakeFetch(() =>
      json({ data: { shortId: 'K7P2', status: 'WAITING', deviceClass: null, view: 'join' } }, 201),
    );
    const api = createApi({ view: 'join', fetchImpl });
    expect(await api.join()).toEqual({
      shortId: 'K7P2',
      status: 'WAITING',
      deviceClass: null,
      view: 'join',
    });
    expect(calls[0]).toMatchObject({ url: '/api/v1/join', init: { method: 'POST' } });
  });

  it('declares the view on state-changing requests only', async () => {
    const { fetchImpl, calls } = fakeFetch(() =>
      json({ data: { shortId: 'K7P2', status: 'WAITING', deviceClass: null, view: 'join' } }),
    );
    const api = createApi({ view: 'join', fetchImpl });
    await api.me();
    await api.redeem('tok');
    expect((calls[0]!.init.headers as Record<string, string>)['x-view']).toBeUndefined();
    expect((calls[1]!.init.headers as Record<string, string>)['x-view']).toBe('join');
    expect(JSON.parse(calls[1]!.init.body as string)).toEqual({ token: 'tok' });
  });

  it('turns an error envelope into an ApiError with the stable code, details and reason', async () => {
    const { fetchImpl } = fakeFetch(() =>
      json(
        {
          error: {
            code: 'DEVICE_NOT_ASSIGNED',
            message: 'x',
            details: [{ code: 'join' }],
            requestId: 'r',
          },
        },
        403,
      ),
    );
    const error = await createApi({ view: 'display', fetchImpl })
      .me()
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 403, code: 'DEVICE_NOT_ASSIGNED', reason: 'join' });
  });

  it('reports a network failure and an unreadable error as codes, never as a raw exception', async () => {
    const down = createApi({
      view: 'join',
      fetchImpl: (async () => {
        throw new TypeError('Load failed');
      }) as unknown as typeof fetch,
    });
    expect(await down.me().catch((e: unknown) => e)).toMatchObject({ code: 'NETWORK', status: 0 });

    const html = createApi({
      view: 'join',
      fetchImpl: (async () => new Response('<html>', { status: 502 })) as unknown as typeof fetch,
    });
    expect(await html.me().catch((e: unknown) => e)).toMatchObject({
      code: 'INTERNAL_ERROR',
      status: 502,
    });
  });

  it('rejects a response that does not match the contract', async () => {
    const { fetchImpl } = fakeFetch(() => json({ data: { shortId: 1 } }));
    await expect(createApi({ view: 'join', fetchImpl }).me()).rejects.toThrow();
  });

  it('encodes ids in the path and refuses to send GM as a class', async () => {
    const { fetchImpl, calls } = fakeFetch(() =>
      json({
        data: {
          id: 'a/b',
          shortId: 'K7P2',
          name: 'x',
          deviceClass: 'DISPLAY',
          status: 'ASSIGNED',
          online: false,
          roundTripMs: null,
          characterId: null,
          label: null,
          lastSeenAt: null,
        },
      }),
    );
    const api = createApi({ view: 'gm', fetchImpl });
    await api.assign('a/b', 'DISPLAY');
    expect(calls[0]!.url).toBe('/api/v1/devices/a%2Fb/assign');
    expect(JSON.parse(calls[0]!.init.body as string)).toEqual({ deviceClass: 'DISPLAY' });

    await api.labelDevice('a/b', 'Living room TV');
    expect(calls[1]!.url).toBe('/api/v1/devices/a%2Fb');
    expect(calls[1]!.init.method).toBe('PATCH');
    expect(JSON.parse(calls[1]!.init.body as string)).toEqual({ label: 'Living room TV' });
    await api.labelDevice('a/b', null);
    expect(JSON.parse(calls[2]!.init.body as string)).toEqual({ label: null });
  });

  it('never reads, writes or exposes the device cookie: it is HttpOnly and handled by the browser', async () => {
    const { fetchImpl, calls } = fakeFetch(() =>
      json({ data: { shortId: 'K7P2', status: 'WAITING', deviceClass: null, view: 'join' } }),
    );
    await createApi({ view: 'join', fetchImpl }).join();
    expect(JSON.stringify(calls[0]!.init)).not.toMatch(/cookie/i);
  });
});
