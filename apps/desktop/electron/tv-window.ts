/**
 * The TV window the console opens on the GM's own computer (ADR-033), kept apart from Electron so it can be tested.
 *
 * The main process plays the window's browser: it joins as a device, spends the single-use local code the console
 * asked for, and hands the resulting device cookie to the window out of band. The window is then opened at the plain
 * display address: no code, no token and no cookie ever appears in a URL or in the browser's history.
 */

export interface TvWindowRequest {
  /** The single-use local code (API §17.9). */
  code: string;
  /** What Devices calls this TV; the console sends its own translation. */
  label: string | null;
}

export interface TvWindowHandle {
  focus(): void;
  close(): void;
}

export interface TvWindowsDeps {
  /** The loopback address of the app's own server, such as `http://127.0.0.1:47820`. */
  baseUrl: string;
  fetch: typeof fetch;
  /** Opens the real window, with the cookie already in its session, and calls `onClosed` once when it is gone. */
  createWindow(
    url: string,
    cookie: { name: string; value: string },
    onClosed: () => void,
  ): Promise<TvWindowHandle>;
}

/** What `open` did: a new window, or the one that was already open brought to the front. */
export type TvWindowOutcome = 'opened' | 'focused';

const DISPLAY_PATH = '/display';

export class TvWindows {
  private current: { handle: TvWindowHandle; shortId: string } | null = null;
  /** True while a window is being set up, so a double click cannot open two. */
  private opening = false;

  constructor(private readonly deps: TvWindowsDeps) {}

  async open(request: TvWindowRequest): Promise<TvWindowOutcome> {
    if (this.current) {
      this.current.handle.focus();
      return 'focused';
    }
    if (this.opening) return 'focused';
    this.opening = true;
    try {
      const { cookie, shortId } = await this.redeem(request);
      // A window closed while it was still loading has no `current` to clear yet: remember it, and disconnect below.
      let ready = false;
      let closedEarly = false;
      let handle: TvWindowHandle;
      try {
        handle = await this.deps.createWindow(
          new URL(DISPLAY_PATH, this.deps.baseUrl).toString(),
          cookie,
          () => {
            if (ready) void this.closed(shortId);
            else closedEarly = true;
          },
        );
      } catch (error) {
        await this.disconnect(shortId);
        throw error;
      }
      if (closedEarly) {
        await this.disconnect(shortId);
        return 'opened';
      }
      ready = true;
      this.current = { handle, shortId };
      return 'opened';
    } finally {
      this.opening = false;
    }
  }

  /** The app is quitting: disconnect the open window while the server is still there. */
  async dispose(): Promise<void> {
    const open = this.current;
    if (!open) return;
    this.current = null;
    await this.disconnect(open.shortId);
    open.handle.close();
  }

  private async closed(shortId: string): Promise<void> {
    if (this.current?.shortId !== shortId) return;
    this.current = null;
    await this.disconnect(shortId);
  }

  private async redeem(request: TvWindowRequest) {
    const joined = await this.call('POST', '/api/v1/join', undefined, undefined);
    const setCookie = joined.headers.getSetCookie?.()[0] ?? joined.headers.get('set-cookie') ?? '';
    const pair = setCookie.split(';')[0] ?? '';
    const at = pair.indexOf('=');
    if (at < 1) throw new Error('The server did not give the window a device cookie.');
    const cookie = { name: pair.slice(0, at), value: pair.slice(at + 1) };
    const redeemed = await this.call('POST', '/api/v1/join/local', request, pair);
    const shortId = ((await redeemed.json()) as { data?: { shortId?: unknown } }).data?.shortId;
    if (typeof shortId !== 'string') throw new Error('The server did not name the new device.');
    return { cookie, shortId };
  }

  /** The server counts this process as the GM: it is on the loopback address. Failing here is not worth a dialog. */
  private async disconnect(shortId: string): Promise<void> {
    try {
      const listed = await this.call('GET', '/api/v1/devices');
      const devices = ((await listed.json()) as { data?: Array<{ id: string; shortId: string }> })
        .data;
      const device = devices?.find((entry) => entry.shortId === shortId);
      if (device)
        await this.call('POST', `/api/v1/devices/${encodeURIComponent(device.id)}/revoke`);
    } catch (error) {
      console.error('Disconnecting the TV window failed:', error);
    }
  }

  private async call(
    method: 'GET' | 'POST',
    path: string,
    body?: unknown,
    cookie?: string,
  ): Promise<Response> {
    const headers: Record<string, string> = {
      'x-view': path === '/api/v1/join/local' || path === '/api/v1/join' ? 'join' : 'gm',
    };
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (cookie) headers.cookie = cookie;
    const response = await this.deps.fetch(new URL(path, this.deps.baseUrl).toString(), {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!response.ok) throw new Error(`${method} ${path} answered ${response.status}`);
    return response;
  }
}
