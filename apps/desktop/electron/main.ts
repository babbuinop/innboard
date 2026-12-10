import { app, BrowserWindow, dialog, ipcMain, session, shell } from 'electron';
import { autoUpdater } from 'electron-updater';
import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import {
  DEFAULT_SESSION_PORT,
  startServer,
  type RunningServer,
  type ServerConfig,
} from '@innboard/server';
import { IPC, type AppInfo, type OpenTvWindowRequest } from './ipc.js';
import { readLayoutFile, writeLayoutFile } from './layout-file.js';
import { decideQuit, quitDialogText, type QuitAnswer } from './quit-guard.js';
import { isSameOrigin, isTrustedSender, originOf } from './security.js';
import { TvWindows } from './tv-window.js';
import { Updates } from './updates.js';
import { UPDATE_PUBLIC_KEY } from './update-key.js';
import { bundlePathOf, bundleReplaceable, createMacInstaller } from './mac-update.js';

app.setName('InnBoard');

const smoke = process.argv.includes('--smoke-test');
// The second smoke run: the same throwaway folder, the app started again (ADR-030: the last campaign reopens).
const smokeRestart = process.argv.includes('--smoke-restart');

// The smoke test runs in a folder of its own (made and removed by `scripts/smoke.mjs`), so it never reads or
// writes the person's real data.
if (smoke && process.env.INNBOARD_USER_DATA)
  app.setPath('userData', process.env.INNBOARD_USER_DATA);
const devServerUrl = process.env.VITE_DEV_SERVER_URL;
const DEV_API_PORT = 47820;
const LANDING_PAGE = 'https://babbuinop.github.io/innboard/';

let server: RunningServer | null = null;
/** The TV window the console opens on this computer (ADR-033), and its real window while it is open. */
let tvWindows: TvWindows | null = null;
let tvBrowserWindow: BrowserWindow | null = null;
let quitting = false;
/** The GM has said yes (or nothing was running): closing the window and quitting go through. */
let quitApproved = false;
let asking = false;

/**
 * Whether the app may quit now (release 0.6, E16-US06). During a session it asks the GM first; a yes ends the session
 * cleanly, so the devices are told, before anything closes. In planning it asks nothing. Only one question at a time.
 */
/** Asks if need be, and quits only if the answer allows it. */
function requestQuit(window: BrowserWindow | null): void {
  void mayQuit(window).then((ok) => {
    if (ok) app.quit();
  });
}

async function mayQuit(window: BrowserWindow | null): Promise<boolean> {
  if (quitApproved) return true;
  if (asking) return false;
  const running = server?.session.mode() === 'SESSION';
  let decision = decideQuit(running, null);
  if (decision === 'ASK') {
    asking = true;
    try {
      const text = quitDialogText(app.getLocale());
      const options = {
        type: 'warning' as const,
        message: text.message,
        detail: text.detail,
        buttons: [text.cancel, text.confirm],
        defaultId: 0,
        cancelId: 0,
      };
      const reply = window
        ? await dialog.showMessageBox(window, options)
        : await dialog.showMessageBox(options);
      const answer: QuitAnswer = reply.response === 1 ? 'confirm' : 'cancel';
      decision = decideQuit(running, answer);
    } finally {
      asking = false;
    }
  }
  if (decision === 'END_SESSION_THEN_QUIT') {
    // Quitting is what the GM asked for: a session that will not end cleanly must not keep the app open.
    await server?.session
      .stop()
      .catch((error: unknown) =>
        console.error('Ending the session before quitting failed:', error),
      );
  }
  if (decision === 'QUIT' || decision === 'END_SESSION_THEN_QUIT') {
    quitApproved = true;
    return true;
  }
  return false;
}

function configFor(): ServerConfig {
  return {
    host: '127.0.0.1',
    // In development Vite proxies /api to a known port; otherwise the OS picks a free one.
    port: devServerUrl ? DEV_API_PORT : 0,
    sessionPort: Number(process.env.INNBOARD_SESSION_PORT ?? DEFAULT_SESSION_PORT),
    dataDir: process.env.INNBOARD_DATA ?? join(app.getPath('userData'), 'data'),
    logLevel: smoke ? 'silent' : 'info',
    migrationsFolder: join(__dirname, 'migrations'),
    campaignMigrationsFolder: join(__dirname, 'campaign-migrations'),
    // The table views for every device, and the GM console for the GM only (ADR-024).
    tableWebDir: join(__dirname, 'table'),
    gmAppDir: join(__dirname, 'gm'),
    // Written by the build and by `pnpm dev` (scripts/demo-exports.mts).
    demoDir: join(__dirname, 'demo'),
  };
}

function createWindow(pageUrl: string): BrowserWindow {
  const window = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 900,
    minHeight: 600,
    show: !smoke,
    backgroundColor: '#151b26', // --background in packages/ui tokens.css, so the window opens without a flash
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
  });

  // The window shows only this app: no popups, no navigation away from its own origin.
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event, url) => {
    if (!isSameOrigin(url, pageUrl)) event.preventDefault();
  });

  // The GM console lives at /gm/ and is served only to the GM, which this window is (ADR-024).
  void window.loadURL(new URL('/gm/', pageUrl).toString());
  return window;
}

/** What the first smoke run keeps as the pane layout, for the second run to find (the app's file survives a restart). */
const SMOKE_LAYOUT = '{"version":1,"smoke":"pane layout kept"}';

/**
 * The TV window (ADR-033): an ordinary window on the app's own loopback server, at the display view. Its device cookie
 * is put in the window's own, in-memory session before it loads, so no code, token or cookie is ever in the address.
 * It has no preload: it is a table screen, not the console, and gets no access to this app's API.
 */
async function createTvWindow(
  pageUrl: string,
  cookie: { name: string; value: string },
  onClosed: () => void,
) {
  const partition = 'tv-window';
  const tvSession = session.fromPartition(partition);
  tvSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  await tvSession.cookies.set({
    url: new URL(pageUrl).origin,
    name: cookie.name,
    value: cookie.value,
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
  });
  const window = new BrowserWindow({
    width: 1280,
    height: 720,
    minWidth: 640,
    minHeight: 360,
    show: !smoke,
    backgroundColor: '#000000',
    webPreferences: {
      partition,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event, url) => {
    if (!isSameOrigin(url, pageUrl)) event.preventDefault();
  });
  window.once('closed', () => {
    if (tvBrowserWindow === window) tvBrowserWindow = null;
    onClosed();
  });
  tvBrowserWindow = window;
  await window.loadURL(pageUrl).catch((error: unknown) => {
    // Closed while loading is not a failure: the caller was told through `onClosed`.
    if (window.isDestroyed()) return;
    window.close();
    throw error;
  });
  return {
    focus: () => {
      if (window.isMinimized()) window.restore();
      window.focus();
    },
    close: () => {
      if (!window.isDestroyed()) window.close();
    },
  };
}

/** A real, solid-colour PNG (base64): enough of a picture for the smoke test to build a map from. */
function solidPng(width: number, height: number): string {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), 8 + data.length);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 2; // RGB
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, 0x80)]);
  const raw = Buffer.concat(Array.from({ length: height }, () => row));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]).toString('base64');
}

/** What the page complains about: an error here is a failure, and the text says why. */
function watchPageProblems(window: BrowserWindow): string[] {
  const pageProblems: string[] = [];
  window.webContents.on('console-message', (...args: unknown[]) => {
    const first = args[0] as { level?: unknown; message?: unknown } | undefined;
    // Newer Electron passes one details object; older passes (event, level, message).
    const level = first && typeof first === 'object' && 'message' in first ? first.level : args[1];
    const message =
      first && typeof first === 'object' && 'message' in first ? first.message : args[2];
    // A machine with no GPU (the Linux and Intel macOS runners): Pixi probes WebGPU, Chromium says one of these,
    // Pixi falls back to WebGL and the map still draws (`mapStarted` checks that).
    if (
      message === 'No available adapters.' ||
      message === 'Failed to create WebGPU Context Provider'
    )
      return;
    if (level === 'error' || level === 'warning' || level === 2 || level === 3)
      pageProblems.push(String(message));
  });
  return pageProblems;
}

async function runSmokeTest(window: BrowserWindow, expectedOrigin: string): Promise<boolean> {
  const pageProblems = watchPageProblems(window);
  await new Promise<void>((resolve) => window.webContents.once('did-finish-load', () => resolve()));
  const observed = (await window.webContents.executeJavaScript(`
    (async () => {
      const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
      const until = async (test) => { for (let i = 0; i < 80 && !test(); i++) await wait(100); return test(); };
      const el = (id) => document.querySelector('[data-testid="' + id + '"]');
      const text = (id) => el(id)?.textContent ?? null;

      // A fresh folder has no campaign: the console starts on the library, with no studio and no session to start.
      await until(() => el('campaign-library') && el('session-start'));
      const diagnostics = () => ({
        startDisabled: el('session-start')?.disabled ?? null,
        startText: text('session-start'),
        realtime: performance.getEntriesByType('resource').map((r) => r.name).filter((n) => n.includes('socket.io')).slice(0, 4),
      });
      const onStart = {
        library: !!el('campaign-library'),
        studio: !!el('nav-maps'),
        startDisabled: el('session-start')?.disabled ?? null,
      };
      // How the application is doing is on the Settings page.
      el('nav-settings').click();
      await until(() => el('status')?.dataset.state === 'ready');
      const first = {
        ...onStart,
        state: el('status')?.dataset.state ?? null,
        backend: text('backend-status'),
        database: text('database-status'),
        mode: text('mode-status'),
      };

      const call = (method, path, headers, body) =>
        fetch(path, { method, headers: { 'x-view': 'gm', ...headers }, body });
      // Content lives in the open campaign (ADR-030): make one through the library and open it first.
      const campaign = await (await call('POST', '/api/v1/campaigns', { 'content-type': 'application/json' }, JSON.stringify({ name: 'Smoke campaign' }))).json();
      await call('POST', '/api/v1/campaigns/' + campaign.data.id + '/open', {});
      // The console draws the campaign once its snapshot arrives; a session needs a campaign open (ADR-030).
      await until(() => el('nav-maps') && el('session-start') && !el('session-start').disabled);
      const scope = '/api/v1/campaigns/' + campaign.data.id;
      // Start a real session through the console, read the LAN address it shows, and end it again.
      el('session-start').click();
      await until(() => el('lan-url') || el('gm-error'));
      let started = { error: text('gm-error') };
      let endedAgain = false;
      let tv = null;
      if (el('lan-url')) {
        const lanUrl = text('lan-url');
        const sessionMode = !!el('session-mode');
        // Open TV window (ADR-033): a real window opens on this computer and appears in Devices as an assigned TV.
        const listed = async () => (await (await call('GET', '/api/v1/devices', {})).json()).data ?? [];
        el('open-tv-window')?.click();
        let tvDevices = [];
        for (let i = 0; i < 80; i++) {
          tvDevices = (await listed()).filter((d) => d.deviceClass === 'DISPLAY' && d.status === 'ASSIGNED');
          if (tvDevices.length > 0) break;
          await wait(100);
        }
        tv = { count: tvDevices.length, label: tvDevices[0]?.label ?? null, url: location.href };
        // In Session mode there is no rail until the menu button opens it (DESIGN_SYSTEM §9.4.1).
        el('nav-menu').click();
        await until(() => el('nav-settings'));
        el('nav-settings').click();
        await until(() => el('mode-status'));
        started = { lanUrl, sessionMode, mode: text('mode-status') };
        el('nav-session').click();
        // Busy until the TV window has loaded: a click on a disabled button is lost.
        await until(() => el('session-end') && !el('session-end').disabled);
        el('session-end').click();
        endedAgain = !!(await until(() => el('session-start') && !el('lan-url')));
      }

      // Read what the console shows now: the next part leaves this screen.
      const consoleFacts = { diagnostics: diagnostics(), endedAgain, tv };

      // Maps: make a map through the API, open it in the console, and see the map really start here, under
      // the console's strict Content-Security-Policy (no eval) and on this machine's WebGL.
      const dungeon = await (await call('POST', scope + '/dungeons', { 'content-type': 'application/json' }, JSON.stringify({ name: 'Smoke' }))).json();
      const picture = Uint8Array.from(atob('${solidPng(256, 192)}'), (c) => c.charCodeAt(0));
      await call('POST', scope + '/maps?name=Smoke%20map&dungeonId=' + dungeon.data.id, { 'content-type': 'image/png' }, picture);
      // The rail's campaign items follow the console's snapshot: wait for them like every other step.
      await until(() => el('nav-maps'));
      el('nav-maps').click();
      // A map is a card in the gallery (DESIGN_SYSTEM §9.3.1): a button named by the map, with its badges beside the name.
      const mapButton = () => [...document.querySelectorAll('button[aria-labelledby]')].find((b) => document.getElementById(b.getAttribute('aria-labelledby'))?.textContent === 'Smoke map');
      await until(() => mapButton());
      // Read before the click: the editor replaces the gallery, and the card with it.
      const card = mapButton();
      card?.click();
      const mapHost = () => document.querySelector('[data-testid="map-host"]');
      await until(() => mapHost()?.dataset.mapState === 'ready' || mapHost()?.closest('[role=region]')?.dataset.mapError);
      const maps = {
        opened: !!card,
        state: mapHost()?.dataset.mapState ?? null,
        error: mapHost()?.closest('[role=region]')?.dataset.mapError ?? null,
        canvases: mapHost()?.querySelectorAll('canvas').length ?? 0,
      };

      return {
        ...first,
        maps,
        started,
        ...consoleFacts,
        lang: document.documentElement.lang,
        origin: location.origin,
        path: location.pathname,
        isolated: typeof require === 'undefined' && typeof process === 'undefined',
        bridge: typeof window.innBoard?.getInfo,
        info: await window.innBoard?.getInfo(),
        // The pane layout (§9.4.1): none kept on a fresh folder; one is kept now, for the restart to find.
        paneLayoutBefore: await window.innBoard?.paneLayout.load(),
        paneLayoutSaved: await window.innBoard?.paneLayout.save(${JSON.stringify(SMOKE_LAYOUT)}).then(() => true),
      };
    })()
  `)) as Record<string, unknown>;

  const info = observed.info as AppInfo | undefined;
  const started = observed.started as { lanUrl?: string; sessionMode?: boolean; error?: string };
  const hasLan = typeof started.lanUrl === 'string';
  // Closing the TV window disconnects it: it is no longer in Devices (ADR-033).
  const tvObserved = observed.tv as { count: number; label: string | null } | null;
  let tvGone = true;
  if (hasLan) {
    const opened = tvBrowserWindow;
    if (opened) {
      const closed = new Promise<void>((resolve) => opened.once('closed', () => resolve()));
      opened.close();
      await closed;
    }
    for (let attempt = 0; attempt < 50; attempt++) {
      const reply = await fetch(new URL('/api/v1/devices', expectedOrigin), {
        headers: { 'x-view': 'gm' },
      });
      const list =
        ((await reply.json()) as { data?: Array<{ deviceClass: string | null; status: string }> })
          .data ?? [];
      tvGone = !list.some(
        (entry) => entry.deviceClass === 'DISPLAY' && entry.status === 'ASSIGNED',
      );
      if (tvGone) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  const maps = observed.maps as {
    opened: boolean;
    state: string | null;
    error: string | null;
    canvases: number;
  };
  const checks: Record<string, boolean> = {
    pageReady: observed.state === 'ready',
    // No campaign yet: the app starts on the library, with the studio and Start session out of reach.
    startsOnLibrary:
      observed.library === true && observed.studio === false && observed.startDisabled === true,
    servedAtGmPath: observed.path === '/gm/',
    sameOriginAsBackend: observed.origin === expectedOrigin,
    renderedBackend: typeof observed.backend === 'string' && observed.backend.length > 0,
    renderedDatabase: typeof observed.database === 'string' && observed.database.length > 0,
    pageHasNoNodeAccess: observed.isolated === true,
    bridgeExposed: observed.bridge === 'function',
    ipcAnswered: info?.mode === 'PLANNING' && info.version === app.getVersion(),
    paneLayoutStartsEmpty: observed.paneLayoutBefore === null,
    paneLayoutKept: observed.paneLayoutSaved === true,
    // Starting a session needs a LAN address. A computer with none cannot start one, and says why,
    // instead of pretending: that is reported, not hidden.
    sessionStartedOrRefusedWithAReason:
      hasLan || (typeof started.error === 'string' && started.error.length > 0),
    // Start session lands in Session mode.
    sessionModeShown: hasLan ? started.sessionMode === true : true,
    sessionEndedAgain: hasLan ? observed.endedAgain === true : true,
    // Open TV window opened a real window, assigned and labelled; closing it removed it from Devices.
    tvWindowOpenedAndClosed: hasLan
      ? tvObserved?.count === 1 && (tvObserved.label ?? '').length > 0 && tvGone
      : true,
    // The map was made, opened, and its map really started (one canvas, no error).
    mapStarted: maps.opened && maps.state === 'ready' && maps.canvases === 1 && maps.error === null,
  };
  checks.noPageErrors = pageProblems.length === 0;
  console.log(
    'SMOKE_RESULT ' +
      JSON.stringify({ observed, checks, lanAvailable: hasLan, tvGone, pageProblems }),
  );
  return Object.values(checks).every(Boolean);
}

/**
 * The second smoke run, on the folder the first one left: the app starts again and, with nothing done, the campaign
 * that was open is open again, with its content, and the library is not in the way.
 */
async function runRestartSmokeTest(
  window: BrowserWindow,
  expectedOrigin: string,
): Promise<boolean> {
  const pageProblems = watchPageProblems(window);
  await new Promise<void>((resolve) => window.webContents.once('did-finish-load', () => resolve()));
  const observed = (await window.webContents.executeJavaScript(`
    (async () => {
      const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
      const until = async (test) => { for (let i = 0; i < 80 && !test(); i++) await wait(100); return test(); };
      const el = (id) => document.querySelector('[data-testid="' + id + '"]');
      await until(() => el('nav-campaign') || el('campaign-library'));
      // The console reopens on the Campaign manager; the open campaign's name is on the campaign page.
      el('nav-campaign')?.click();
      await until(() => el('open-campaign') || el('campaign-library'));
      const campaigns = await (await fetch('/api/v1/campaigns', { headers: { 'x-view': 'gm' } })).json();
      const scope = '/api/v1/campaigns/' + (campaigns.data.find((entry) => entry.open)?.id ?? 'none');
      const maps = await (await fetch(scope + '/maps', { headers: { 'x-view': 'gm' } })).json();
      const seen = {
        origin: location.origin,
        openName: el('open-campaign')?.textContent ?? null,
        library: !!el('campaign-library'),
        studio: !!el('nav-maps'),
        startDisabled: el('session-start')?.disabled ?? null,
        mapNames: (maps.data?.dungeons ?? []).flatMap((d) => d.maps.map((m) => m.name)),
        paneLayout: await window.innBoard?.paneLayout.load(),
      };
      // Last, as it opens the copy: the proof that this build carries both demo exports (ADR-038, amendment).
      const demoStatuses = [];
      for (const language of ['en', 'it']) {
        const demo = await fetch('/api/v1/campaigns/demo', {
          method: 'POST',
          headers: { 'x-view': 'gm', 'content-type': 'application/json' },
          body: JSON.stringify({ language }),
        });
        demoStatuses.push(demo.status);
      }
      return { ...seen, demoStatuses };
    })()
  `)) as {
    demoStatuses: number[];
    origin: string;
    openName: string | null;
    library: boolean;
    studio: boolean;
    startDisabled: boolean | null;
    mapNames: string[];
    paneLayout: string | null;
  };
  const checks: Record<string, boolean> = {
    sameOriginAsBackend: observed.origin === expectedOrigin,
    reopenedTheCampaign: observed.openName?.includes('Smoke campaign') === true,
    notOnTheLibrary: !observed.library && observed.studio,
    canStartASession: observed.startDisabled === false,
    contentCameBack: observed.mapNames.includes('Smoke map'),
    // The pane layout is the application's own file, so it is still there after the app has been closed (§9.4.1).
    paneLayoutCameBack: observed.paneLayout === SMOKE_LAYOUT,
    demoCopied: observed.demoStatuses.join() === '201,201',
    noPageErrors: pageProblems.length === 0,
  };
  console.log('SMOKE_RESULT ' + JSON.stringify({ restart: true, observed, checks, pageProblems }));
  return Object.values(checks).every(Boolean);
}

async function bootstrap(): Promise<void> {
  if (!app.requestSingleInstanceLock()) {
    // A second instance would fight the first for the database.
    app.quit();
    return;
  }
  await app.whenReady();

  // Nothing in this app needs a browser permission (camera, location, notifications, …).
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) =>
    callback(false),
  );

  server = await startServer(configFor());
  const pageUrl = devServerUrl ?? server.url;
  const trustedOrigins = [originOf(pageUrl), originOf(server.url)].filter(
    (o): o is string => o !== null,
  );

  ipcMain.handle(IPC.getInfo, (event): AppInfo => {
    if (!isTrustedSender(event.senderFrame?.url, trustedOrigins))
      throw new Error('Untrusted IPC sender.');
    return { version: app.getVersion(), platform: process.platform, mode: 'PLANNING' };
  });

  tvWindows = new TvWindows({
    baseUrl: server.url,
    fetch,
    createWindow: createTvWindow,
  });
  ipcMain.handle(IPC.openTvWindow, async (event, request: OpenTvWindowRequest) => {
    if (!isTrustedSender(event.senderFrame?.url, trustedOrigins))
      throw new Error('Untrusted IPC sender.');
    if (
      typeof request?.code !== 'string' ||
      (request.label !== null && typeof request.label !== 'string')
    )
      throw new Error('Bad request.');
    return tvWindows!.open({ code: request.code, label: request.label });
  });

  const window = createWindow(pageUrl);
  const bundle = process.platform === 'darwin' ? bundlePathOf(process.execPath) : null;
  const mac =
    bundle !== null && bundleReplaceable(bundle)
      ? createMacInstaller({
          version: app.getVersion(),
          arch: process.arch,
          pid: process.pid,
          bundle,
          dir: join(app.getPath('userData'), 'update'),
          // A shell cannot read inside the asar archive: electron-builder unpacks the script.
          script: join(__dirname, 'swap-update.sh').replace('app.asar', 'app.asar.unpacked'),
          publicKey: UPDATE_PUBLIC_KEY,
        })
      : null;
  const updates = new Updates(
    autoUpdater,
    process.platform,
    join(app.getPath('userData'), 'update-check'),
    () => {
      if (!window.isDestroyed()) window.webContents.send(IPC.updateChanged);
    },
    mac,
  );
  app.on('before-quit', () => updates.beforeQuit());
  app.on('will-quit', () => updates.willQuit());
  ipcMain.handle(IPC.updateState, (event) => {
    if (!isTrustedSender(event.senderFrame?.url, trustedOrigins))
      throw new Error('Untrusted IPC sender.');
    return updates.state();
  });
  ipcMain.handle(IPC.setUpdateCheck, (event, enabled: unknown) => {
    if (!isTrustedSender(event.senderFrame?.url, trustedOrigins))
      throw new Error('Untrusted IPC sender.');
    if (typeof enabled !== 'boolean') throw new Error('Bad request.');
    updates.setEnabled(enabled);
  });
  ipcMain.handle(IPC.openDownloadPage, (event) => {
    if (!isTrustedSender(event.senderFrame?.url, trustedOrigins))
      throw new Error('Untrusted IPC sender.');
    return shell.openExternal(LANDING_PAGE);
  });
  ipcMain.handle(IPC.restartToUpdate, async (event) => {
    if (!isTrustedSender(event.senderFrame?.url, trustedOrigins))
      throw new Error('Untrusted IPC sender.');
    if (!updates.mayRestart(server?.session.mode() === 'SESSION')) return;
    quitApproved = true;
    // Closed and unlocked first: the updater may start the new app before this one has gone.
    await shutdown().catch((error: unknown) => console.error('Closing to update failed:', error));
    app.releaseSingleInstanceLock();
    updates.restart();
    // An installer that fails only reports an error: without this the window would stay, with no server behind it.
    app.quit();
  });
  // Closing the window is quitting: it asks first during a session, and a no keeps the window open.
  window.on('close', (event) => {
    if (quitApproved || smoke) return;
    event.preventDefault();
    requestQuit(window);
  });
  // The GM's pane layout belongs to this installation, not to a campaign: one file in the application's folder.
  const paneLayoutFile = join(app.getPath('userData'), 'pane-layout.json');
  ipcMain.handle(IPC.loadPaneLayout, (event): string | null => {
    if (!isTrustedSender(event.senderFrame?.url, trustedOrigins))
      throw new Error('Untrusted IPC sender.');
    return readLayoutFile(paneLayoutFile);
  });
  ipcMain.handle(IPC.savePaneLayout, (event, text: unknown): void => {
    if (!isTrustedSender(event.senderFrame?.url, trustedOrigins))
      throw new Error('Untrusted IPC sender.');
    if (typeof text !== 'string') throw new Error('The layout must be text.');
    writeLayoutFile(paneLayoutFile, text);
  });
  ipcMain.handle(IPC.pickFolder, async (event): Promise<string | null> => {
    if (!isTrustedSender(event.senderFrame?.url, trustedOrigins))
      throw new Error('Untrusted IPC sender.');
    const picked = await dialog.showOpenDialog(window, { properties: ['openDirectory'] });
    return picked.canceled || picked.filePaths.length === 0 ? null : (picked.filePaths[0] ?? null);
  });
  app.on('second-instance', () => {
    if (window.isMinimized()) window.restore();
    window.focus();
  });

  if (smoke) {
    const origin = originOf(pageUrl) ?? '';
    const ok = smokeRestart
      ? await runRestartSmokeTest(window, origin)
      : await runSmokeTest(window, origin);
    // Stopped properly, as a quit does, so the campaign stays the open one and its lock is let go.
    await server?.close().catch(() => undefined);
    server = null;
    app.exit(ok ? 0 : 1);
    return;
  }
  updates.check();
}

/** Stops the server and the TV window. */
async function shutdown(): Promise<void> {
  quitting = true;
  const closing = server;
  server = null;
  // The TV window is disconnected while the server is still there to hear it.
  const windows = tvWindows;
  tvWindows = null;
  await windows?.dispose().catch(() => undefined);
  await closing?.close();
}

// Closing the last window ends the app, and with it the server: nothing is left running.
app.on('window-all-closed', () => app.quit());

app.on('before-quit', (event) => {
  if (quitting || server === null) return;
  event.preventDefault();
  if (!quitApproved && !smoke) {
    // Cmd+Q and the dock's Quit come here without the window closing first.
    requestQuit(BrowserWindow.getAllWindows()[0] ?? null);
    return;
  }
  void shutdown().finally(() => app.quit());
});

bootstrap().catch((error: unknown) => {
  console.error('InnBoard failed to start:', error);
  app.exit(1);
});
