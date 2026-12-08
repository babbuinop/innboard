// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { App } from '../src/App.js';
import { fakeApi, fakeGmRealtime, gmModule, stubHealth, withLocale } from './support/testing.js';

/*
 * The console's Planning frame (DESIGN_SYSTEM §8.1): the icon rail on the left and the top bar, around every
 * page the GM prepares on. The server is played by the fake realtime and API.
 */

beforeEach(() => stubHealth((impl) => vi.stubGlobal('fetch', impl)));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const CAMPAIGN = { id: 'c-1', name: 'The Forgotten Keep' };

function mount(locale: 'en' | 'it' = 'en', api = fakeApi({ campaigns: async () => [] })) {
  const rt = fakeGmRealtime();
  render(withLocale(locale, <App api={api} realtime={rt.realtime} />));
  return rt;
}

const rail = () => screen.getByRole('navigation', { name: 'Console' });
const topBar = () => screen.getByTestId('console-topbar');
const goTo = (name: string) => fireEvent.click(within(rail()).getByRole('button', { name }));
/** In Session mode there is no rail until the menu button opens it (§9.4.1). */
const openMenu = () => fireEvent.click(screen.getByRole('button', { name: 'Menu' }));

describe('the Planning frame', () => {
  it('reaches every page from the library through the rail, with Start session in the top bar of each', async () => {
    const rt = mount();
    act(() => rt.pushCampaign(null));
    await screen.findByTestId('campaign-library');

    act(() => rt.pushCampaign(CAMPAIGN, 2));
    goTo('Library');
    const pages = [
      ['Library', 'Campaign library'],
      ['Campaign', CAMPAIGN.name],
      ['Maps', 'Maps'],
      ['Characters and tokens', 'Characters and tokens'],
      ['Handouts', 'Handouts'],
      ['Settings', 'Settings'],
    ] as const;
    for (const [item, heading] of pages) {
      goTo(item);
      expect(screen.getByRole('heading', { level: 1, name: heading }), item).toBeTruthy();
      expect(
        within(rail()).getByRole('button', { name: item }).getAttribute('aria-current'),
        item,
      ).toBe('page');
      await waitFor(() =>
        expect(
          (within(topBar()).getByRole('button', { name: 'Start session' }) as HTMLButtonElement)
            .disabled,
          item,
        ).toBe(false),
      );
    }
  });

  it('shows the campaign and studio items only while a campaign is open', async () => {
    const rt = mount();
    act(() => rt.pushCampaign(null));
    await screen.findByTestId('campaign-library');
    const items = () =>
      within(rail())
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-label'));
    expect(items()).toEqual(['Menu', 'Planning', 'Session (start it)', 'Library', 'Settings']);

    act(() => rt.pushCampaign(CAMPAIGN, 2));
    expect(items()).toEqual([
      'Menu',
      'Planning',
      'Session (start it)',
      'Library',
      'Campaign manager',
      'Campaign',
      'Maps',
      'Characters and tokens',
      'Handouts',
      'Notes',
      'Sessions',
      'Settings',
    ]);
  });

  it('makes every rail item a 48 px target', () => {
    const rt = mount();
    act(() => rt.pushCampaign(CAMPAIGN));
    const sizes = () =>
      within(rail())
        .getAllByRole('button')
        .map((button) => [button.getAttribute('aria-label'), button.classList]);
    for (const open of [false, true]) {
      if (open) goTo('Menu');
      for (const [name, classes] of sizes()) {
        const list = classes as DOMTokenList;
        expect(list.contains('h-12'), `${name} height`).toBe(true);
        expect(list.contains('w-12') || list.contains('w-full'), `${name} width`).toBe(true);
      }
    }
  });

  it('says it is still checking before the first snapshot, instead of showing an empty page', () => {
    mount();
    expect(screen.getByRole('main').textContent).toBe('Checking…');
  });

  it('says in one sentence that the backend is unavailable, with a way to try again', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new Error('down')));
    mount();
    const alert = await screen.findByRole('alert');
    expect(alert.querySelector('p')!.textContent).toBe('The backend is unavailable.');
    expect(within(alert).getByRole('button', { name: 'Retry' })).toBeTruthy();
  });

  it('leaves Planning pages where they were when the campaign is closed under them', () => {
    const rt = mount();
    act(() => rt.pushCampaign(CAMPAIGN));
    goTo('Maps');
    act(() => rt.pushCampaign(null, 2));
    expect(screen.getByRole('heading', { level: 1, name: 'Campaign library' })).toBeTruthy();
  });
});

describe('the labels over the content', () => {
  const menu = () => within(rail()).getByRole('button', { name: 'Menu' });
  const opened = () => menu().getAttribute('aria-expanded') === 'true';

  function openMenu() {
    const rt = mount();
    act(() => rt.pushCampaign(CAMPAIGN));
    goTo('Campaign');
    expect(opened()).toBe(false);
    expect(rail().textContent).toBe('');
    fireEvent.click(menu());
    expect(opened()).toBe(true);
  }

  it('open from the menu button, with a label for every item', () => {
    openMenu();
    for (const button of within(rail()).getAllByRole('button').slice(1))
      expect(button.textContent).toBe(button.getAttribute('aria-label'));
  });

  it('close on a choice, which is followed', () => {
    openMenu();
    goTo('Settings');
    expect(opened()).toBe(false);
    expect(screen.getByRole('heading', { level: 1, name: 'Settings' })).toBeTruthy();
  });

  it('close on a tap outside, changing nothing else', () => {
    openMenu();
    fireEvent.click(screen.getByRole('button', { name: 'Close the menu' }));
    expect(opened()).toBe(false);
    expect(screen.queryByRole('button', { name: 'Close the menu' })).toBeNull();
    expect(screen.getByRole('heading', { level: 1, name: CAMPAIGN.name })).toBeTruthy();
  });

  it('keep the keyboard out of the covered page, until they close', () => {
    openMenu();
    const covered = () => screen.getByTestId('console-page').hasAttribute('inert');
    expect(covered()).toBe(true);
    expect(screen.getByTestId('console-page').contains(topBar())).toBe(true);
    fireEvent.click(menu());
    expect(covered()).toBe(false);
  });

  it('give the focus back to the menu button when dismissed', () => {
    openMenu();
    within(rail()).getByRole('button', { name: 'Maps' }).focus();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(document.activeElement).toBe(menu());
    fireEvent.click(menu());
    fireEvent.click(screen.getByRole('button', { name: 'Close the menu' }));
    expect(document.activeElement).toBe(menu());
  });

  it('close with the menu button, and with Esc', () => {
    openMenu();
    fireEvent.click(menu());
    expect(opened()).toBe(false);
    fireEvent.click(menu());
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(opened()).toBe(false);
  });
});

describe('Settings', () => {
  it('changes the language of the whole frame', async () => {
    const rt = mount();
    act(() => rt.pushCampaign(CAMPAIGN));
    goTo('Settings');
    fireEvent.click(screen.getByRole('button', { name: 'Italiano' }));
    await waitFor(() =>
      expect(screen.getByRole('heading', { level: 1, name: 'Impostazioni' })).toBeTruthy(),
    );
    for (const name of ['Preparazione', 'Libreria', 'Campagna', 'Mappe', 'Impostazioni'])
      expect(within(rail()).getByRole('button', { name })).toBeTruthy();
    expect(within(topBar()).getByRole('button', { name: 'Avvia la sessione' })).toBeTruthy();
  });
});

describe('the way into the session', () => {
  const LIVE = gmModule({
    mode: 'SESSION',
    lan: [{ address: '192.168.1.50', port: 47821, url: 'http://192.168.1.50:47821' }],
  });

  async function start(from: 'top bar' | 'rail') {
    const startSession = vi.fn().mockResolvedValue({ mode: 'SESSION', addresses: [] });
    const rt = mount('en', fakeApi({ campaigns: async () => [], startSession }));
    act(() => rt.pushCampaign(CAMPAIGN));
    goTo('Maps');
    const button =
      from === 'top bar'
        ? within(topBar()).getByRole('button', { name: 'Start session' })
        : within(rail()).getByRole('button', { name: 'Session (start it)' });
    fireEvent.click(button);
    await waitFor(() => expect(startSession).toHaveBeenCalledOnce());
    act(() => rt.pushCampaign(CAMPAIGN, 2, LIVE));
    await screen.findByTestId('lan-url');
    expect(screen.queryByTestId('console-topbar')).toBeNull();
    return { ...rt, startSession };
  }

  for (const from of ['top bar', 'rail'] as const)
    it(`starts it from the ${from} and goes to it at once`, async () => {
      await start(from);
      expect(screen.getByTestId('session-mode')).toBeTruthy();
      openMenu();
      expect(
        within(rail()).getByRole('button', { name: 'Session (live)' }).getAttribute('aria-current'),
      ).toBe('page');
    });

  it('keeps a way back to the running session on every Planning page, with a live dot', async () => {
    const { startSession } = await start('top bar');
    openMenu();
    goTo('Planning');
    // Planning returns to the page last seen there.
    expect(screen.getByRole('heading', { level: 1, name: 'Maps' })).toBeTruthy();
    expect(screen.getByTestId('nav-session-live')).toBeTruthy();
    expect(within(topBar()).queryByRole('button', { name: 'Start session' })).toBeNull();

    fireEvent.click(within(topBar()).getByRole('button', { name: 'Back to the session' }));
    expect(screen.getByTestId('lan-url')).toBeTruthy();

    openMenu();
    goTo('Handouts');
    goTo('Session (live)');
    expect(screen.getByTestId('lan-url')).toBeTruthy();
    expect(screen.queryByTestId('console-topbar')).toBeNull();
    expect(startSession).toHaveBeenCalledOnce();
  });

  it('does not jump to a session started elsewhere after this one ended', async () => {
    const rt = await start('top bar');
    act(() => rt.pushCampaign(CAMPAIGN, 3));
    expect(screen.queryByTestId('lan-url')).toBeNull();
    act(() => rt.pushCampaign(CAMPAIGN, 4, LIVE));
    expect(screen.queryByTestId('lan-url')).toBeNull();
    expect(within(topBar()).getByRole('button', { name: 'Back to the session' })).toBeTruthy();
  });

  it('leaves the GM on the page chosen while the session was still starting', async () => {
    let started = () => {};
    const startSession = vi.fn(() => new Promise<void>((resolve) => (started = resolve)));
    const rt = mount('en', fakeApi({ campaigns: async () => [], startSession }));
    act(() => rt.pushCampaign(CAMPAIGN));
    fireEvent.click(within(topBar()).getByRole('button', { name: 'Start session' }));
    goTo('Handouts');
    act(() => rt.pushCampaign(CAMPAIGN, 2, LIVE));
    await act(async () => started());
    expect(screen.getByRole('heading', { level: 1, name: 'Handouts' })).toBeTruthy();
    expect(screen.queryByTestId('lan-url')).toBeNull();
  });

  it('stays in Planning when a start fails and a session is later started elsewhere', async () => {
    const startSession = vi.fn().mockRejectedValue(new Error('no network'));
    const rt = mount('en', fakeApi({ campaigns: async () => [], startSession }));
    act(() => rt.pushCampaign(CAMPAIGN));
    fireEvent.click(within(topBar()).getByRole('button', { name: 'Start session' }));
    await screen.findByTestId('gm-error');
    act(() => rt.pushCampaign(CAMPAIGN, 2, LIVE));
    expect(screen.queryByTestId('lan-url')).toBeNull();
  });

  it('cannot start one with no campaign open, and says why', async () => {
    const rt = mount();
    act(() => rt.pushCampaign(null));
    await screen.findByTestId('campaign-library');
    for (const button of [
      within(topBar()).getByRole('button', { name: 'Start session' }),
      within(rail()).getByRole('button', { name: 'Session (start it)' }),
    ])
      expect((button as HTMLButtonElement).disabled).toBe(true);
    const reason = within(topBar()).getByTestId('session-needs-campaign');
    for (const button of [
      within(topBar()).getByRole('button', { name: 'Start session' }),
      within(rail()).getByRole('button', { name: 'Session (start it)' }),
    ])
      expect(button.getAttribute('aria-describedby')).toBe(reason.id);
    expect(screen.queryByTestId('nav-session-live')).toBeNull();
  });
});
