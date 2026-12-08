import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { io as connect, type Socket } from 'socket.io-client';
import type { Clock } from '@innboard/application';
import { defaultCampaignMigrationsFolder, defaultMigrationsFolder } from '@innboard/database';
import { cpSync } from 'node:fs';
import { buildDemoCampaign, fictionalPackDir, type Received } from '@innboard/test-utils';
import { loadConfig, type ServerConfig } from '../config.js';
import { createLogger } from '../logger.js';
import { startServer, type RunningServer } from '../server.js';

/**
 * A real server on throwaway folders, with browser stand-ins for the GM and the devices. The campaign harness
 * (`index.ts`) is built on it and so are the server's tests; it is not part of the server's own surface.
 */

export class FakeClockForTests implements Clock {
  constructor(private time = new Date('2026-11-23T15:00:00.000Z')) {}
  now(): Date {
    return new Date(this.time);
  }
  advance(ms: number): void {
    this.time = new Date(this.time.getTime() + ms);
  }
}

export const TEST_GM_KEY = 'test-gm-key-0123456789abcdef';

/** A test request that carries this header plays a request from the GM's own computer (the loopback address). */
export const GM_COMPUTER_HEADER = 'x-test-gm-computer';

export function logCapture() {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk, _encoding, callback) {
      lines.push(String(chunk));
      callback();
    },
  });
  return { lines, stream, text: () => lines.join('') };
}

export interface TestServer {
  server: RunningServer;
  dir: string;
  config: ServerConfig;
  clock: FakeClockForTests;
  logs: ReturnType<typeof logCapture>;
  /** The folder of the campaign the harness opened (`campaign: 'empty'`). */
  campaignDir(): string;
  /** Where that campaign keeps its uploaded files. */
  assetsDir(): string;
  /** The LAN base URL once a session has started. */
  lanUrl(): string;
  /** Starts the session as the GM and returns the LAN base URL. */
  startSession(): Promise<string>;
  restart(): Promise<TestServer>;
  close(): Promise<void>;
}

/** The campaign a test server opens once it has started (ADR-030). */
export type TestCampaign = 'empty' | 'none' | 'demo';

export const TEST_CAMPAIGN_NAME = 'Test campaign';

/**
 * Boots the real server on real sockets with a real SQLite file. By default nothing counts as the
 * GM's address, so a "phone" on the same machine is really treated as a phone; the GM gets in with
 * the key, as another browser would. The "LAN" listener binds to 127.0.0.1 on its own port.
 *
 * It opens a new, empty campaign by default, so a test about maps or handouts means what it did before campaigns
 * existed; `campaign: 'none'` boots on the library with nothing open; `campaign: 'demo'` builds the fictional demo
 * campaign (`fixtures/demo-campaign/`) through the HTTP API, adds it to the library and opens it. A restart keeps the data folder, so the
 * server itself reopens whatever was open.
 */
export async function bootTestServer(
  options: Partial<ServerConfig> & {
    dir?: string;
    clock?: FakeClockForTests;
    campaign?: TestCampaign;
    /** The new campaign carries the fictional pack (`pack/`) from the moment it is opened (ADR-032). */
    withPack?: boolean;
  } = {},
): Promise<TestServer> {
  const { campaign = 'empty', withPack = false, ...rest } = options;
  const dir = options.dir ?? mkdtempSync(join(tmpdir(), 'innboard-test-'));
  const tableWebDir = join(dir, 'table-web');
  const gmAppDir = join(dir, 'gm-app');
  mkdirSync(join(tableWebDir, 'assets'), { recursive: true });
  mkdirSync(gmAppDir, { recursive: true });
  writeFileSync(
    join(tableWebDir, 'index.html'),
    '<!doctype html><title>table</title><div id="root"></div>',
  );
  writeFileSync(join(tableWebDir, 'assets', 'app.js'), 'console.log("table")');
  writeFileSync(
    join(gmAppDir, 'index.html'),
    '<!doctype html><title>gm console</title><div id="gm"></div>',
  );

  const clock = options.clock ?? new FakeClockForTests();
  const logs = logCapture();
  const config: ServerConfig = {
    ...loadConfig({}, '/nowhere'),
    port: 0,
    sessionPort: 0,
    dataDir: join(dir, 'data'),
    migrationsFolder: defaultMigrationsFolder(),
    campaignMigrationsFolder: defaultCampaignMigrationsFolder(),
    tableWebDir,
    gmAppDir,
    gmKey: TEST_GM_KEY,
    lanAddresses: () => ['127.0.0.1'],
    // Nothing is the GM's own computer unless the request says so (`GM_COMPUTER_HEADER`): a client that holds the
    // GM key is a console opened over the LAN, which the library refuses (API §8).
    isGmAddress: (request) => request.headers[GM_COMPUTER_HEADER] === '1',
    limits: { joinPerMinute: 1000, secretsPerMinute: 1000 },
    clock,
    ...rest,
  };
  const server = await startServer(config, createLogger({ level: 'info', stream: logs.stream }));
  if (campaign === 'empty')
    await openNewCampaign(
      server.url,
      TEST_CAMPAIGN_NAME,
      withPack
        ? (folder) => cpSync(fictionalPackDir, join(folder, 'pack'), { recursive: true })
        : undefined,
    );
  if (campaign === 'demo') {
    const demo = await buildDemoCampaign(server.url, TEST_GM_KEY, { [GM_COMPUTER_HEADER]: '1' });
    openCampaignIds.set(server.url, demo.campaignId);
  }
  if (campaign === 'none' && options.dir) {
    // The server reopened what was open when it last stopped: a test on the content paths needs that campaign's id.
    const gm = await gmComputerClientFor(server.url, 'harness');
    const library = (await gm.get('/api/v1/campaigns')).json as {
      data: Array<{ id: string; open: boolean }>;
    };
    const open = library.data.find((entry) => entry.open);
    if (open) openCampaignIds.set(server.url, open.id);
  }
  let lan: string | null = null;

  const test: TestServer = {
    server,
    dir,
    config,
    clock,
    logs,
    campaignDir() {
      return join(config.dataDir, 'campaigns', TEST_CAMPAIGN_NAME);
    },
    assetsDir() {
      return join(config.dataDir, 'campaigns', TEST_CAMPAIGN_NAME, 'assets');
    },
    lanUrl() {
      if (!lan) throw new Error('The session has not started.');
      return lan;
    },
    async startSession() {
      const gm = new TestClient(server.url);
      await gm.gmSession();
      const response = await gm.post('/api/v1/session/start', { view: 'gm' });
      lan = (response.json as { data: { addresses: Array<{ url: string }> } }).data.addresses[0]!
        .url;
      return lan;
    },
    async restart() {
      await server.close();
      return bootTestServer({ ...options, dir, clock, campaign: 'none' });
    },
    async close() {
      await server.close().catch(() => undefined);
      rmSync(dir, { recursive: true, force: true });
    },
  };
  return test;
}

export interface Reply {
  status: number;
  headers: Headers;
  text: string;
  json: unknown;
  /** The body exactly as received: use it for images. */
  bytes: Uint8Array;
}

export interface RequestOptions {
  body?: unknown;
  /** Raw bytes to send as the body (an image), instead of JSON. */
  bytes?: Uint8Array;
  contentType?: string;
  view?: string;
  headers?: Record<string, string>;
  /** Send the path exactly as written, without the open campaign's id in front of a content path. */
  exact?: boolean;
}

/**
 * The id of the campaign the harness opened on each test server, by its address. The client below puts it in front of
 * the content paths a test writes (`/api/v1/maps` is sent as `/api/v1/campaigns/<id>/maps`), as a page does with the
 * id from its snapshot. A test of the scoped contract itself names the id and passes `exact: true`.
 */
const openCampaignIds = new Map<string, string>();

/**
 * A phone, a tablet or a TV talks to the session's LAN address, not to the console's: a base this harness never
 * registered is the other listener of the server booted last.
 */
const campaignOn = (base: string): string | undefined =>
  openCampaignIds.get(base) ?? [...openCampaignIds.values()].at(-1);

const CONTENT_PATH =
  /^\/api\/v1\/(?:maps|drawings|dungeons|map-areas|map-tokens|token-definitions|characters|handouts|notes|sessions|scene-marks|table\/map|table\/screens|join-qr\/character|devices\/me\/characters?|devices\/me\/screen\/handout|devices\/[^/]+\/character)(?=[/?]|$)/;

/** A browser stand-in: keeps cookies, sends `X-View`, and records everything it received. */
export class TestClient {
  readonly cookies = new Map<string, string>();
  readonly received: Received[] = [];

  constructor(
    private base: string,
    private readonly label = 'client',
    /** Plays a browser on the GM's own computer: every request is marked as coming from the loopback address. */
    private readonly onGmComputer = false,
  ) {}

  /** The same browser at another address: a session that was stopped and started again listens on a new port. */
  rebase(base: string): void {
    this.base = base;
  }

  cookieHeader(): string {
    return [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; ');
  }

  async request(method: string, path: string, options: RequestOptions = {}): Promise<Reply> {
    const headers: Record<string, string> = { ...options.headers };
    if (this.onGmComputer) headers[GM_COMPUTER_HEADER] = '1';
    if (this.cookies.size > 0) headers.cookie = this.cookieHeader();
    if (options.view && method !== 'GET') headers['x-view'] = options.view;
    let body: string | Uint8Array | undefined;
    if (options.bytes !== undefined) {
      headers['content-type'] = options.contentType ?? 'image/png';
      body = options.bytes;
    } else if (options.body !== undefined) {
      headers['content-type'] = 'application/json';
      body = JSON.stringify(options.body);
    }
    const campaignId = campaignOn(this.base);
    const sent =
      !options.exact && campaignId && CONTENT_PATH.test(path)
        ? path.replace('/api/v1/', `/api/v1/campaigns/${campaignId}/`)
        : path;
    const response = await fetch(`${this.base}${sent}`, {
      method,
      headers,
      body,
      redirect: 'manual',
    });
    for (const cookie of response.headers.getSetCookie()) {
      const [pair] = cookie.split(';');
      const index = pair!.indexOf('=');
      this.cookies.set(pair!.slice(0, index), pair!.slice(index + 1));
    }
    if (method === 'POST' && response.status === 204) {
      // The harness follows the GM through the library, as a console follows its snapshot.
      const opened = /^\/api\/v1\/campaigns\/([^/]+)\/open$/.exec(path);
      if (opened) openCampaignIds.set(this.base, opened[1]!);
      if (path === '/api/v1/campaigns/close') openCampaignIds.delete(this.base);
    }
    const bytes = new Uint8Array(await response.arrayBuffer());
    const text = new TextDecoder().decode(bytes);
    let json: unknown = null;
    try {
      json = JSON.parse(text);
    } catch {
      /* not JSON */
    }
    const reply: Reply = { status: response.status, headers: response.headers, text, json, bytes };
    this.received.push({
      label: `${this.label}: ${method} ${sent}`,
      payload: { status: reply.status, headers: Object.fromEntries(response.headers), body: text },
    });
    return reply;
  }

  get(path: string, options?: { headers?: Record<string, string>; exact?: boolean }) {
    return this.request('GET', path, options);
  }

  post(path: string, options: RequestOptions = {}) {
    return this.request('POST', path, { view: 'join', ...options });
  }

  put(path: string, options: RequestOptions = {}) {
    return this.request('PUT', path, { view: 'gm', ...options });
  }

  patch(path: string, options: RequestOptions = {}) {
    return this.request('PATCH', path, { view: 'gm', ...options });
  }

  delete(path: string, options: RequestOptions = {}) {
    return this.request('DELETE', path, { view: 'gm', ...options });
  }

  /** Becomes a GM the way another browser does: by exchanging the key. */
  async gmSession(key = TEST_GM_KEY): Promise<Reply> {
    return this.post('/api/v1/gm/session', { body: { key }, view: 'gm' });
  }

  /** Joins as an unknown device and returns its short ID. */
  async join(
    userAgent = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) AppleWebKit Safari/605',
  ): Promise<string> {
    const reply = await this.post('/api/v1/join', { headers: { 'user-agent': userAgent } });
    return (reply.json as { data: { shortId: string } }).data.shortId;
  }
}

export interface Listening {
  socket: Socket;
  events: Array<{ event: string; data: unknown }>;
  snapshots: Array<{ revision: number; view: string; modules: Record<string, unknown> }>;
}

/** Opens a realtime connection the way a page does: the cookie, and the view it wants. */
export function openSocket(
  base: string,
  view: string,
  client: TestClient,
  extraHeaders: Record<string, string> = {},
): Promise<Listening> {
  return new Promise((resolve, reject) => {
    const socket = connect(base, {
      auth: { view },
      transports: ['websocket'],
      reconnection: false,
      forceNew: true,
      extraHeaders: { cookie: client.cookieHeader(), ...extraHeaders },
    });
    const listening: Listening = { socket, events: [], snapshots: [] };
    socket.onAny((event: string, data: unknown) => {
      listening.events.push({ event, data });
      client.received.push({ label: `${view} socket: ${event}`, payload: data });
      if (event === 'state.snapshot')
        listening.snapshots.push(data as Listening['snapshots'][number]);
    });
    socket.on('connect', () => resolve(listening));
    socket.on('connect_error', (error: Error & { data?: unknown }) => {
      client.received.push({
        label: `${view} socket: connect_error`,
        payload: { message: error.message, data: error.data },
      });
      reject(Object.assign(error, { view }));
    });
  });
}

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Waits until `predicate` is true, polling quickly. Fails with `what` after `timeoutMs`. */
export async function until(
  predicate: () => boolean,
  what: string,
  timeoutMs = 3000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}`);
    await sleep(15);
  }
}

/** Creates a campaign as the GM and opens it, through the library routes. Returns its id. */
export async function openNewCampaign(
  base: string,
  name: string,
  /** Runs on the new folder before the campaign is opened: what a campaign carries is read when it opens. */
  beforeOpen?: (folder: string) => void,
): Promise<string> {
  const gm = await gmComputerClientFor(base, 'harness');
  const created = await gm.post('/api/v1/campaigns', { body: { name }, view: 'gm' });
  if (created.status !== 201) throw new Error(`Creating the campaign failed (${created.status}).`);
  const id = (created.json as { data: { id: string } }).data.id;
  if (beforeOpen) {
    const entry = (
      (await gm.get('/api/v1/campaigns')).json as { data: Array<{ id: string; path: string }> }
    ).data.find((candidate) => candidate.id === id);
    if (!entry) throw new Error('The new campaign is not in the library.');
    beforeOpen(entry.path);
  }
  const opened = await gm.post(`/api/v1/campaigns/${id}/open`, { view: 'gm' });
  if (opened.status !== 204) throw new Error(`Opening the campaign failed (${opened.status}).`);
  openCampaignIds.set(base, id);
  return id;
}

/** A client that is the GM, the way another browser becomes one: by exchanging the key. */
export async function gmClientFor(base: string, label = 'gm'): Promise<TestClient> {
  const gm = new TestClient(base, label);
  const reply = await gm.gmSession();
  if (reply.status !== 204) throw new Error(`The GM key was refused (${reply.status}).`);
  return gm;
}

/** The GM in a browser on the GM's own computer: the only place the campaign library answers (API §8). */
export async function gmComputerClientFor(base: string, label = 'gm'): Promise<TestClient> {
  const gm = new TestClient(base, label, true);
  const reply = await gm.gmSession();
  if (reply.status !== 204) throw new Error(`The GM key was refused (${reply.status}).`);
  return gm;
}
