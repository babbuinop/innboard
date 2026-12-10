import { test as base, type Page, type WebSocketRoute } from '@playwright/test';
import { spawn, type ChildProcess } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { fictionalPackDir } from '@innboard/test-utils';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = (path: string) => fileURLToPath(new URL(`../../../${path}`, import.meta.url));

export interface GmDevice {
  id: string;
  shortId: string;
  deviceClass: string | null;
  status: string;
  online: boolean;
}

export interface GmReply {
  status: number;
  json: { data?: unknown; error?: { code: string; details?: Array<{ code: string }> } } | null;
  bytes: Uint8Array;
}

export interface GmRequest {
  json?: unknown;
  /** A picture sent as the raw body, the way the console uploads one. */
  bytes?: Uint8Array;
}

export interface TableServer {
  /** The GM's own address. The test process is on this computer, so the server treats it as the GM. */
  planningUrl: string;
  /** The open campaign's content address, `/api/v1/campaigns/:campaignId` (API §6.5). */
  scope: string;
  /** Where this server looks for the demo exports; empty until a spec builds them. */
  demoDir: string;
  /** The LAN address a phone would use, or `null` when this computer has none. */
  lanUrl: string | null;
  noLanReason: string | null;
  devices(): Promise<GmDevice[]>;
  assign(shortId: string, deviceClass: string): Promise<void>;
  revoke(shortId: string): Promise<void>;
  tabletToken(): Promise<string>;
  /** Any call as the GM (this computer is on the loopback address, which the server treats as the GM). */
  api(method: string, path: string, request?: GmRequest): Promise<GmReply>;
  /** Removes every map and dungeon, so each test starts from the same empty table. */
  clearMaps(): Promise<void>;
  stopSession(): Promise<void>;
  startSession(): Promise<string>;
}

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as { port: number };
      server.close(() => resolve(port));
    });
  });
}

function whenReady(child: ChildProcess): Promise<string> {
  return new Promise((resolve, reject) => {
    let output = '';
    const timer = setTimeout(
      () => reject(new Error(`The server did not start in time. Output so far:\n${output}`)),
      20_000,
    );
    child.stdout!.on('data', (chunk) => {
      output += String(chunk);
      const match = /ready at (http:\/\/127\.0\.0\.1:\d+)/.exec(output);
      if (match) {
        clearTimeout(timer);
        resolve(match[1]!);
      }
    });
    child.stderr!.on('data', (chunk) => (output += String(chunk)));
    child.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`The server exited with code ${code}. Output:\n${output}`));
    });
  });
}

export const test = base.extend<object, { table: TableServer }>({
  table: [
    // eslint-disable-next-line no-empty-pattern
    async ({}, use) => {
      const main = root('apps/server/dist/main.js');
      const tableWebDir = root('apps/table-web/dist');
      const gmAppDir = root('apps/desktop/dist/gm');
      for (const path of [main, tableWebDir, gmAppDir]) {
        if (!existsSync(path)) throw new Error(`${path} is missing. Run \`pnpm build\` first.`);
      }

      const dataDir = mkdtempSync(join(tmpdir(), 'innboard-e2e-'));
      const sessionPort = await freePort(); // fixed for the run, so a restarted session keeps its address
      const child = spawn(process.execPath, [main], {
        env: {
          ...process.env,
          INNBOARD_DATA: dataDir,
          INNBOARD_PORT: '0',
          INNBOARD_SESSION_PORT: String(sessionPort),
          INNBOARD_TABLE_DIR: tableWebDir,
          INNBOARD_GM_DIR: gmAppDir,
          INNBOARD_DEMO_DIR: join(dataDir, 'demo'),
          INNBOARD_LOG_LEVEL: 'warn',
          // Every test page joins from this one computer; the production limits (5 a minute) would refuse them.
          INNBOARD_JOIN_PER_MINUTE: '1000',
          INNBOARD_SECRETS_PER_MINUTE: '1000',
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      });

      try {
        const planningUrl = await whenReady(child);
        const gm = async (method: 'GET' | 'POST', path: string, body?: unknown) => {
          const response = await fetch(`${planningUrl}${path}`, {
            method,
            headers: {
              'x-view': 'gm',
              ...(body === undefined ? {} : { 'content-type': 'application/json' }),
            },
            body: body === undefined ? undefined : JSON.stringify(body),
          });
          const json = (await response.json().catch(() => null)) as {
            data?: unknown;
            error?: { code: string };
          } | null;
          return { status: response.status, json };
        };
        const call = async (
          method: string,
          path: string,
          request: GmRequest = {},
        ): Promise<GmReply> => {
          const headers: Record<string, string> = { 'x-view': 'gm' };
          let body: BodyInit | undefined;
          if (request.bytes) {
            headers['content-type'] = 'image/png';
            body = request.bytes as unknown as BodyInit;
          } else if (request.json !== undefined) {
            headers['content-type'] = 'application/json';
            body = JSON.stringify(request.json);
          }
          const response = await fetch(`${planningUrl}${path}`, { method, headers, body });
          const bytes = new Uint8Array(await response.arrayBuffer());
          let json: GmReply['json'] = null;
          try {
            json = JSON.parse(new TextDecoder().decode(bytes));
          } catch {
            // a picture, or no body at all
          }
          return { status: response.status, json, bytes };
        };
        const idOf = async (shortId: string) => {
          const found = ((await gm('GET', '/api/v1/devices')).json!.data as GmDevice[]).find(
            (d) => d.shortId === shortId,
          );
          if (!found) throw new Error(`No device with short id ${shortId}`);
          return found.id;
        };

        // A session plays the open campaign (ADR-030): every spec works in one new, empty campaign. A failure here
        // must stop the run, not look like a missing network below.
        const created = await gm('POST', '/api/v1/campaigns', { name: 'E2E campaign' });
        if (created.status !== 201)
          throw new Error(`creating the campaign failed: ${created.status}`);
        const campaignId = (created.json!.data as { id: string }).id;
        // The campaign carries the fictional pack (ADR-032): the pack is read when the campaign opens, not after.
        const library = (await gm('GET', '/api/v1/campaigns')).json!.data as Array<{
          id: string;
          path: string;
        }>;
        const folder = library.find((entry) => entry.id === campaignId)!.path;
        cpSync(fictionalPackDir, join(folder, 'pack'), { recursive: true });
        const opened = await gm('POST', `/api/v1/campaigns/${campaignId}/open`);
        if (opened.status !== 204) throw new Error(`opening the campaign failed: ${opened.status}`);

        const started = await gm('POST', '/api/v1/session/start');
        const scope = `/api/v1/campaigns/${campaignId}`;
        const server: TableServer = {
          planningUrl,
          demoDir: join(dataDir, 'demo'),
          scope,
          lanUrl: null,
          noLanReason: null,
          devices: async () => (await gm('GET', '/api/v1/devices')).json!.data as GmDevice[],
          assign: async (shortId, deviceClass) => {
            const reply = await gm('POST', `/api/v1/devices/${await idOf(shortId)}/assign`, {
              deviceClass,
            });
            if (reply.status !== 200) throw new Error(`assign failed: ${reply.status}`);
          },
          revoke: async (shortId) => {
            const reply = await gm('POST', `/api/v1/devices/${await idOf(shortId)}/revoke`);
            if (reply.status !== 200) throw new Error(`revoke failed: ${reply.status}`);
          },
          api: call,
          clearMaps: async () => {
            await call('PUT', `${scope}/table/map`, { json: { mapId: null } });
            const listed = (await call('GET', `${scope}/maps`)).json?.data as {
              dungeons: Array<{ id: string; maps: Array<{ id: string }> }>;
            };
            for (const dungeon of listed.dungeons) {
              for (const map of dungeon.maps) await call('DELETE', `${scope}/maps/${map.id}`);
              await call('DELETE', `${scope}/dungeons/${dungeon.id}`);
            }
          },
          tabletToken: async () => {
            const reply = await gm('POST', '/api/v1/join-qr/tablet');
            const url = (reply.json!.data as { url: string }).url;
            return new URL(url).searchParams.get('t')!;
          },
          stopSession: async () => void (await gm('POST', '/api/v1/session/stop')),
          startSession: async () => {
            const reply = await gm('POST', '/api/v1/session/start');
            return (reply.json!.data as { addresses: Array<{ url: string }> }).addresses[0]!.url;
          },
        };
        if (started.status === 200) {
          server.lanUrl = (
            started.json!.data as { addresses: Array<{ url: string }> }
          ).addresses[0]!.url;
        } else {
          // No network: say so out loud. The tests are skipped with this reason, never silently passed.
          server.noLanReason = `This computer has no usable LAN address (the server answered ${started.status}).`;
        }
        await use(server);
      } finally {
        child.kill('SIGTERM');
        await new Promise<void>((resolve) => {
          if (child.exitCode !== null) return resolve();
          child.once('exit', () => resolve());
          setTimeout(() => resolve(), 5000).unref();
        });
        rmSync(dataDir, { recursive: true, force: true });
      }
    },
    { scope: 'worker' },
  ],
});

/**
 * A connection the test can lose without the session ending: the Wi-Fi of the table going away. Call it before the
 * page is opened. `drop` closes the realtime socket and every new one until `restore`.
 */
export async function droppableConnection(page: Page) {
  let down = false;
  const open: WebSocketRoute[] = [];
  await page.routeWebSocket(/\/socket\.io\//, (socket) => {
    if (down) return void socket.close();
    socket.connectToServer();
    open.push(socket);
  });
  return {
    async drop() {
      down = true;
      await Promise.all(open.splice(0).map((socket) => socket.close()));
    },
    restore: () => void (down = false),
  };
}

/**
 * A colour the page takes from its tokens (its theme and surface decide it), as the canvas draws it: `--map-cover`
 * over what is hidden, `--background` around the map, `--map-letters` for names.
 */
export async function tokenRgb(page: Page, token: string): Promise<[number, number, number]> {
  const hex = await page.evaluate(
    (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim(),
    token,
  );
  return [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16)) as [number, number, number];
}

export { expect } from '@playwright/test';
