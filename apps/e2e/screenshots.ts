/*
 * Retakes the landing page's screenshots (site/screenshots) from the shipped demo, in Safari's engine. Run it by hand
 * when the look changes: `pnpm screenshots`. It needs a LAN address and `pnpm e2e:install`.
 */
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { devices, webkit, type Browser, type Page } from '@playwright/test';

const root = fileURLToPath(new URL('../../', import.meta.url));
const shot = (name: string) => join(root, 'site/screenshots', name);

// Its own throwaway data folder: the real one is never opened.
const dataDir = mkdtempSync(join(tmpdir(), 'innboard-screenshots-'));
const demoDir = join(dataDir, 'demo');
let server: ReturnType<typeof spawn> | undefined;
let browser: Browser | undefined;
try {
  execFileSync(process.execPath, ['--import', 'tsx', 'scripts/demo-exports.mts', demoDir], {
    cwd: root,
    stdio: 'inherit',
  });
  server = spawn(process.execPath, ['apps/server/dist/main.js'], {
    cwd: root,
    env: {
      ...process.env,
      INNBOARD_DATA: dataDir,
      INNBOARD_DEMO_DIR: demoDir,
      INNBOARD_PORT: '0',
      INNBOARD_SESSION_PORT: '0',
      INNBOARD_TABLE_DIR: join(root, 'apps/table-web/dist'),
      INNBOARD_GM_DIR: join(root, 'apps/desktop/dist/gm'),
      INNBOARD_LOG_LEVEL: 'warn',
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const base = await new Promise<string>((resolve, reject) => {
    let output = '';
    server!.stdout!.on('data', (chunk) => {
      const ready = /ready at (http:\/\/127\.0\.0\.1:\d+)/.exec((output += String(chunk)));
      if (ready) resolve(ready[1]!);
    });
    server!.once('exit', () => reject(new Error(`The server did not start:\n${output}`)));
  });

  // This computer is on the loopback address, which the server treats as the GM.
  const gm = async <T>(
    method: 'GET' | 'POST' | 'PUT',
    path: string,
    body?: unknown,
  ): Promise<T> => {
    const response = await fetch(`${base}/api/v1${path}`, {
      method,
      headers: {
        'x-view': 'gm',
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!response.ok) throw new Error(`${path}: ${response.status} ${await response.text()}`);
    return (
      response.status === 204 ? undefined : ((await response.json()) as { data: T }).data
    ) as T;
  };

  const { id } = await gm<{ id: string }>('POST', '/campaigns/demo', { language: 'en' });
  // The demo publishes its letter to nobody: give it to one character, as a GM would.
  const scope = `/campaigns/${id}`;
  const { characters } = await gm<{ characters: Array<{ id: string; name: string }> }>(
    'GET',
    `${scope}/characters`,
  );
  const { handouts } = await gm<{ handouts: Array<{ id: string; title: string }> }>(
    'GET',
    `${scope}/handouts`,
  );
  const reader = characters[0]!;
  const letter = handouts.find((one) => one.title === 'A water-stained letter')!;
  await gm('PUT', `${scope}/handouts/${letter.id}/grants/${reader.id}`);
  const session = await gm<{ addresses: Array<{ url: string }> }>('POST', '/session/start');

  browser = await webkit.launch();

  // Each surface is shot dark, then light: the app follows the system's theme, which the page can switch live.
  // JPEG keeps each file within the page's budget (scripts/site.test.mjs).
  const both = async (page: Page, surface: string, settle: number) => {
    for (const theme of ['dark', 'light'] as const) {
      await page.emulateMedia({ colorScheme: theme });
      await page.waitForTimeout(settle);
      await page.screenshot({ path: shot(`${surface}-${theme}.jpg`), type: 'jpeg', quality: 55 });
    }
  };
  // A table device joins and the GM gives it its class, as from the console's Devices pane.
  const joinAs = async (page: Page, deviceClass: 'PLAYER' | 'INTERACTIVE' | 'DISPLAY') => {
    await page.goto(`${session.addresses[0]!.url}/join`);
    const code = page.getByTestId('device-id').filter({ hasText: /^[A-HJ-NP-Z2-9]{4}$/ });
    const shortId = await code.textContent();
    const known = await gm<Array<{ id: string; shortId: string }>>('GET', '/devices');
    const device = known.find((one) => one.shortId === shortId)!;
    await gm('POST', `/devices/${device.id}/assign`, { deviceClass });
  };

  // The landing page is English, whatever this computer speaks.
  const english = { locale: 'en-US', deviceScaleFactor: 2 };

  const player = await browser.newPage({ ...devices['iPhone 15'], ...english });
  await joinAs(player, 'PLAYER');
  await player.getByRole('button', { name: `Play ${reader.name}` }).click();
  await player.getByTestId('handout-tile').filter({ hasText: letter.title }).click();
  await player.getByTestId('handout-reading').waitFor();
  await both(player, 'phone', 1000); // let it finish animating

  // The demo opens with its first map on the table.
  // The two large surfaces at 1.5×: the light theme's paper grain makes 2× files too heavy for the page.
  const tablet = await browser.newPage({
    viewport: { width: 1180, height: 820 },
    hasTouch: true,
    ...english,
    deviceScaleFactor: 1.5,
  });
  await joinAs(tablet, 'INTERACTIVE');
  await tablet.locator('[data-testid="map-host"] canvas').waitFor();
  await both(tablet, 'tablet', 5000); // the caption's title card settles into a banner

  // A TV at its own size (1×). It is dark only (Lamplight), so its light file is the dark one: the page still has a pair.
  const tv = await browser.newPage({ viewport: { width: 1920, height: 1080 }, locale: 'en-US' });
  await joinAs(tv, 'DISPLAY');
  await tv.locator('[data-testid="map-host"] canvas').waitFor();
  await both(tv, 'tv', 4000); // the caption's title card settles into a banner

  const gmPage = await browser.newPage({
    viewport: { width: 1280, height: 800 },
    ...english,
    deviceScaleFactor: 1.5,
  });
  // The console lands on Planning with the first session script focused.
  await gmPage.goto(`${base}/gm/`);
  await gmPage.locator('[data-testid^="graph-node-"]').first().waitFor();
  await both(gmPage, 'console', 3000); // let the graph settle
} finally {
  await browser?.close();
  if (server && server.exitCode === null) {
    server.kill('SIGTERM');
    await once(server, 'exit');
  }
  rmSync(dataDir, { recursive: true, force: true });
}
