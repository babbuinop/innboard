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
import { devices, webkit, type Browser } from '@playwright/test';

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

  // The landing page is English, whatever this computer speaks.
  const english = { locale: 'en-US', deviceScaleFactor: 2 };
  const player = await browser.newPage({ ...devices['iPhone 15'], ...english });
  await player.goto(`${session.addresses[0]!.url}/join`);
  const code = player.getByTestId('device-id').filter({ hasText: /^[A-HJ-NP-Z2-9]{4}$/ });
  const shortId = await code.textContent();
  const known = await gm<Array<{ id: string; shortId: string }>>('GET', '/devices');
  const device = known.find((one) => one.shortId === shortId)!;
  await gm('POST', `/devices/${device.id}/assign`, { deviceClass: 'PLAYER' });
  await player.getByRole('button', { name: `Play ${reader.name}` }).click();
  await player.getByTestId('handout-tile').filter({ hasText: letter.title }).click();
  await player.getByTestId('handout-reading').waitFor();
  await player.waitForTimeout(1000); // let it finish animating
  await player.screenshot({ path: shot('phone.png') });

  const gmPage = await browser.newPage({
    viewport: { width: 1280, height: 800 },
    ...english,
  });
  // The console lands on Planning with the first session script focused.
  await gmPage.goto(`${base}/gm/`);
  await gmPage.locator('[data-testid^="graph-node-"]').first().waitFor();
  await gmPage.waitForTimeout(3000); // let the graph settle
  await gmPage.screenshot({ path: shot('console.png') });
} finally {
  await browser?.close();
  if (server && server.exitCode === null) {
    server.kill('SIGTERM');
    await once(server, 'exit');
  }
  rmSync(dataDir, { recursive: true, force: true });
}
