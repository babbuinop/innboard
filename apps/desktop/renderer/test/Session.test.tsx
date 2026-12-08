// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ApiError, type Api } from '@innboard/client';
import { App } from '../src/App.js';
import type { PaneStore } from '../src/usePaneLayout.js';
import {
  fakeApi,
  fakeGmRealtime,
  fakeMapEngine,
  gmArea,
  gmDevice,
  gmDungeon,
  gmMap,
  gmMaps,
  gmModule,
  OPEN_CAMPAIGN,
  stubHealth,
  withLocale,
} from './support/testing.js';

/*
 * The console's Session mode (DESIGN_SYSTEM §9.4.1): the map on the table in the whole window, rooms revealed by
 * clicking them, session controls top right, and floating panes opened from a dock. The server is played by the
 * fake realtime and API, and the map engine by a double (drawing needs WebGL).
 */

beforeEach(() => stubHealth((impl) => vi.stubGlobal('fetch', impl)));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const LIVE = gmModule({
  mode: 'SESSION',
  lan: [{ address: '192.168.1.50', port: 47821, url: 'http://192.168.1.50:47821' }],
});

function mount(api: Api = fakeApi(), paneStore?: PaneStore) {
  const rt = fakeGmRealtime();
  const engine = fakeMapEngine();
  render(
    withLocale(
      'en',
      <App api={api} realtime={rt.realtime} createMapView={engine.create} paneStore={paneStore} />,
    ),
  );
  /** The snapshot the server sends: whether the table is open, the maps and the tokens. */
  let revision = 0;
  const snapshot = (modules: Record<string, unknown>) =>
    act(() =>
      rt.state.options!.onSnapshot({
        revision: ++revision,
        view: 'gm',
        modules: { devices: LIVE, campaign: OPEN_CAMPAIGN, ...modules },
      }),
    );
  return { ...rt, engine, snapshot };
}

/** A console already in Session mode, on the table the given snapshot describes. */
function inSession(modules: Record<string, unknown> = {}, api?: Api, paneStore?: PaneStore) {
  const mounted = mount(api, paneStore);
  mounted.snapshot(modules);
  fireEvent.click(screen.getByTestId('session-back'));
  return mounted;
}

const rail = () => screen.queryByRole('navigation', { name: 'Console' });

/** What the map view reports when the GM clicks a room on the map. */
const tapArea = (engine: ReturnType<typeof fakeMapEngine>, id: string) =>
  act(() => engine.state.options!.onAreaTap!(id));

const IMAGE_MAPS = gmMaps({
  activeMapId: 'm-1',
  dungeons: [
    gmDungeon({
      maps: [
        gmMap({
          // 70 px squares starting 5 px in: the rectangles below are worked out by hand from that grid.
          grid: { enabled: true, cellSize: 70, offsetX: 5, offsetY: 10 },
          areas: [
            gmArea({ id: 'a-1', column: 6, row: 2, width: 4, height: 3, hidden: true }),
            gmArea({ id: 'a-2', column: 0, row: 0, width: 2, height: 1, hidden: false }),
          ],
        }),
      ],
    }),
  ],
});

const DRAWN_MAPS = gmMaps({
  activeMapId: 'm-9',
  dungeons: [
    gmDungeon({
      maps: [
        gmMap({
          id: 'm-9',
          source: 'DRAWING',
          originalUrl: '/api/v1/maps/m-9/drawing.svg?k=1',
          drawn: {
            rooms: [
              {
                id: 'cellar',
                label: 'Cellar',
                revealed: false,
                rects: [
                  { x: 40, y: 40, width: 120, height: 80 },
                  { x: 160, y: 40, width: 40, height: 40 },
                ],
              },
              {
                id: 'stair',
                label: 'Stair',
                revealed: true,
                rects: [{ x: 40, y: 200, width: 80, height: 80 }],
              },
            ],
            overlays: [],
            options: { grid: true, coords: true, lights: true },
          },
        }),
      ],
    }),
  ],
});

describe('rooms on the session map', () => {
  it('are clickable on an image map: each area where the calibrated grid puts it', async () => {
    const { engine } = inSession({ maps: IMAGE_MAPS });
    await waitFor(() => expect(engine.lastMap()).toBeTruthy());
    expect(engine.lastMap()!.tapTargets).toEqual([
      { id: 'a-1', x: 425, y: 150, width: 280, height: 210 },
      { id: 'a-2', x: 5, y: 10, width: 140, height: 70 },
    ]);
  });

  it('reveals a hidden area when it is clicked, and hides it when it is clicked again', async () => {
    const patchArea = vi.fn().mockResolvedValue(undefined);
    const { engine, snapshot } = inSession({ maps: IMAGE_MAPS }, fakeApi({ patchArea }));
    await waitFor(() => expect(engine.lastMap()).toBeTruthy());
    await tapArea(engine, 'a-1');
    expect(patchArea).toHaveBeenLastCalledWith('a-1', { hidden: false });

    const [dungeon] = IMAGE_MAPS.dungeons;
    const [map] = dungeon!.maps;
    snapshot({
      maps: {
        ...IMAGE_MAPS,
        dungeons: [
          {
            ...dungeon!,
            maps: [{ ...map!, areas: map!.areas.map((a) => ({ ...a, hidden: false })) }],
          },
        ],
      },
    });
    await tapArea(engine, 'a-1');
    expect(patchArea).toHaveBeenLastCalledWith('a-1', { hidden: true });
    expect(patchArea).toHaveBeenCalledTimes(2);
  });

  it('are the drawing’s own on a drawn map, one tap target for every part of a room', async () => {
    const patchDrawn = vi.fn().mockResolvedValue(undefined);
    const { engine } = inSession({ maps: DRAWN_MAPS }, fakeApi({ patchDrawn }));
    await waitFor(() => expect(engine.lastMap()).toBeTruthy());
    expect(engine.lastMap()!.tapTargets).toEqual([
      { id: 'cellar', x: 40, y: 40, width: 120, height: 80 },
      { id: 'cellar', x: 160, y: 40, width: 40, height: 40 },
      { id: 'stair', x: 40, y: 200, width: 80, height: 80 },
    ]);
    await tapArea(engine, 'cellar');
    expect(patchDrawn).toHaveBeenLastCalledWith('m-9', { revealed: { cellar: true } });
    await tapArea(engine, 'stair');
    expect(patchDrawn).toHaveBeenLastCalledWith('m-9', { revealed: { stair: false } });
  });

  it('have no list of switches next to the map', () => {
    inSession({ maps: DRAWN_MAPS });
    expect(screen.getByTestId('session-mode').textContent).not.toContain('Cellar');
  });

  it('leave the map alone while panes are moved: only a change of the map redraws it', async () => {
    const { engine } = inSession({ maps: IMAGE_MAPS });
    await waitFor(() => expect(engine.lastMap()).toBeTruthy());
    const drawn = engine.state.maps.length;
    drag('pane-grab-tokens', { x: 120, y: -40 });
    fireEvent.click(dockButton('Devices'));
    expect(engine.state.maps).toHaveLength(drawn);
  });

  it('say why the server refused a tap', async () => {
    const patchArea = vi.fn().mockRejectedValue(new ApiError(404, 'NOT_FOUND'));
    const { engine } = inSession({ maps: IMAGE_MAPS }, fakeApi({ patchArea }));
    await waitFor(() => expect(engine.lastMap()).toBeTruthy());
    await tapArea(engine, 'a-1');
    await screen.findByTestId('gm-error');
  });
});

describe('Session mode', () => {
  it('is where Start session lands, with the map on the table in the whole window; End session returns to Planning', async () => {
    const startSession = vi.fn().mockResolvedValue({ mode: 'SESSION', addresses: [] });
    const stopSession = vi.fn().mockResolvedValue({ mode: 'PLANNING', addresses: [] });
    const { snapshot, engine } = mount(fakeApi({ startSession, stopSession }));
    snapshot({ devices: gmModule(), maps: gmMaps({ activeMapId: 'm-1' }) });
    fireEvent.click(screen.getByTestId('session-start'));
    await waitFor(() => expect(startSession).toHaveBeenCalledOnce());
    snapshot({ maps: gmMaps({ activeMapId: 'm-1' }) });

    const session = screen.getByTestId('session-mode');
    expect(rail()).toBeNull();
    expect(screen.queryByTestId('console-topbar')).toBeNull();
    await waitFor(() => expect(engine.lastMap()?.imageUrl).toContain('/maps/m-1/'));
    expect(engine.state.options!.mode).toBe('gm');
    expect(within(session).getByTestId('session-map').classList.contains('inset-0')).toBe(true);
    expect(within(session).getByTestId('lan-url').textContent).toContain(
      'http://192.168.1.50:47821',
    );

    fireEvent.click(within(session).getByTestId('session-end'));
    await waitFor(() => expect(stopSession).toHaveBeenCalledOnce());
    snapshot({ devices: gmModule() });
    expect(screen.queryByTestId('session-mode')).toBeNull();
    expect(screen.getByTestId('console-mode').textContent).toBe('Planning');
    expect(rail()).toBeTruthy();
    expect(screen.getByTestId('session-start')).toBeTruthy();
  });

  it('reaches Planning from the menu button without ending the session', () => {
    const stopSession = vi.fn();
    inSession({ maps: gmMaps({ activeMapId: 'm-1' }) }, fakeApi({ stopSession }));
    const menu = () => screen.getByRole('button', { name: 'Menu' });
    expect(menu().getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(menu());
    expect(rail()).toBeTruthy();
    expect(screen.getByTestId('session-mode').closest('[inert]')).toBeTruthy();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(rail()).toBeNull();
    expect(screen.getByTestId('session-mode').closest('[inert]')).toBeNull();
    expect(document.activeElement).toBe(menu());

    fireEvent.click(menu());
    fireEvent.click(within(rail()!).getByRole('button', { name: 'Library' }));
    expect(screen.queryByTestId('session-mode')).toBeNull();
    expect(screen.getByRole('heading', { level: 1, name: 'Campaign library' })).toBeTruthy();
    fireEvent.click(screen.getByTestId('session-back'));
    expect(screen.getByTestId('session-mode')).toBeTruthy();
    expect(stopSession).not.toHaveBeenCalled();
  });

  it('covers at once with the Cover button, and with Esc twice', () => {
    inSession();
    fireEvent.click(screen.getByTestId('curtain-button'));
    fireEvent.click(screen.getByTestId('curtain'));
    expect(screen.queryByTestId('curtain')).toBeNull();
    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.getByTestId('curtain')).toBeTruthy();
  });

  it('opens the TV window from the session controls: asks the server for a code, hands it to the app', async () => {
    const openTvWindow = vi.fn(async () => 'opened');
    vi.stubGlobal('innBoard', { getInfo: vi.fn(), pickFolder: vi.fn(), openTvWindow });
    const localTvCode = vi.fn(async () => ({
      code: 'one-time',
      expiresAt: '2026-12-01T20:01:00.000Z',
    }));
    inSession({}, fakeApi({ localTvCode }));

    const button = within(screen.getByTestId('session-controls')).getByTestId('open-tv-window');
    expect(button.textContent).toBe('Open TV window');
    fireEvent.click(button);
    await waitFor(() => expect(openTvWindow).toHaveBeenCalledTimes(1));
    expect(localTvCode).toHaveBeenCalledTimes(1);
    expect(openTvWindow).toHaveBeenCalledWith({ code: 'one-time', label: 'TV on this computer' });

    // A second click asks again: the app brings the open window to the front and ignores the new code.
    fireEvent.click(button);
    await waitFor(() => expect(openTvWindow).toHaveBeenCalledTimes(2));
  });

  it('says why when the server refuses, and opens nothing', async () => {
    const openTvWindow = vi.fn();
    vi.stubGlobal('innBoard', { getInfo: vi.fn(), pickFolder: vi.fn(), openTvWindow });
    inSession(
      {},
      fakeApi({ localTvCode: async () => Promise.reject(new ApiError(403, 'FORBIDDEN')) }),
    );
    fireEvent.click(screen.getByTestId('open-tv-window'));
    await waitFor(() => expect(screen.getByTestId('gm-error')).toBeTruthy());
    expect(openTvWindow).not.toHaveBeenCalled();
  });

  it('shows no Open TV window in a plain browser, where the app is not there to open it', () => {
    inSession();
    expect(screen.queryByTestId('open-tv-window')).toBeNull();
  });

  it('says nothing is on the table, and where to choose a map', () => {
    inSession({ maps: gmMaps({ activeMapId: null }) });
    expect(screen.getByTestId('session-map').textContent).toBe(
      'Nothing to edit. Choose a map in the Table pane.',
    );
  });
});

const PANE_NAMES = ['Table', 'Tokens and PCs', 'Handouts', 'Devices'] as const;
const dock = () => screen.getByRole('toolbar', { name: 'Panes' });
const dockButton = (name: string) =>
  within(dock()).getByRole('button', { name: new RegExp('^' + name) });
const pane = (id: string) => screen.getByTestId(`pane-${id}`);
const openPanes = () =>
  ['table', 'tokens', 'handouts', 'devices'].filter((id) => screen.queryByTestId(`pane-${id}`));
/** Where a pane is, as the page places it. */
const place = (id: string) => {
  const { left, top, width, height } = pane(id).style;
  return {
    x: parseFloat(left),
    y: parseFloat(top),
    width: parseFloat(width),
    height: height ? parseFloat(height) : undefined,
  };
};
const depth = (id: string) => Number(pane(id).style.zIndex);

/** A pointer event with a position, which jsdom has no constructor for. */
function pointer(element: Element, type: string, x: number, y: number) {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y });
  Object.defineProperty(event, 'pointerId', { value: 7 });
  fireEvent(element, event);
}
function drag(testId: string, by: { x: number; y: number }, end = 'pointerup') {
  const handle = screen.getByTestId(testId);
  pointer(handle, 'pointerdown', 500, 300);
  pointer(handle, 'pointermove', 500 + by.x, 300 + by.y);
  pointer(handle, end, 500 + by.x, 300 + by.y);
}
function resizeWindow(width: number, height: number) {
  act(() => {
    Object.assign(window, { innerWidth: width, innerHeight: height });
    window.dispatchEvent(new Event('resize'));
  });
}

describe('the dock and its floating panes', () => {
  beforeEach(() => resizeWindow(1024, 768));

  it('shows and hides each pane from the dock, any number at once', () => {
    inSession();
    expect(openPanes()).toEqual(['table', 'tokens']);
    expect(PANE_NAMES.map((name) => dockButton(name).getAttribute('aria-pressed'))).toEqual([
      'true',
      'true',
      'false',
      'false',
    ]);
    fireEvent.click(dockButton('Handouts'));
    fireEvent.click(dockButton('Devices'));
    expect(openPanes()).toEqual(['table', 'tokens', 'handouts', 'devices']);
    fireEvent.click(dockButton('Table'));
    expect(openPanes()).toEqual(['tokens', 'handouts', 'devices']);
    for (const name of PANE_NAMES.slice(1))
      expect(screen.getByRole('region', { name }), name).toBeTruthy();
  });

  it('closes a pane from its own title bar', () => {
    inSession();
    fireEvent.click(screen.getByRole('button', { name: 'Close Tokens and PCs' }));
    expect(openPanes()).toEqual(['table']);
    expect(dockButton('Tokens and PCs').getAttribute('aria-pressed')).toBe('false');
  });

  it('moves a pane by its title bar, and lets go where the pointer does', () => {
    inSession();
    const before = place('tokens');
    drag('pane-grab-tokens', { x: 200, y: -100 });
    expect(place('tokens')).toEqual({ ...before, x: before.x + 200, y: before.y - 100 });
    pointer(screen.getByTestId('pane-grab-tokens'), 'pointermove', 0, 0);
    expect(place('tokens').x).toBe(before.x + 200);
  });

  it('lets go when the system takes the pointer away', () => {
    inSession();
    const before = place('tokens');
    drag('pane-grab-tokens', { x: 100, y: -50 }, 'pointercancel');
    pointer(screen.getByTestId('pane-grab-tokens'), 'pointermove', 0, 0);
    expect(place('tokens')).toEqual({ ...before, x: before.x + 100, y: before.y - 50 });
  });

  it('does not move a pane when its close button is pressed and dragged', () => {
    inSession();
    const before = place('tokens');
    const close = screen.getByRole('button', { name: 'Close Tokens and PCs' });
    pointer(close, 'pointerdown', 500, 300);
    pointer(screen.getByTestId('pane-grab-tokens'), 'pointermove', 700, 300);
    expect(place('tokens')).toEqual(before);
  });

  it('resizes a pane by the grip in its corner', () => {
    inSession();
    const before = place('tokens');
    drag('pane-grip-tokens', { x: 60, y: -40 });
    expect(place('tokens')).toEqual({
      ...before,
      width: before.width + 60,
      height: before.height! - 40,
    });
  });

  it('brings the pane touched last to the front, and the dock stays above them all', () => {
    inSession();
    expect(depth('table')).toBeGreaterThan(depth('tokens'));
    pointer(within(pane('tokens')).getByRole('heading', { level: 2 }), 'pointerdown', 20, 20);
    expect(depth('tokens')).toBeGreaterThan(depth('table'));
    fireEvent.click(dockButton('Devices'));
    expect(depth('devices')).toBeGreaterThan(depth('tokens'));
    // The dock and the session controls are on layer 30; every pane is under it.
    expect(dock().classList.contains('z-30')).toBe(true);
    for (const id of openPanes()) expect(depth(id), id).toBeLessThan(30);
  });

  it('pulls a pane dragged off screen back, clear of the dock', () => {
    inSession();
    drag('pane-grab-tokens', { x: 5000, y: 5000 });
    const { x, y, width, height } = place('tokens');
    expect(x + width).toBe(1024);
    expect(y + height!).toBe(768 - 88);
  });

  it('pulls the panes back when the window shrinks, and puts them back when it grows again', () => {
    inSession();
    drag('pane-grab-tokens', { x: 5000, y: 0 });
    const wide = place('tokens');
    resizeWindow(600, 500);
    const { x, y, width, height } = place('tokens');
    expect(x + width).toBeLessThanOrEqual(600);
    expect(y + height!).toBeLessThanOrEqual(500 - 88);
    resizeWindow(1024, 768);
    expect(place('tokens')).toEqual(wide);
  });

  it('keeps a pane that fits its content above the dock', () => {
    inSession();
    fireEvent.click(dockButton('Devices'));
    const { y, height } = place('devices');
    expect(height).toBeUndefined();
    expect(parseFloat(pane('devices').style.maxHeight)).toBe(768 - 88 - y);
  });

  it('leaves the panes where they were after a visit to Planning', () => {
    inSession();
    fireEvent.click(dockButton('Table'));
    drag('pane-grab-tokens', { x: 150, y: -60 });
    const moved = place('tokens');
    fireEvent.click(screen.getByRole('button', { name: 'Menu' }));
    fireEvent.click(within(rail()!).getByRole('button', { name: 'Library' }));
    fireEvent.click(screen.getByTestId('session-back'));
    expect(openPanes()).toEqual(['tokens']);
    expect(place('tokens')).toEqual(moved);
  });

  it('gives the dock, each close button and each resize grip a 44 px target', () => {
    inSession();
    for (const button of within(dock()).getAllByRole('button'))
      expect(button.className).toContain('min-h-11');
    for (const id of openPanes()) {
      const name = PANE_NAMES[['table', 'tokens', 'handouts', 'devices'].indexOf(id)]!;
      expect(screen.getByRole('button', { name: `Close ${name}` }).className).toContain('size-11');
      const grip = screen.getByTestId(`pane-grip-${id}`);
      expect(grip.classList.contains('size-11') && grip.classList.contains('touch-none')).toBe(
        true,
      );
      expect(screen.getByTestId(`pane-grab-${id}`).classList.contains('touch-none')).toBe(true);
    }
  });
});

/** The application's file, played by a variable: what the bridge keeps between two runs of the console. */
function fakePaneStore(kept: string | null = null) {
  const store = {
    kept,
    saves: 0,
    load: vi.fn(() => Promise.resolve(store.kept)),
    save: vi.fn((text: string) => {
      store.kept = text;
      store.saves += 1;
      return Promise.resolve();
    }),
  };
  return store;
}

describe('the pane layout is remembered between evenings', () => {
  beforeEach(() => resizeWindow(1024, 768));

  /** What the GM sees of the panes now, once whatever was kept has been read. */
  const layoutNow = () => ({
    open: openPanes(),
    tokens: place('tokens'),
  });

  it('puts the panes where they were left, after the app is closed and opened again', async () => {
    const store = fakePaneStore();
    inSession({}, undefined, store);
    fireEvent.click(dockButton('Handouts'));
    fireEvent.click(screen.getByRole('button', { name: 'Close Table' }));
    drag('pane-grab-tokens', { x: 150, y: -60 });
    drag('pane-grip-tokens', { x: 40, y: 30 });
    const left = layoutNow();
    await waitFor(() => expect(store.saves).toBeGreaterThan(0));

    cleanup(); // the evening ends and the app quits
    inSession({}, undefined, store);
    await waitFor(() => expect(openPanes()).toEqual(left.open));
    expect(place('tokens')).toEqual(left.tokens);
  });

  it('keeps nothing in browser storage', async () => {
    const store = fakePaneStore();
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    inSession({}, undefined, store);
    drag('pane-grab-tokens', { x: 150, y: -60 });
    await waitFor(() => expect(store.saves).toBeGreaterThan(0));
    expect(setItem.mock.calls.filter(([key]) => /pane|layout/i.test(String(key)))).toEqual([]);
    setItem.mockRestore();
  });

  it('starts from the default layout when nothing was kept, or what was kept is corrupt', async () => {
    inSession({}, undefined, fakePaneStore());
    const first = layoutNow();
    cleanup();
    for (const kept of ['{"version":1,"layout":', '{"version":1,"layout":{"open":["x"]}}', '[]']) {
      const store = fakePaneStore(kept);
      inSession({}, undefined, store);
      await waitFor(() => expect(store.load).toHaveBeenCalled());
      expect(layoutNow()).toEqual(first);
      cleanup();
    }
  });

  it('starts from the default layout when the file cannot be read at all', async () => {
    const store = fakePaneStore();
    store.load.mockRejectedValue(new Error('EACCES'));
    inSession({}, undefined, store);
    await waitFor(() => expect(store.load).toHaveBeenCalled());
    expect(openPanes()).toEqual(['table', 'tokens']);
  });

  it('pulls a kept layout bigger than the window back on screen', async () => {
    const big = fakePaneStore();
    resizeWindow(1600, 1200);
    inSession({}, undefined, big);
    drag('pane-grab-tokens', { x: 900, y: 600 });
    await waitFor(() => expect(big.saves).toBeGreaterThan(0));
    cleanup();

    resizeWindow(1024, 768);
    inSession({}, undefined, big);
    await waitFor(() => expect(big.load).toHaveBeenCalled());
    const { x, y, width, height } = place('tokens');
    expect(x + width).toBeLessThanOrEqual(1024);
    expect(y + (height ?? 0)).toBeLessThanOrEqual(768 - 88);
  });

  it('does not write a layout the GM has moved away from and back again before it was saved', async () => {
    const store = fakePaneStore();
    inSession({}, undefined, store);
    drag('pane-grab-tokens', { x: 150, y: -60 });
    await waitFor(() => expect(store.saves).toBe(1));
    const kept = store.kept;
    cleanup();

    inSession({}, undefined, store);
    await waitFor(() => expect(store.load).toHaveBeenCalledTimes(2));
    await act(async () => undefined);
    drag('pane-grab-tokens', { x: 80, y: 20 });
    drag('pane-grab-tokens', { x: -80, y: -20 });
    cleanup(); // closed before the pause that would have written it
    expect(store.saves).toBe(1);
    expect(store.kept).toBe(kept);
  });

  it('goes on when the layout cannot be kept', async () => {
    const store = fakePaneStore();
    store.save.mockRejectedValue(new Error('ENOSPC'));
    inSession({}, undefined, store);
    drag('pane-grab-tokens', { x: 150, y: -60 });
    await waitFor(() => expect(store.save).toHaveBeenCalled());
    expect(openPanes()).toEqual(['table', 'tokens']);
  });

  it('keeps the layout the GM is making when the old one arrives late', async () => {
    const old = fakePaneStore();
    inSession({}, undefined, old);
    drag('pane-grab-tokens', { x: 150, y: -60 });
    await waitFor(() => expect(old.saves).toBeGreaterThan(0));
    cleanup();

    const late = fakePaneStore(old.kept);
    let arrive: (text: string | null) => void = () => undefined;
    late.load.mockReturnValue(new Promise((resolve) => (arrive = resolve)));
    inSession({}, undefined, late);
    fireEvent.click(dockButton('Handouts'));
    arrive(old.kept);
    await act(async () => undefined);
    expect(openPanes()).toContain('handouts');
  });
});

const TOKENS = {
  definitions: [
    {
      id: 'def-g',
      name: 'Goblin',
      glyph: 'G',
      color: '#b23a3a',
      characterId: null,
      nameOnTv: false,
      placed: 2,
    },
  ],
  instances: [1, 2].map((n) => ({
    id: `t-${n}`,
    definitionId: 'def-g',
    mapId: 'm-1',
    number: n,
    label: `Goblin ${n}`,
    column: n,
    row: 0,
    hidden: n === 2,
  })),
};

const TWO_DUNGEONS = gmMaps({
  activeMapId: 'm-1',
  dungeons: [
    gmDungeon({
      maps: [gmMap({ id: 'm-1', name: 'Gate hall' }), gmMap({ id: 'm-2', name: 'Well' })],
    }),
    gmDungeon({ id: 'd-2', name: 'Sunken mill', maps: [gmMap({ id: 'm-3', name: 'Wheel room' })] }),
  ],
});

const inPane = (id: string) => within(pane(id));
const button = (id: string, name: string | RegExp) => inPane(id).getByRole('button', { name });
const pressed = (id: string, name: string | RegExp) =>
  button(id, name).getAttribute('aria-pressed');

describe('the Table pane', () => {
  it('lists the maps of every dungeon and opens one for editing without showing it', () => {
    const showMap = vi.fn().mockResolvedValue(undefined);
    inSession({ maps: TWO_DUNGEONS }, fakeApi({ showMap }));
    for (const name of ['Lich crypt', 'Sunken mill'])
      expect(inPane('table').getByRole('heading', { name })).toBeTruthy();
    expect(pressed('table', /Gate hall/)).toBe('true');
    expect(button('table', /Gate hall/).textContent).toContain('On the table');
    expect(pressed('table', /Well/)).toBe('false');
    fireEvent.click(button('table', /Wheel room/));
    expect(showMap).not.toHaveBeenCalled();
    // The map being edited moves on; the one on the table, and its badge, stay.
    expect(pressed('table', /Wheel room/)).toBe('true');
    expect(pressed('table', /Gate hall/)).toBe('false');
    expect(button('table', /Gate hall/).textContent).toContain('On the table');
    expect(screen.getByTestId('table-badge').textContent).toContain('On the table: Gate hall');
  });

  it('shows the map being edited with the toggle, and takes it off with the same toggle', async () => {
    const showMap = vi.fn().mockResolvedValue(undefined);
    const { snapshot } = inSession({ maps: TWO_DUNGEONS }, fakeApi({ showMap }));
    const toggle = () => screen.getByTestId('show-on-table') as HTMLButtonElement;
    expect(toggle().getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(button('table', /Wheel room/));
    expect(toggle().getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(toggle());
    expect(showMap).toHaveBeenLastCalledWith('m-3');
    await waitFor(() => expect(toggle().disabled).toBe(false));
    snapshot({ maps: { ...TWO_DUNGEONS, activeMapId: 'm-3' } });
    expect(toggle().getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('table-badge').textContent).toContain('On the table: Wheel room');
    fireEvent.click(toggle());
    expect(showMap).toHaveBeenLastCalledWith(null);
  });

  it('clears the table, only while something is on it', () => {
    const showMap = vi.fn().mockResolvedValue(undefined);
    const { snapshot } = inSession({ maps: TWO_DUNGEONS }, fakeApi({ showMap }));
    fireEvent.click(button('table', 'Clear the table'));
    expect(showMap).toHaveBeenCalledExactlyOnceWith(null);
    snapshot({ maps: { ...TWO_DUNGEONS, activeMapId: null } });
    expect((button('table', 'Clear the table') as HTMLButtonElement).disabled).toBe(true);
  });

  it('draws the grid or not, on this console only', async () => {
    const { engine } = inSession({ maps: TWO_DUNGEONS });
    await waitFor(() => expect(engine.lastMap()).toBeTruthy());
    expect(pressed('table', 'Grid')).toBe('true');
    fireEvent.click(button('table', 'Grid'));
    await waitFor(() => expect(engine.state.grid).toBe(false));
    expect(pressed('table', 'Grid')).toBe('false');
  });

  it('shows the map as the players see it: their picture, what is hidden covered, no hidden token', async () => {
    const maps = gmMaps({
      activeMapId: 'm-1',
      dungeons: [
        gmDungeon({
          maps: [
            gmMap({
              hasPlayerVersion: true,
              playerUrl: '/api/v1/maps/m-1/image?variant=player',
              areas: [
                gmArea({ id: 'a-1', column: 6, row: 2, width: 4, height: 3, hidden: true }),
                gmArea({ id: 'a-2', column: 0, row: 0, width: 2, height: 1, hidden: false }),
              ],
            }),
          ],
        }),
      ],
    });
    const { engine } = inSession({ maps, tokens: TOKENS });
    await waitFor(() => expect(engine.lastMap()?.tokens).toHaveLength(2));
    expect(engine.lastMap()!.areas).toHaveLength(2);
    expect(engine.lastMap()!.covers ?? []).toEqual([]);

    fireEvent.click(button('table', 'Player view'));
    await waitFor(() => expect(engine.lastMap()!.imageUrl).toContain('variant=player'));
    const seen = engine.lastMap()!;
    expect(seen.covers).toEqual([{ column: 6, row: 2, width: 4, height: 3 }]);
    expect(seen.areas).toEqual([]);
    expect(seen.tokens!.map((token) => token.label)).toEqual(['Goblin 1']);
    // A hidden room can still be revealed from here.
    expect(seen.tapTargets).toHaveLength(2);
    expect(pressed('table', 'Player view')).toBe('true');

    fireEvent.click(button('table', 'Player view'));
    await waitFor(() => expect(engine.lastMap()!.imageUrl).toContain('variant=original'));
    expect(engine.lastMap()!.tokens).toHaveLength(2);
  });

  it('shows a map with no player picture by its own, still covered', async () => {
    const { engine } = inSession({ maps: IMAGE_MAPS });
    await waitFor(() => expect(engine.lastMap()).toBeTruthy());
    fireEvent.click(button('table', 'Player view'));
    await waitFor(() => expect(engine.lastMap()!.covers).toHaveLength(1));
    expect(engine.lastMap()!.imageUrl).toContain('variant=original');
  });

  it('keeps the Player view through a visit to Planning', async () => {
    inSession({ maps: TWO_DUNGEONS });
    fireEvent.click(button('table', 'Player view'));
    fireEvent.click(screen.getByRole('button', { name: 'Menu' }));
    fireEvent.click(within(rail()!).getByRole('button', { name: 'Library' }));
    fireEvent.click(screen.getByTestId('session-back'));
    expect(pressed('table', 'Player view')).toBe('true');
  });

  it('says where maps come from when there is none', () => {
    inSession({ maps: gmMaps({ activeMapId: null, dungeons: [] }) });
    expect(pane('table').textContent).toContain('No maps yet. Add them in Planning, under Maps.');
  });
});

describe('what the other panes hold', () => {
  beforeEach(() => resizeWindow(1024, 768));

  it('holds the handout library, without a page heading of its own', () => {
    const setHandoutStatus = vi.fn().mockResolvedValue(undefined);
    inSession(
      {
        handouts: {
          handouts: [
            {
              id: 'h-1',
              title: 'The ferryman',
              description: '',
              gmNotes: '',
              contentType: 'DOCUMENT',
              status: 'DRAFT',
              document: { heading: 'Oswin', subtitle: '', sections: [], quote: '' },
              grantedTo: [],
              shownOn: [],
              image: null,
              createdAt: '2026-11-24T10:00:00.000Z',
              updatedAt: '2026-11-24T10:00:00.000Z',
            },
          ],
        },
      },
      fakeApi({ setHandoutStatus }),
    );
    fireEvent.click(dockButton('Handouts'));
    expect(inPane('handouts').queryByRole('heading', { level: 1 })).toBeNull();
    expect(inPane('handouts').getByTestId('handout-row').textContent).toContain('The ferryman');
    fireEvent.click(button('handouts', 'Publish'));
    expect(setHandoutStatus).toHaveBeenCalledWith('h-1', 'publish');
  });

  it('holds the devices, and the dock says how many are waiting', async () => {
    const assign = vi.fn().mockResolvedValue(gmDevice());
    inSession(
      {
        devices: { ...LIVE, devices: [gmDevice(), gmDevice({ id: 'b', shortId: 'M4N9' })] },
      },
      fakeApi({ assign, genericQr: () => Promise.reject(new Error('no code here')) }),
    );
    expect(screen.getByTestId('waiting-count').textContent).toBe('2');
    fireEvent.click(dockButton('Devices'));
    const [first] = inPane('devices').getAllByTestId('waiting-device');
    fireEvent.click(within(first!).getByRole('button', { name: 'Set up as TV' }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('id-1', 'DISPLAY'));
  });
});
