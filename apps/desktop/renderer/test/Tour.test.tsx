// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Api } from '@innboard/client';
import type { GmHandout } from '@innboard/contracts';
import { App } from '../src/App.js';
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

/* Merlin's tour, its runner, its Planning steps and the session steps that wait for the GM (E20-US02, tickets 03 and
 * 04, docs/specs/1.0-lamplight-tour.md). */

beforeEach(() => stubHealth((impl) => vi.stubGlobal('fetch', impl)));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** Enough of the API for every page the Planning steps visit. */
const tourApi = (over: Partial<Record<keyof Api, unknown>> = {}) =>
  fakeApi({
    campaigns: async () => [],
    notes: async () => [],
    sceneMarks: async () => null,
    ...over,
  });

function mount(api = tourApi(), locale: 'en' | 'it' = 'en') {
  const rt = fakeGmRealtime();
  const view = render(
    withLocale(
      locale,
      <App api={api} realtime={rt.realtime} createMapView={fakeMapEngine().create} />,
    ),
  );
  return { ...rt, api, view };
}

const bubble = () => screen.queryByTestId('tour-bubble');
const counter = () => screen.getByTestId('tour-counter').textContent;

/** The library's Try the demo campaign, on a fresh installation, with the copy's snapshot arriving after it. */
async function tryDemoFromLibrary() {
  const rt = mount();
  act(() => rt.pushCampaign(null));
  fireEvent.click(await screen.findByTestId('try-demo'));
  await waitFor(() => expect(bubble(), 'the tour starts after Try the demo campaign').toBeTruthy());
  act(() => rt.pushCampaign(OPEN_CAMPAIGN));
  return rt;
}

describe("Merlin's tour", () => {
  it('starts by itself when the library’s Try the demo campaign succeeds, on the library', async () => {
    await tryDemoFromLibrary();
    expect(counter()).toBe('1 of 13');
    expect(bubble()!.textContent).toContain('copy of the demo campaign');
    // The copy's snapshot opens its campaign page; the tour keeps the library in sight.
    expect(screen.getByTestId('nav-library').getAttribute('aria-current')).toBe('page');
  });

  it('does not start when Try the demo campaign fails', async () => {
    const tryDemo = vi.fn().mockRejectedValue(new Error('refused'));
    const rt = mount(tourApi({ tryDemo }));
    act(() => rt.pushCampaign(null));
    fireEvent.click(await screen.findByTestId('try-demo'));
    await waitFor(() => expect(screen.getByTestId('gm-error')).toBeTruthy());
    expect(bubble()).toBeNull();
  });

  it('does not start from the Try the demo campaign button in Settings', async () => {
    const tryDemo = vi.fn().mockResolvedValue('demo-2');
    const rt = mount(tourApi({ demoTried: async () => true, tryDemo }));
    act(() => rt.pushCampaign(OPEN_CAMPAIGN));
    fireEvent.click(screen.getByTestId('nav-settings'));
    fireEvent.click(await screen.findByTestId('try-demo'));
    await waitFor(() => expect(tryDemo).toHaveBeenCalled());
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    expect(bubble(), 'Settings makes a copy, with no tour').toBeNull();
  });

  it('starts from Replay the tour, once the fresh copy is made', async () => {
    const tryDemo = vi.fn().mockResolvedValue('demo-2');
    const rt = mount(tourApi({ demoTried: async () => true, tryDemo }));
    act(() => rt.pushCampaign(OPEN_CAMPAIGN));
    fireEvent.click(screen.getByRole('button', { name: 'Merlin' }));
    fireEvent.click(await screen.findByTestId('merlin-replay'));
    await waitFor(() => expect(bubble()).toBeTruthy());
    expect(tryDemo).toHaveBeenCalledTimes(1);
    expect(counter()).toBe('1 of 13');
  });

  it('moves with Next and Back, changing the page itself, up to the session', async () => {
    await tryDemoFromLibrary();
    const back = () => screen.getByTestId('tour-back') as HTMLButtonElement;
    expect(back().disabled, 'no Back on the first step').toBe(true);

    fireEvent.click(screen.getByTestId('tour-next'));
    expect(counter()).toBe('2 of 13');
    expect(screen.getByTestId('nav-manager').getAttribute('aria-current')).toBe('page');

    fireEvent.click(back());
    expect(counter()).toBe('1 of 13');
    expect(screen.getByTestId('nav-library').getAttribute('aria-current')).toBe('page');

    const pages = ['manager', 'manager', 'manager', 'maps', 'charactersTokens', 'handouts'];
    for (const [i, page] of pages.entries()) {
      fireEvent.click(screen.getByTestId('tour-next'));
      expect(counter()).toBe(`${i + 2} of 13`);
      expect(screen.getByTestId(`nav-${page}`).getAttribute('aria-current'), `step ${i + 2}`).toBe(
        'page',
      );
    }
    fireEvent.click(screen.getByTestId('tour-next'));
    expect(counter()).toBe('8 of 13');
    expect(bubble()!.textContent).toContain('Start session');
  });

  it('Skip ends the tour at once and leaves the page and the hat as they are', async () => {
    await tryDemoFromLibrary();
    fireEvent.click(screen.getByTestId('tour-next'));
    fireEvent.click(screen.getByTestId('tour-next'));
    fireEvent.click(screen.getByTestId('tour-skip'));
    expect(bubble()).toBeNull();
    expect(screen.queryByTestId('tour-hat')).toBeNull();
    expect(screen.getByTestId('nav-manager').getAttribute('aria-current')).toBe('page');
    expect(screen.getByTestId('merlin-hat').className).not.toContain('invisible');
  });

  it('hides the corner hat while its tour hat is out', async () => {
    await tryDemoFromLibrary();
    expect(screen.getByTestId('merlin-hat').className).toContain('invisible');
  });

  it('glides the hat between anchors, and jumps under reduced motion', async () => {
    await tryDemoFromLibrary();
    expect(screen.getByTestId('tour-hat').className).toContain('transition');
    cleanup();

    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(prefers-reduced-motion: reduce)',
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    await tryDemoFromLibrary();
    expect(screen.getByTestId('tour-hat').className).not.toContain('transition');
    for (const cut of screen.getAllByTestId('tour-dim'))
      expect(cut.className, 'the spotlight does not animate').not.toContain('transition');
  });

  it('ends quietly on a reload: a new console has no tour', async () => {
    const rt = await tryDemoFromLibrary();
    rt.view.unmount();
    const again = mount();
    act(() => again.pushCampaign(OPEN_CAMPAIGN, 1, gmModule()));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Merlin' })).toBeTruthy());
    expect(bubble()).toBeNull();
  });

  it('speaks Italian on an Italian console', async () => {
    const rt = mount(tourApi(), 'it');
    act(() => rt.pushCampaign(null));
    fireEvent.click(await screen.findByTestId('try-demo'));
    await waitFor(() => expect(bubble()).toBeTruthy());
    expect(counter()).toBe('1 di 13');
    expect(screen.getByTestId('tour-next').textContent).toBe('Avanti');
  });
});

let revision = 10;
const handout = (id: string, status: GmHandout['status']): GmHandout => ({
  id,
  title: id,
  description: '',
  gmNotes: '',
  contentType: 'DOCUMENT',
  status,
  document: { heading: id, subtitle: '', sections: [], quote: '' },
  grantedTo: [],
  shownOn: [],
  image: null,
  createdAt: '2026-12-10T10:00:00.000Z',
  updatedAt: '2026-12-10T10:00:00.000Z',
});

/** The GM's snapshot of the demo copy: the session, a TV, the hidden rooms left and the handouts published. */
function table(
  rt: ReturnType<typeof mount>,
  { live = true, tv = false, hidden = 2, published = 1 } = {},
) {
  revision += 1;
  act(() =>
    rt.state.options!.onSnapshot({
      revision,
      view: 'gm',
      modules: {
        devices: gmModule({
          mode: live ? 'SESSION' : 'PLANNING',
          devices: tv
            ? [gmDevice({ deviceClass: 'DISPLAY', status: 'ASSIGNED', online: true })]
            : [],
        }),
        campaign: { ...OPEN_CAMPAIGN },
        maps: gmMaps({
          dungeons: [
            gmDungeon({
              maps: [
                gmMap({
                  areas: [
                    gmArea({ id: 'a-1', hidden: hidden > 0 }),
                    gmArea({ id: 'a-2', hidden: hidden > 1 }),
                  ],
                }),
              ],
            }),
          ],
        }),
        handouts: {
          handouts: [
            handout('h-1', 'PUBLISHED'),
            handout('h-2', published > 1 ? 'PUBLISHED' : 'DRAFT'),
          ],
        },
      },
    }),
  );
}

/** Every action a session step names: the tour must never call one itself. */
const effects = () => ({
  startSession: vi.fn(async () => undefined),
  stopSession: vi.fn(async () => undefined),
  localTvCode: vi.fn(async () => ({ code: 'tv' })),
  patchArea: vi.fn(async () => undefined),
  showMap: vi.fn(async () => undefined),
  setHandoutStatus: vi.fn(async () => undefined),
});

const next = () => screen.getByTestId('tour-next') as HTMLButtonElement;
const waitingLine = () => screen.getByTestId('tour-waiting').textContent;

/** From the library's Try the demo campaign to the first session step, Start session. */
async function toStartSession(actions = effects()) {
  const rt = mount(tourApi(actions));
  act(() => rt.pushCampaign(null));
  fireEvent.click(await screen.findByTestId('try-demo'));
  await waitFor(() => expect(bubble()).toBeTruthy());
  table(rt, { live: false });
  for (let i = 0; i < 7; i += 1) fireEvent.click(next());
  return { rt, actions };
}

/** Next stays disabled, and pressing it anyway does not move the tour. */
function expectWaiting(step: string) {
  const at = counter();
  expect(next().disabled, `${step}: Next waits for the GM`).toBe(true);
  expect(waitingLine()).toContain('wait');
  fireEvent.click(next());
  expect(counter(), `${step}: the tour stays on its step`).toBe(at);
}

describe("Merlin's tour, the session steps", () => {
  it('waits at each step with an effect until the console shows it done, and never acts itself', async () => {
    const { rt, actions } = await toStartSession();
    expect(counter()).toBe('8 of 13');
    expectWaiting('Start session');
    table(rt, { live: true });
    expect(next().disabled, 'the session runs: Next is free').toBe(false);
    expect(waitingLine()).toContain('Done');
    fireEvent.click(next());

    expect(counter()).toBe('9 of 13');
    expect(bubble()!.textContent).toContain('hidden room');
    expectWaiting('reveal a room');
    table(rt, { live: true, hidden: 1 });
    fireEvent.click(next());

    expect(counter()).toBe('10 of 13');
    expect(screen.getByTestId('pane-handouts'), 'the tour opens the Handouts pane').toBeTruthy();
    expectWaiting('publish the handout');
    table(rt, { live: true, hidden: 1, published: 2 });
    fireEvent.click(next());

    expect(counter()).toBe('11 of 13');
    expect(screen.getByTestId('pane-devices'), 'the tour opens the Devices pane').toBeTruthy();
    expect(bubble()!.textContent).toContain('QR codes');
    expect(screen.queryByTestId('tour-waiting'), 'the QR codes are only named').toBeNull();
    fireEvent.click(next());

    expect(counter()).toBe('12 of 13');
    expectWaiting('End session');
    table(rt, { live: false, hidden: 1, published: 2 });
    expect(waitingLine()).toContain('backup of the campaign was taken');
    fireEvent.click(next());

    expect(counter()).toBe('13 of 13');
    expect(bubble()!.textContent).toContain('tap me to replay');
    expect(bubble()!.textContent).toContain('next release');
    expect(next().textContent).toBe('Done');
    fireEvent.click(next());
    expect(bubble()).toBeNull();
    expect(screen.getByTestId('merlin-hat').className).not.toContain('invisible');
    for (const [name, action] of Object.entries(actions))
      expect(action, `the tour never calls ${name} itself`).not.toHaveBeenCalled();
  });

  it('has no Open TV window step without the desktop bridge', async () => {
    await toStartSession();
    expect(screen.queryByText(/Open TV window/)).toBeNull();
    expect(counter()).toBe('8 of 13');
  });

  it('has an Open TV window step in the desktop app, waiting until a TV is online', async () => {
    const openTvWindow = vi.fn(async () => undefined);
    vi.stubGlobal('innBoard', { getInfo: vi.fn(), pickFolder: vi.fn(), openTvWindow });
    const { rt, actions } = await toStartSession();
    expect(counter()).toBe('8 of 14');
    table(rt, { live: true });
    fireEvent.click(next());
    expect(counter()).toBe('9 of 14');
    expect(bubble()!.textContent).toContain('Open TV window');
    expectWaiting('Open TV window');
    table(rt, { live: true, tv: true });
    expect(next().disabled).toBe(false);
    expect(openTvWindow, 'the tour never opens the window itself').not.toHaveBeenCalled();
    expect(actions.localTvCode).not.toHaveBeenCalled();
  });

  it('Skip during a session leaves it running, puts the hat back and says how to end it', async () => {
    const { rt, actions } = await toStartSession();
    table(rt, { live: true });
    fireEvent.click(next());
    fireEvent.click(screen.getByTestId('tour-skip'));

    expect(bubble()!.textContent).toContain('End session');
    expect(screen.queryByTestId('tour-counter')).toBeNull();
    expect(screen.queryByTestId('tour-skip')).toBeNull();
    expect(screen.getByTestId('session-mode'), 'the session is still on screen').toBeTruthy();
    expect(actions.stopSession).not.toHaveBeenCalled();
    fireEvent.click(next());
    expect(bubble()).toBeNull();
    expect(screen.getByTestId('merlin-hat').className).not.toContain('invisible');
  });
});
