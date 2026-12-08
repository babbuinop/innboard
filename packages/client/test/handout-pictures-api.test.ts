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
const tooBig = { size: MAX_IMAGE_BYTES + 1, type: 'image/png' } as Blob;

describe('the picture handout calls of the API client', () => {
  it('uploads a picture as the raw body, with the title in the address, exactly as typed', async () => {
    const { fetchImpl, calls } = fakeFetch(() => json({ data: { id: 'h-1' } }, 201));
    const id = await createApi({
      view: 'gm',
      fetchImpl,
      campaignId: () => 'c-1',
    }).createPictureHandout({
      title: 'Garrison & "keep" + more',
      bytes: new Blob([PNG], { type: 'image/png' }),
    });
    expect(id).toBe('h-1');
    const [call] = calls;
    // A space is %20 and a plus is %2B, so the server reads exactly what was typed.
    expect(call!.url).toBe(
      '/api/v1/campaigns/c-1/handouts/image?title=Garrison%20%26%20%22keep%22%20%2B%20more',
    );
    expect(call!.init.method).toBe('POST');
    expect(headersOf(call!)['content-type']).toBe('image/png');
    expect(headersOf(call!)['x-view']).toBe('gm');
    expect(call!.init.body).toBeInstanceOf(Blob); // sent as it is, never re-encoded as text
  });

  it('replaces a picture with a raw body', async () => {
    const { fetchImpl, calls } = fakeFetch(() => noContent());
    await createApi({ view: 'gm', fetchImpl, campaignId: () => 'c-1' }).replaceHandoutImage(
      'h 1',
      PNG,
    );
    expect(calls.map((c) => `${c.init.method} ${c.url}`)).toEqual([
      'PUT /api/v1/campaigns/c-1/handouts/h%201/image',
    ]);
    expect(headersOf(calls[0]!)['content-type']).toBe('application/octet-stream');
  });

  it('does not even try to send a file over the limit: the server would only drop the connection', async () => {
    const { fetchImpl, calls } = fakeFetch(() => noContent());
    const api = createApi({ view: 'gm', fetchImpl, campaignId: () => 'c-1' });
    for (const attempt of [
      api.createPictureHandout({ title: 'x', bytes: tooBig }),
      api.replaceHandoutImage('h-1', tooBig),
    ]) {
      const error = await attempt.catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ApiError);
      expect(error).toMatchObject({
        code: 'PAYLOAD_TOO_LARGE',
        details: [{ code: 'TOO_LARGE', params: { maxBytes: MAX_IMAGE_BYTES } }],
      });
    }
    expect(calls).toHaveLength(0);
  });
});
