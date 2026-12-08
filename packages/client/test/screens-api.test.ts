import { describe, expect, it } from 'vitest';
import { createApi } from '../src/api.js';

type Call = { url: string; init: RequestInit };

function fakeFetch() {
  const calls: Call[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(null, { status: 204 });
  }) as unknown as typeof fetch;
  return { fetchImpl, calls };
}

describe('showing a handout on a screen, from the API client', () => {
  it('puts the handout on the target, with the id in the body and the target in the address', async () => {
    const { fetchImpl, calls } = fakeFetch();
    await createApi({ view: 'gm', fetchImpl, campaignId: () => 'c-1' }).showHandout(
      'interactive',
      'h-1',
    );
    const [call] = calls;
    expect(`${call!.init.method} ${call!.url}`).toBe(
      'PUT /api/v1/campaigns/c-1/table/screens/interactive/handout',
    );
    expect(JSON.parse(call!.init.body as string)).toEqual({ handoutId: 'h-1' });
    expect((call!.init.headers as Record<string, string>)['x-view']).toBe('gm');
  });

  it('sends null for back to the map, and escapes a target that is a device id', async () => {
    const { fetchImpl, calls } = fakeFetch();
    await createApi({ view: 'gm', fetchImpl, campaignId: () => 'c-1' }).showHandout('tv 1/x', null);
    expect(calls[0]!.url).toBe('/api/v1/campaigns/c-1/table/screens/tv%201%2Fx/handout');
    expect(JSON.parse(calls[0]!.init.body as string)).toEqual({ handoutId: null });
  });
});
