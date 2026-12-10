// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import type { SnapshotMessage } from '@innboard/contracts';
import {
  fakeApi,
  fakeMapEngine,
  fakeRealtime,
  tableMapExample,
  withLocale,
} from '../support/testing.js';
import { TableViewScreen } from '../../src/views/TableViewScreen.js';

beforeEach(() => {
  vi.useFakeTimers();
  // A system that prefers dark: jsdom has no matchMedia.
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  window.localStorage.clear();
  delete document.documentElement.dataset.theme;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const generic = {
  url: 'http://192.168.1.50:47821/join',
  qr: { size: 21, path: 'M0 0h1v1h-1z' },
};

function open(
  view: 'display' | 'interactive',
  genericQr = vi.fn(async () => generic),
  locale: 'en' | 'it' = 'en',
) {
  const realtime = fakeRealtime();
  const engine = fakeMapEngine();
  const page = render(
    withLocale(
      locale,
      <TableViewScreen
        view={view}
        realtime={realtime.realtime}
        api={fakeApi({ genericQr })}
        navigate={vi.fn()}
        createMapView={engine.create}
      />,
    ),
  );
  let revision = 0;
  const send = (map: unknown, shown: unknown = null, modules: Record<string, unknown> = {}) =>
    act(() =>
      realtime.state.options!.onSnapshot({
        revision: (revision += 1),
        view,
        modules: { maps: { map }, handouts: { shown }, ...modules },
      } as SnapshotMessage),
    );
  const status = (next: 'connected' | 'reconnecting') =>
    act(async () => realtime.state.options!.onStatus!(next));
  return { ...page, engine, realtime, send, status, genericQr };
}

const openTv = (genericQr?: Parameters<typeof open>[1], locale?: 'en' | 'it') =>
  open('display', genericQr, locale);

const wait = (milliseconds: number) => act(() => void vi.advanceTimersByTime(milliseconds));
const card = () => screen.queryByTestId('title-card');
const banner = () => screen.queryByTestId('caption-banner');
const throne = { ...tableMapExample, id: 'm-2', caption: 'The throne' };

describe('the TV announces a map', () => {
  it('shows the caption as a title card for about three seconds, then as a banner', () => {
    const tv = openTv();
    tv.send(tableMapExample);
    expect(card()?.textContent).toBe('The cellar');
    expect(banner()).toBeNull();

    wait(2500);
    expect(card()).not.toBeNull();

    wait(1000);
    expect(card()).toBeNull();
    expect(banner()?.textContent).toBe('The cellar');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('The cellar');
  });

  it('shows neither a card nor a banner for a map without a caption', () => {
    const tv = openTv();
    tv.send({ ...tableMapExample, caption: '' });
    expect(card()).toBeNull();
    expect(banner()).toBeNull();
    wait(5000);
    expect(card()).toBeNull();
    expect(banner()).toBeNull();
  });

  it('announces another map, but not the same map changing', () => {
    const tv = openTv();
    tv.send(tableMapExample);
    wait(5000);

    tv.send({ ...tableMapExample, covers: [] });
    expect(card()).toBeNull();

    tv.send(throne);
    expect(card()?.textContent).toBe('The throne');
  });

  it('announces a map again when the GM puts it back out', () => {
    const tv = openTv();
    tv.send(tableMapExample);
    wait(5000);
    tv.send(throne);
    tv.send(tableMapExample);
    expect(card()?.textContent).toBe('The cellar');

    wait(5000);
    tv.send(null);
    tv.send(tableMapExample);
    expect(card()?.textContent).toBe('The cellar');
  });
});

const letter = {
  id: 'h-1',
  title: 'A letter',
  description: '',
  contentType: 'DOCUMENT',
  document: { heading: 'Meet me at the pier', subtitle: '', sections: [], quote: '' },
  updatedAt: '2026-11-25T10:00:00.000Z',
};
const picture = {
  id: 'h-2',
  title: 'A sketch',
  description: '',
  contentType: 'IMAGE',
  image: { url: '/api/v1/handouts/h-2/image?k=abc', width: 210, height: 140 },
  updatedAt: '2026-11-25T10:00:00.000Z',
};
const behind = () => screen.getByTestId('stage-map').className;

describe('a handout shown on the TV', () => {
  it('is a card at screen size with the map behind it, blurred and dimmed, until Back to the map', () => {
    const tv = openTv();
    tv.send(tableMapExample);
    wait(5000);
    expect(behind()).not.toMatch(/stage-dimmed/);

    tv.send(tableMapExample, letter);
    expect(screen.getByTestId('shown-handout').textContent).toContain('Meet me at the pier');
    expect(screen.getByTestId('handout-document').dataset.size).toBe('screen');
    expect(screen.getByRole('region', { name: 'Map' })).toBeTruthy();
    expect(behind()).toMatch(/stage-dimmed/);
    expect(banner()).toBeNull();
    expect(screen.queryAllByRole('button')).toHaveLength(0);

    tv.send(tableMapExample, null);
    expect(screen.queryByTestId('shown-handout')).toBeNull();
    expect(behind()).not.toMatch(/stage-dimmed/);
    expect(banner()?.textContent).toBe('The cellar');
    // The same map view all along: closing a handout neither redraws nor announces the map again.
    expect(tv.engine.state.created).toBe(1);
    expect(card()).toBeNull();
  });

  it('fits a picture to the card', () => {
    const tv = openTv();
    tv.send(tableMapExample, picture);
    expect(screen.getByTestId('handout-picture').dataset.size).toBe('screen');
    expect(screen.getByRole('img', { name: 'A sketch' }).className).toMatch(/object-contain/);
  });

  it('is a card over the idle screen when no map is on the table', () => {
    const tv = openTv();
    tv.send(null, letter);
    expect(screen.getByTestId('shown-handout').textContent).toContain('Meet me at the pier');
    expect(screen.getByTestId('stage-backdrop').textContent).toContain('Scan to join');
    expect(screen.getByTestId('stage-backdrop').className).toMatch(/stage-dimmed/);
  });

  it('holds back the title card of a map put out underneath, until the handout is gone', () => {
    const tv = openTv();
    tv.send(tableMapExample, letter);
    expect(card()).toBeNull();
    wait(10_000);
    tv.send(tableMapExample, null);
    expect(card()?.textContent).toBe('The cellar');
    wait(3500);
    expect(banner()?.textContent).toBe('The cellar');
  });
});

describe('the TV and a dropped connection', () => {
  it('says Reconnecting in a pill at the top centre, over whatever is shown', () => {
    const tv = openTv();
    const status = (next: 'connected' | 'reconnecting') =>
      act(() => tv.realtime.state.options!.onStatus!(next));
    tv.send(tableMapExample, letter);
    status('connected');
    expect(screen.queryByTestId('stage-connection')).toBeNull();

    status('reconnecting');
    expect(screen.queryByTestId('closing-card')).toBeNull();
    const pill = screen.getByTestId('stage-connection');
    expect(pill.textContent).toBe('Reconnecting…');
    expect(pill.className).toMatch(/top-/);
    expect(pill.className).toMatch(/justify-center/);
    expect(pill.className).toMatch(/inset-x-0/);
    expect(screen.getByTestId('shown-handout')).toBeTruthy();

    status('connected');
    expect(screen.queryByTestId('stage-connection')).toBeNull();
  });
});

describe('the TV at the end of the session', () => {
  const status = (tv: ReturnType<typeof openTv>, next: 'connected' | 'session-ended') =>
    act(() => tv.realtime.state.options!.onStatus!(next));
  const closing = () => screen.queryByTestId('closing-card');

  it('says Until next time, and nothing else of the table or the connection', () => {
    const tv = openTv();
    tv.send(tableMapExample, letter);
    status(tv, 'connected');
    expect(closing()).toBeNull();

    status(tv, 'session-ended');
    expect(closing()?.textContent).toBe('Until next time');
    expect(screen.getByTestId('view-display').textContent).toBe('Until next time');
    expect(screen.queryByTestId('stage-map')).toBeNull();
    expect(screen.queryByTestId('stage-connection')).toBeNull();
    expect(closing()?.className).toMatch(/motion-safe:animate-fade-in/);
  });

  it('is gone with the next session, which announces its map again', () => {
    const tv = openTv();
    tv.send(tableMapExample);
    wait(5000);
    status(tv, 'session-ended');
    wait(5000);
    status(tv, 'connected');
    expect(closing()).toBeNull();
    expect(card()?.textContent).toBe('The cellar');
  });
});

const characters = (...held: Array<[name: string, held: boolean]>) => ({
  characters: {
    characters: held.map(([name, isHeld]) => ({ name, held: isHeld, portrait: null })),
  },
});
const waitingNames = () =>
  within(screen.getByTestId('idle-waiting'))
    .getAllByRole('listitem')
    .map((item) => item.querySelector('[data-name]')!.textContent);
const code = () => screen.queryByRole('img', { name: 'Scan to join' });

describe('the TV with no map on the table', () => {
  it('shows the generic QR, "Scan to join" and the table address', async () => {
    const tv = openTv();
    await tv.status('connected');
    tv.send(null);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Scan to join');
    expect(code()!.querySelector('path')!.getAttribute('d')).toBe(generic.qr.path);
    expect(screen.getByTestId('idle-address').textContent).toBe('http://192.168.1.50:47821');
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });

  it('names beside it the characters no phone holds, each until a phone takes it', async () => {
    const tv = openTv();
    await tv.status('connected');
    tv.send(null, null, characters(['Ada', false], ['Bram', true], ['Cora', false]));
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Waiting for a phone');
    expect(waitingNames()).toEqual(['Ada', 'Cora']);

    tv.send(null, null, characters(['Ada', true], ['Bram', true], ['Cora', false]));
    expect(waitingNames()).toEqual(['Cora']);

    tv.send(null, null, characters(['Ada', true], ['Bram', true], ['Cora', true]));
    expect(screen.queryByTestId('idle-waiting')).toBeNull();
    expect(screen.queryByText('Waiting for a phone')).toBeNull();
    expect(code()).not.toBeNull();
  });

  it('shows a free character portrait beside its name, and the initial when it has none', async () => {
    const tv = openTv();
    await tv.status('connected');
    tv.send(null, null, {
      characters: {
        characters: [
          { name: 'Ada', held: false, portrait: '/api/v1/campaigns/c-1/portraits/a-1' },
          { name: 'Bram', held: false, portrait: null },
        ],
      },
    });
    const [ada, bram] = within(screen.getByTestId('idle-waiting')).getAllByRole('listitem');
    expect(ada!.querySelector('img')!.getAttribute('src')).toBe(
      '/api/v1/campaigns/c-1/portraits/a-1',
    );
    expect(bram!.querySelector('img')).toBeNull();
    expect(bram!.textContent).toBe('BBram');
  });

  it('names nobody from a payload that carries more than a TV may receive', async () => {
    const tv = openTv();
    await tv.status('connected');
    tv.send(null, null, {
      characters: { characters: [{ name: 'Ada', held: false, id: 'c-1', portrait: null }] },
    });
    expect(screen.queryByTestId('idle-waiting')).toBeNull();
    expect(screen.getByTestId('view-display').textContent).not.toContain('Ada');
  });

  it('asks for the code again when it could not be had, and after a new connection', async () => {
    const moved = { ...generic, url: 'http://10.0.0.7:47821/join' };
    const genericQr = vi
      .fn(async () => moved)
      .mockImplementationOnce(() => Promise.reject(new Error('not yet')))
      .mockImplementationOnce(async () => generic);
    const tv = openTv(genericQr);
    await tv.status('connected');
    expect(code()).toBeNull();
    // The screen is still there to be read without it.
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Scan to join');

    await act(async () => void (await vi.advanceTimersByTimeAsync(6000)));
    expect(screen.getByTestId('idle-address').textContent).toBe('http://192.168.1.50:47821');

    await tv.status('reconnecting');
    await tv.status('connected');
    expect(screen.getByTestId('idle-address').textContent).toBe('http://10.0.0.7:47821');
  });

  it('is not there with a map on the table', async () => {
    const tv = openTv();
    await tv.status('connected');
    tv.send(tableMapExample, null, characters(['Ada', false]));
    expect(code()).toBeNull();
    expect(screen.queryByTestId('idle-waiting')).toBeNull();
    expect(tv.genericQr).toHaveBeenCalledTimes(1);
  });

  it('is in Italian too', async () => {
    const tv = openTv(undefined, 'it');
    await tv.status('connected');
    tv.send(null, null, characters(['Ada', false]));
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Inquadra per entrare');
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('In attesa di un telefono');
  });
});

describe('the names under the tokens on the TV', () => {
  const token = { id: 't-1', label: 'Ada', glyph: 'A', color: '#2f6fb3', column: 1, row: 1 };

  it("gives the map each PC's name, and none for any other token", async () => {
    const tv = openTv();
    tv.send(tableMapExample, null, {
      tokens: {
        tokens: [
          { ...token, own: false, name: 'Ada' },
          { ...token, id: 't-2', label: 'Goblin 1', glyph: 'G', own: false },
        ],
      },
    });
    await act(async () => undefined);
    expect(tv.engine.state.maps.at(-1)?.tokens?.map((t) => [t.id, t.name])).toEqual([
      ['t-1', 'Ada'],
      ['t-2', undefined],
    ]);
  });
});

/** Every class on the page that moves something, however it is spelled. */
const motionClasses = () =>
  [...document.querySelectorAll('[class]')].flatMap((element) =>
    (element.getAttribute('class') ?? '')
      .split(/\s+/)
      .filter((name) => /(^|:)(animate-|transition|duration-)/.test(name)),
  );
const animationOf = (testId: string) => screen.getByTestId(testId).className;

describe('motion on the TV', () => {
  it('has a map that glides and fades its changes, and that nobody can pan or zoom', async () => {
    const tv = openTv();
    tv.send(tableMapExample);
    await act(async () => undefined);
    expect(tv.engine.state.options).toMatchObject({ animate: true, fixed: true });
  });

  it('brings in the title card, the banner and the handout card, all only where motion is welcome', () => {
    const tv = openTv();
    const seen: string[] = [];
    tv.send(tableMapExample);
    expect(animationOf('title-card')).toMatch(/motion-safe:animate-title-card/);
    seen.push(...motionClasses());
    wait(5000);
    expect(animationOf('caption-banner')).toMatch(/motion-safe:animate-fade-in/);
    seen.push(...motionClasses());
    tv.send(tableMapExample, letter);
    expect(animationOf('shown-handout')).toMatch(/motion-safe:animate-rise-in/);
    expect(animationOf('stage-map')).toMatch(/motion-safe:transition/);
    seen.push(...motionClasses());

    // "Reduce motion" on the system turns every one of these off: nothing moves without the prefix.
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.filter((name) => !name.startsWith('motion-safe:'))).toEqual([]);
  });
});

describe('the tablet is the TV with hands on it', () => {
  const tablet = (locale?: 'en' | 'it') => open('interactive', undefined, locale);
  const whole = () => screen.queryByRole('button', { name: 'Whole map' });

  it('announces a map with a title card that settles into a banner', () => {
    const t = tablet();
    t.send(tableMapExample);
    expect(card()?.textContent).toBe('The cellar');
    wait(3500);
    expect(card()).toBeNull();
    expect(banner()?.textContent).toBe('The cellar');
  });

  it('has a map that is panned, glides its changes, and lights the square a dragged token lands on', async () => {
    const t = tablet();
    t.send(tableMapExample);
    await act(async () => undefined);
    expect(t.engine.state.options).toMatchObject({
      animate: true,
      fixed: false,
      showLanding: true,
    });
  });

  it('has two controls on the map, its theme and Whole map, 56 px with their icons at the bottom right', async () => {
    const t = tablet();
    t.send(tableMapExample);
    await act(async () => undefined);
    expect(screen.getAllByRole('button')).toHaveLength(2);
    const button = whole()!;
    expect(button.className).toMatch(/(^| )h-14( |$)/);
    expect(button.parentElement!.className).toMatch(/bottom-/);
    expect(button.parentElement!.className).toMatch(/right-/);
    expect(button.querySelector('svg')).not.toBeNull();
    act(() => button.click());
    expect(t.engine.state.fits).toBe(1);
  });

  it('goes from the system theme to dark, light and back with its theme button, and keeps the choice', () => {
    tablet();
    const theme = () => screen.getByTestId('theme-button');
    expect(theme().getAttribute('aria-label')).toBe('Theme: Like the system');
    act(() => theme().click());
    expect(theme().getAttribute('aria-label')).toBe('Theme: Dark');
    expect(document.documentElement.dataset.theme).toBeUndefined();
    act(() => theme().click());
    expect(theme().getAttribute('aria-label')).toBe('Theme: Light');
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(window.localStorage.getItem('innboard.theme')).toBe('light');
    act(() => theme().click());
    expect(theme().getAttribute('aria-label')).toBe('Theme: Like the system');
  });

  it('shows a handout as a card over the dimmed map, with Back to the map in place of Whole map', () => {
    const t = tablet();
    t.send(tableMapExample);
    wait(5000);
    t.send(tableMapExample, letter);
    expect(screen.getByTestId('shown-handout').textContent).toContain('Meet me at the pier');
    expect(behind()).toMatch(/stage-dimmed/);
    expect(screen.getByRole('region', { name: 'Map' })).toBeTruthy();
    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual([
      'Back to the map',
    ]);
    t.send(tableMapExample, null);
    expect(whole()).not.toBeNull();
    expect(t.engine.state.created).toBe(1);
  });

  it('waits like the TV, with the generic QR and the names nobody holds', async () => {
    const t = tablet();
    await t.status('connected');
    t.send(null, null, characters(['Ada', false], ['Bram', true]));
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Scan to join');
    expect(code()).not.toBeNull();
    expect(screen.getByTestId('idle-address').textContent).toBe('http://192.168.1.50:47821');
    expect(waitingNames()).toEqual(['Ada']);
    // Only its theme: with no map there is nothing to fit.
    expect(screen.queryAllByRole('button')).toEqual([screen.getByTestId('theme-button')]);
  });

  it('says goodbye like the TV when the session ends', () => {
    const t = tablet();
    t.send(tableMapExample);
    act(() => t.realtime.state.options!.onStatus!('session-ended'));
    expect(screen.getByTestId('closing-card').textContent).toBe('Until next time');
    expect(screen.getByTestId('view-interactive').textContent).toBe('Until next time');
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });

  it('names Whole map in Italian', async () => {
    const t = tablet('it');
    t.send(tableMapExample);
    await act(async () => undefined);
    expect(screen.getByRole('button', { name: 'Tutta la mappa' })).toBeTruthy();
  });
});
