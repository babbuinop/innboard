// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { SnapshotMessage } from '@innboard/contracts';
import { fakeApi, fakeMapEngine, fakeRealtime, withLocale } from '../support/testing.js';
import { TableViewScreen } from '../../src/views/TableViewScreen.js';

afterEach(cleanup);

const handout = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  title: `Title ${id}`,
  description: '',
  contentType: 'DOCUMENT',
  document: {
    heading: `Heading ${id}`,
    subtitle: '',
    sections: [{ label: 'Reward', text: '50 gp' }],
    quote: '',
  },
  updatedAt: '2026-11-25T10:00:00.000Z',
  ...over,
});

const holding = {
  characters: [{ id: 'c1', name: 'Mira', taken: true, portrait: null }],
  ownCharacterId: 'c1',
};

const tiles = () => screen.queryAllByTestId('handout-tile');
const newTiles = () => screen.queryAllByTestId('handout-new');
const unreadCount = () => screen.queryByTestId('unread-count')?.textContent ?? null;
const banner = () => screen.queryByTestId('handout-banner');
/** A tab is chosen on the press, not on the release. */
const selectTab = (name: string) =>
  fireEvent.mouseDown(screen.getByRole('tab', { name }), { button: 0 });
const button = (name: string) => screen.getByRole('button', { name });
const press = (name: string) => fireEvent.click(button(name));
const reading = () => screen.queryByTestId('handout-reading');
const closeHandout = () => fireEvent.click(screen.getByTestId('handout-close'));

function openPhone(locale: 'en' | 'it' = 'en') {
  const realtime = fakeRealtime();
  const engine = fakeMapEngine();
  render(
    withLocale(
      locale,
      <TableViewScreen
        view="player"
        realtime={realtime.realtime}
        api={fakeApi()}
        navigate={vi.fn()}
        createMapView={engine.create}
      />,
    ),
  );
  let revision = 0;
  const send = (handouts: unknown[]) =>
    act(() =>
      realtime.state.options!.onSnapshot({
        revision: (revision += 1),
        view: 'player',
        modules: { characters: holding, handouts: { handouts } },
      } as SnapshotMessage),
    );
  return { send };
}

describe('handouts on the phone', () => {
  it('lists the character’s handouts as tiles: a document shows its heading, a picture itself', () => {
    const phone = openPhone();
    phone.send([]);
    expect(tiles()).toHaveLength(0);
    expect(screen.getByText('Nothing yet.')).toBeTruthy();

    phone.send([handout('a'), picture('p')]);
    expect(tiles()).toHaveLength(2);
    expect(tiles()[0]!.textContent).toContain('Heading a');
    expect(tiles()[0]!.textContent).toContain('Title a');
    expect(tiles()[1]!.querySelector('img')!.getAttribute('src')).toBe(
      '/api/v1/handouts/p/image?k=abc',
    );
  });

  it('announces a handout that arrives while the phone is on the Map tab, and does not open it', () => {
    const phone = openPhone();
    phone.send([]);
    selectTab('Map');

    phone.send([handout('a')]);
    expect(banner()!.textContent).toContain('New handout: Title a');
    expect(reading()).toBeNull();
    expect(screen.getByRole('tab', { name: 'Map' }).getAttribute('aria-selected')).toBe('true');
    // The same banner on the other tab: it sits under both.
    selectTab('Character 1 unread');
    expect(banner()!.textContent).toContain('New handout: Title a');
  });

  it('says so politely to a screen reader: the live region is there before anything arrives', () => {
    const phone = openPhone();
    phone.send([]);
    const region = document.querySelector('[aria-live="polite"]')!;
    expect(region.textContent).toBe('');
    phone.send([handout('a')]);
    expect(region.contains(banner())).toBe(true);
  });

  it('opens the handout with Read, which takes away the banner and the New badge', () => {
    const phone = openPhone();
    phone.send([]);
    phone.send([handout('a')]);
    for (const name of ['Read', 'Later']) expect(button(name).className).toMatch(/h-11/);

    press('Read');
    expect(reading()!.textContent).toContain('Heading a');
    expect(reading()!.textContent).toContain('50 gp');
    expect(banner()).toBeNull();

    const close = screen.getByTestId('handout-close');
    expect(close.textContent).toBe('Close');
    expect(close.className).toMatch(/h-14/); // 56 px, above the 44 px floor
    fireEvent.click(close);
    expect(reading()).toBeNull();
    expect(newTiles()).toHaveLength(0);
    expect(unreadCount()).toBeNull();

    press('Read Title a');
    expect(reading()!.textContent).toContain('Heading a');
  });

  it('takes away only the banner with Later: the tile stays New until it is read', () => {
    const phone = openPhone();
    phone.send([]);
    phone.send([handout('a')]);

    press('Later');
    expect(banner()).toBeNull();
    expect(reading()).toBeNull();
    expect(newTiles()).toHaveLength(1);
    expect(unreadCount()).toBe('1');
    // Another snapshot does not bring it back.
    phone.send([handout('a')]);
    expect(banner()).toBeNull();
  });

  it('takes away the banner when the handout it names is read from its tile', () => {
    const phone = openPhone();
    phone.send([]);
    phone.send([handout('a')]);

    press('Read Title a (new)');
    closeHandout();
    expect(banner()).toBeNull();
    expect(newTiles()).toHaveLength(0);
  });

  it('names the newest of several, and says how many', () => {
    const phone = openPhone();
    phone.send([]);
    phone.send([handout('a')]);
    phone.send([handout('a'), handout('b'), handout('c')]);
    expect(banner()!.textContent).toContain('3 new handouts, the newest: Title c');

    // An older one read from its tile leaves the count; the banner still names the newest.
    press('Read Title a (new)');
    closeHandout();
    expect(banner()!.textContent).toContain('2 new handouts, the newest: Title c');

    press('Read');
    expect(reading()!.textContent).toContain('Heading c');
    closeHandout();
    expect(banner()).toBeNull();
    expect(unreadCount()).toBe('1'); // b is still to be read
  });

  it('announces after Later only what has arrived since', () => {
    const phone = openPhone();
    phone.send([]);
    phone.send([handout('a')]);
    press('Later');
    phone.send([handout('a'), handout('b')]);
    expect(banner()!.textContent).toContain('New handout: Title b');
    expect(unreadCount()).toBe('2');
  });

  it('counts nothing that was already there at the first snapshot as new, and opens none of it', () => {
    const phone = openPhone();
    phone.send([handout('a'), handout('b')]);
    expect(banner()).toBeNull();
    expect(reading()).toBeNull();
    expect(tiles()).toHaveLength(2);
    expect(newTiles()).toHaveLength(0);
    expect(unreadCount()).toBeNull();
    expect(screen.getByRole('tab', { name: 'Character' })).toBeTruthy();
  });

  it('keeps what arrived marked New, and counted on the tab, until each is read', () => {
    const phone = openPhone();
    phone.send([]);
    phone.send([handout('a'), handout('b')]);

    expect(unreadCount()).toBe('2');
    expect(screen.getByRole('tab', { name: 'Character 2 unread' })).toBeTruthy();
    expect(newTiles()).toHaveLength(2);
    expect(tiles()[0]!.textContent).toContain('New');

    press('Read Title a (new)');
    closeHandout();
    expect(newTiles()).toHaveLength(1);
    expect(unreadCount()).toBe('1');
  });

  it('forgets an unread handout that is taken away, and stops announcing it', () => {
    const phone = openPhone();
    phone.send([]);
    phone.send([handout('a'), handout('b')]);
    phone.send([handout('a')]);
    expect(unreadCount()).toBe('1');
    expect(banner()!.textContent).toContain('New handout: Title a');
    phone.send([]);
    expect(unreadCount()).toBeNull();
    expect(banner()).toBeNull();
  });

  it('updates an edit in place without opening it or marking it new', () => {
    const phone = openPhone();
    phone.send([handout('a')]);

    phone.send([
      handout('a', {
        updatedAt: '2026-11-25T11:00:00.000Z',
        document: { heading: 'Fixed', subtitle: '', sections: [], quote: '' },
      }),
    ]);
    expect(screen.queryByTestId('handout-reading')).toBeNull();
    expect(newTiles()).toHaveLength(0);
    expect(tiles()[0]!.textContent).toContain('Fixed');
  });

  it('updates the handout being read in place', () => {
    const phone = openPhone();
    phone.send([handout('a')]);
    press('Read Title a');
    expect(screen.getByTestId('handout-reading').textContent).toContain('Heading a');
    phone.send([
      handout('a', {
        updatedAt: '2026-11-25T11:00:00.000Z',
        document: { heading: 'Fixed', subtitle: '', sections: [], quote: '' },
      }),
    ]);
    expect(screen.getByTestId('handout-reading').textContent).toContain('Fixed');
  });

  it('removes the tile of a revoked, archived or deleted handout, and closes it if it was open', () => {
    const phone = openPhone();
    phone.send([]);
    phone.send([handout('a'), handout('b')]);
    press('Read');
    expect(screen.getByTestId('handout-reading').textContent).toContain('Heading b');

    phone.send([handout('a')]);
    expect(screen.queryByTestId('handout-reading')).toBeNull();
    expect(tiles()).toHaveLength(1);

    phone.send([]);
    expect(tiles()).toHaveLength(0);
  });

  it('announces again a handout that is granted again after a revoke', () => {
    const phone = openPhone();
    phone.send([handout('a')]);
    phone.send([]);
    phone.send([handout('a')]);
    expect(banner()!.textContent).toContain('New handout: Title a');
  });

  it('inserts text as text', () => {
    const phone = openPhone();
    phone.send([]);
    phone.send([handout('a', { title: '<img src=x>', description: '<b>caption</b>' })]);
    expect(banner()!.textContent).toContain('<img src=x>');
    expect(banner()!.querySelector('img')).toBeNull();
    press('Read');
    expect(reading()!.querySelector('img')).toBeNull();
    expect(reading()!.querySelector('b')).toBeNull();
    expect(reading()!.textContent).toContain('<b>caption</b>');
  });

  it('ignores a handouts payload that carries more than the contract allows', () => {
    const phone = openPhone();
    phone.send([]);
    phone.send([handout('a', { gmNotes: 'secret' })]);
    expect(banner()).toBeNull();
    expect(tiles()).toHaveLength(0);
  });

  it('does not announce what a character already holds when the phone takes that character', () => {
    const realtime = fakeRealtime();
    render(
      withLocale(
        'en',
        <TableViewScreen
          view="player"
          realtime={realtime.realtime}
          api={fakeApi()}
          navigate={vi.fn()}
          createMapView={fakeMapEngine().create}
        />,
      ),
    );
    const send = (revision: number, ownCharacterId: string | null, handouts: unknown[]) =>
      act(() =>
        realtime.state.options!.onSnapshot({
          revision,
          view: 'player',
          modules: {
            characters: {
              characters: [
                { id: 'c1', name: 'Mira', taken: ownCharacterId !== null, portrait: null },
              ],
              ownCharacterId,
            },
            handouts: { handouts },
          },
        } as SnapshotMessage),
      );
    send(1, null, []); // a phone without a character holds nothing
    send(2, 'c1', [handout('a')]); // Mira already had this one
    expect(banner()).toBeNull();
    expect(tiles()).toHaveLength(1);
    expect(newTiles()).toHaveLength(0);
    send(3, 'c1', [handout('a'), handout('b')]);
    expect(banner()!.textContent).toContain('New handout: Title b');
  });

  it('speaks Italian', () => {
    const phone = openPhone('it');
    phone.send([]);
    phone.send([handout('a')]);
    expect(banner()!.textContent).toContain('Nuovo handout: Title a');
    expect(button('Più tardi')).toBeTruthy();
    phone.send([handout('a'), handout('b')]);
    expect(banner()!.textContent).toContain('2 nuovi handout, l’ultimo: Title b');
    press('Leggi');
    expect(screen.getByTestId('handout-close').textContent).toBe('Chiudi');
    closeHandout();
    expect(screen.getByRole('tab', { name: 'Personaggio, 1 da leggere' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Mappa' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Leggi Title a (nuovo)' }).textContent).toContain(
      'Nuovo',
    );
    phone.send([]);
    expect(screen.getByText('Ancora niente.')).toBeTruthy();
  });
});

const picture = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  title: `Title ${id}`,
  description: `Caption ${id}`,
  contentType: 'IMAGE',
  image: { url: `/api/v1/handouts/${id}/image?k=abc`, width: 210, height: 140 },
  updatedAt: '2026-11-25T10:00:00.000Z',
  ...over,
});

describe('picture handouts on the phone', () => {
  it('opens a picture full screen with zoom, lists it, and updates it in place when replaced', () => {
    const phone = openPhone();
    phone.send([]);
    phone.send([picture('p')]);
    press('Read');
    const reading = screen.getByTestId('handout-reading');
    const img = screen.getByRole('img', { name: 'Title p' }) as HTMLImageElement;
    expect(img.getAttribute('src')).toBe('/api/v1/handouts/p/image?k=abc');
    expect(reading.textContent).toContain('Caption p');

    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    expect(img.dataset.zoom).toBe('2');

    // The GM replaces it: the same handout, a new address. The phone shows it in place and reopens nothing.
    phone.send([
      picture('p', {
        image: { url: '/api/v1/handouts/p/image?k=new', width: 140, height: 210 },
        updatedAt: '2026-11-25T11:00:00.000Z',
      }),
    ]);
    expect(screen.getAllByRole('img')).toHaveLength(1);
    expect(screen.getByRole('img').getAttribute('src')).toBe('/api/v1/handouts/p/image?k=new');

    closeHandout();
    expect(tiles()[0]!.textContent).toContain('Title p');
  });

  it('has an Italian zoom, and every zoom control is at least 44 px', () => {
    const phone = openPhone('it');
    phone.send([]);
    phone.send([picture('p')]);
    press('Leggi');
    for (const name of ['Ingrandisci', 'Riduci', 'Adatta allo schermo'])
      expect(screen.getByRole('button', { name }).className).toMatch(/min-h-11|h-11|h-14/);
  });

  it('draws a picture payload with a file name or an asset id as no handout at all', () => {
    const phone = openPhone();
    phone.send([
      picture('p', { image: { url: '/x', width: 1, height: 1, storageKey: 'images/a.png' } }),
    ]);
    expect(tiles()).toHaveLength(0);
  });
});
