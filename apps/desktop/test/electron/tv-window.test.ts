import { describe, expect, it, vi } from 'vitest';
import { TvWindows, type TvWindowHandle } from '../../electron/tv-window.js';

const BASE = 'http://127.0.0.1:47820';

/** A server that answers the four calls the main process makes, and remembers them. */
function fakeServer(options: { redeemStatus?: number } = {}) {
  const calls: Array<{
    method: string;
    url: string;
    headers: Record<string, string>;
    body: unknown;
  }> = [];
  const fetchImpl = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const headers = (init?.headers ?? {}) as Record<string, string>;
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    calls.push({ method: init?.method ?? 'GET', url, headers, body });
    const json = (status: number, data: unknown, extra: Record<string, string> = {}) =>
      new Response(JSON.stringify(data), {
        status,
        headers: { 'content-type': 'application/json', ...extra },
      });
    if (url.endsWith('/api/v1/join'))
      return json(
        201,
        { data: { shortId: 'AB12' } },
        { 'set-cookie': 'pr_device=secretcookie; Path=/; HttpOnly; SameSite=Lax' },
      );
    if (url.endsWith('/api/v1/join/local'))
      return options.redeemStatus && options.redeemStatus !== 200
        ? json(options.redeemStatus, { error: { code: 'JOIN_TOKEN_INVALID' } })
        : json(200, { data: { shortId: 'AB12', status: 'ASSIGNED' } });
    if (url.endsWith('/api/v1/devices'))
      return json(200, {
        data: [
          { id: 'other', shortId: 'ZZ99' },
          { id: 'dev-1', shortId: 'AB12' },
        ],
      });
    if (url.endsWith('/api/v1/devices/dev-1/revoke')) return json(200, { data: { id: 'dev-1' } });
    return json(404, {});
  });
  return { calls, fetchImpl: fetchImpl as unknown as typeof fetch };
}

function fakeWindows() {
  const made: Array<{
    url: string;
    cookie: { name: string; value: string };
    closed: () => void;
    focus: ReturnType<typeof vi.fn>;
  }> = [];
  const create = vi.fn(
    async (
      url: string,
      cookie: { name: string; value: string },
      onClosed: () => void,
    ): Promise<TvWindowHandle> => {
      const focus = vi.fn();
      made.push({ url, cookie, closed: onClosed, focus });
      return { focus, close: vi.fn() };
    },
  );
  return { made, create };
}

describe('Open TV window, in the main process (ADR-033)', () => {
  it('joins, spends the code, and opens the display view with the cookie handed over out of band @check-19', async () => {
    const server = fakeServer();
    const windows = fakeWindows();
    const tv = new TvWindows({
      baseUrl: BASE,
      fetch: server.fetchImpl,
      createWindow: windows.create,
    });

    expect(await tv.open({ code: 'one-time-code', label: 'TV on this computer' })).toBe('opened');

    expect(server.calls.map((call) => call.method + ' ' + call.url.replace(BASE, ''))).toEqual([
      'POST /api/v1/join',
      'POST /api/v1/join/local',
    ]);
    expect(server.calls[1]!.headers.cookie).toBe('pr_device=secretcookie');
    expect(server.calls[1]!.body).toEqual({ code: 'one-time-code', label: 'TV on this computer' });
    // The window opens at the display view: no code, no token, no cookie in the address.
    expect(windows.made).toHaveLength(1);
    expect(windows.made[0]!.url).toBe(BASE + '/display');
    expect(windows.made[0]!.cookie).toEqual({ name: 'pr_device', value: 'secretcookie' });
    expect(windows.made[0]!.url).not.toMatch(/one-time-code|secretcookie|[?#]/);
  });

  it('a second click brings the open window to the front and opens no second one @check-19', async () => {
    const server = fakeServer();
    const windows = fakeWindows();
    const tv = new TvWindows({
      baseUrl: BASE,
      fetch: server.fetchImpl,
      createWindow: windows.create,
    });
    await tv.open({ code: 'a', label: null });
    const calls = server.calls.length;

    expect(await tv.open({ code: 'b', label: null })).toBe('focused');
    expect(windows.made).toHaveLength(1);
    expect(windows.made[0]!.focus).toHaveBeenCalledTimes(1);
    expect(server.calls).toHaveLength(calls);
  });

  it('closing the window disconnects the device, and the next click opens a new one', async () => {
    const server = fakeServer();
    const windows = fakeWindows();
    const tv = new TvWindows({
      baseUrl: BASE,
      fetch: server.fetchImpl,
      createWindow: windows.create,
    });
    await tv.open({ code: 'a', label: null });

    windows.made[0]!.closed();
    await vi.waitFor(() =>
      expect(server.calls.at(-1)).toMatchObject({
        method: 'POST',
        url: BASE + '/api/v1/devices/dev-1/revoke',
      }),
    );
    expect(await tv.open({ code: 'c', label: null })).toBe('opened');
    expect(windows.made).toHaveLength(2);
  });

  it('disconnects the device when the window closes before it finished loading, or fails to load', async () => {
    const server = fakeServer();
    const closedEarly = vi.fn(
      async (_url: string, _cookie: unknown, onClosed: () => void): Promise<TvWindowHandle> => {
        onClosed();
        return { focus: vi.fn(), close: vi.fn() };
      },
    );
    const tv = new TvWindows({ baseUrl: BASE, fetch: server.fetchImpl, createWindow: closedEarly });
    await tv.open({ code: 'a', label: null });
    expect(server.calls.at(-1)).toMatchObject({ url: BASE + '/api/v1/devices/dev-1/revoke' });
    // Nothing is open, so the next click opens a new window instead of focusing a dead one.
    const windows = fakeWindows();
    const again = new TvWindows({
      baseUrl: BASE,
      fetch: server.fetchImpl,
      createWindow: windows.create,
    });
    expect(await again.open({ code: 'b', label: null })).toBe('opened');

    const failing = fakeServer();
    const broken = new TvWindows({
      baseUrl: BASE,
      fetch: failing.fetchImpl,
      createWindow: async () => Promise.reject(new Error('load failed')),
    });
    await expect(broken.open({ code: 'a', label: null })).rejects.toThrow('load failed');
    expect(failing.calls.at(-1)).toMatchObject({ url: BASE + '/api/v1/devices/dev-1/revoke' });
  });

  it('opens no window when the server refuses the code, and says so', async () => {
    const server = fakeServer({ redeemStatus: 400 });
    const windows = fakeWindows();
    const tv = new TvWindows({
      baseUrl: BASE,
      fetch: server.fetchImpl,
      createWindow: windows.create,
    });
    await expect(tv.open({ code: 'old', label: null })).rejects.toThrow(/400/);
    expect(windows.create).not.toHaveBeenCalled();
    expect(await tv.open({ code: 'old', label: null }).catch(() => 'again')).toBe('again');
  });

  it('disposing (the app quits) disconnects the open window first, and does nothing when none is open', async () => {
    const server = fakeServer();
    const windows = fakeWindows();
    const tv = new TvWindows({
      baseUrl: BASE,
      fetch: server.fetchImpl,
      createWindow: windows.create,
    });
    await tv.dispose();
    expect(server.calls).toHaveLength(0);

    await tv.open({ code: 'a', label: null });
    await tv.dispose();
    expect(server.calls.at(-1)).toMatchObject({ url: BASE + '/api/v1/devices/dev-1/revoke' });
  });
});
