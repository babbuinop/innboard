// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { SnapshotMessage } from '@innboard/contracts';
import { setTheme } from '@innboard/ui';
import {
  fakeApi,
  fakeMapEngine,
  fakeRealtime,
  tableMapExample,
  withLocale,
} from '../support/testing.js';
import { TableViewScreen } from '../../src/views/TableViewScreen.js';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  // The Theme row writes storage and the root, and may follow the system; no test may inherit another's theme.
  setTheme('dark', false);
  window.localStorage.clear();
});

const holding = (id: string, name: string) => ({
  characters: [{ id, name, taken: true, portrait: null }],
  ownCharacterId: id,
});

function openPhone(locale: 'en' | 'it' = 'en') {
  const realtime = fakeRealtime();
  const engine = fakeMapEngine();
  const releaseMyCharacter = vi.fn().mockResolvedValue(undefined);
  render(
    withLocale(
      locale,
      <TableViewScreen
        view="player"
        realtime={realtime.realtime}
        api={fakeApi({ releaseMyCharacter })}
        navigate={vi.fn()}
        createMapView={engine.create}
      />,
    ),
  );
  let revision = 0;
  const send = (modules: Record<string, unknown>) =>
    act(() =>
      realtime.state.options!.onSnapshot({
        revision: (revision += 1),
        view: 'player',
        modules,
      } as SnapshotMessage),
    );
  const status = (next: 'connected' | 'reconnecting') =>
    act(() => realtime.state.options!.onStatus(next));
  return { send, status, engine, releaseMyCharacter };
}

const tab = (name: string) => screen.getByRole('tab', { name });
const selected = (name: string) => tab(name).getAttribute('aria-selected');
const button = (name: string) => screen.getByRole('button', { name });
/** A tab is chosen on the press, not on the release. */
const select = (element: Element) => fireEvent.mouseDown(element, { button: 0 });

describe('the phone of a character', () => {
  it('opens on the Character tab with the header, the initial and the name', () => {
    const phone = openPhone();
    phone.send({ maps: { map: tableMapExample }, characters: holding('c1', 'mira') });

    expect(screen.getByTestId('phone-header').textContent).toContain('mira');
    expect(selected('Character')).toBe('true');
    expect(selected('Map')).toBe('false');
    expect(screen.getByRole('heading', { level: 2, name: 'Handouts' })).toBeTruthy();
    expect(screen.getByTestId('character-frame').textContent).toBe('M');
    for (const name of ['Character', 'Map']) expect(tab(name).className).toMatch(/h-11/);
  });

  it('shows the map on the Map tab, and keeps the one map view across the tabs', async () => {
    const phone = openPhone();
    phone.send({ maps: { map: tableMapExample }, characters: holding('c1', 'Mira') });
    await waitFor(() => expect(phone.engine.state.maps).toHaveLength(1));

    select(tab('Map'));
    expect(selected('Map')).toBe('true');
    expect(screen.queryByTestId('character-frame')).toBeNull();
    expect(screen.getByRole('region', { name: 'Map' })).toBeTruthy();
    expect(button('Whole map')).toBeTruthy();
    select(tab('Character'));
    select(tab('Map'));
    expect(phone.engine.state.created).toBe(1);
  });

  it('moves between the tabs with the arrow keys', async () => {
    const phone = openPhone();
    phone.send({ characters: holding('c1', 'Mira') });
    act(() => tab('Character').focus());
    fireEvent.keyDown(tab('Character'), { key: 'ArrowRight' });
    await waitFor(() => expect(selected('Map')).toBe('true'));
    expect(document.activeElement).toBe(tab('Map'));
    fireEvent.keyDown(tab('Map'), { key: 'ArrowLeft' });
    await waitFor(() => expect(selected('Character')).toBe('true'));
  });

  it('names a panel for each tab, whichever is selected', () => {
    const phone = openPhone();
    phone.send({ characters: holding('c1', 'Mira') });
    for (const name of ['Character', 'Map'])
      expect(document.getElementById(tab(name).getAttribute('aria-controls')!)).not.toBeNull();
  });

  it('says on the Map tab that nothing is on the table yet, and offers no map controls', () => {
    const phone = openPhone();
    phone.send({ characters: holding('c1', 'Mira') });
    select(tab('Map'));
    expect(screen.getByText('Nothing on the table yet')).toBeTruthy();
    expect(screen.getByText('The map appears here when the GM puts one out.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Find me' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Whole map' })).toBeNull();
  });

  it('starts another character on the Character tab', () => {
    const phone = openPhone();
    phone.send({ characters: holding('c1', 'Mira') });
    select(tab('Map'));
    phone.send({ characters: holding('c2', 'Bran') });
    expect(selected('Character')).toBe('true');
  });
});

describe('the Map tab', () => {
  const token = (own: boolean) => ({
    id: own ? 't-own' : 't-other',
    label: 'M',
    glyph: 'M',
    color: '#d62828',
    column: 1,
    row: 1,
    own,
  });
  const openMap = async (own: boolean, locale: 'en' | 'it' = 'en') => {
    const phone = openPhone(locale);
    phone.send({
      maps: { map: tableMapExample },
      characters: holding('c1', 'Mira'),
      tokens: { tokens: [token(own)] },
    });
    await waitFor(() => expect(phone.engine.state.maps).toHaveLength(1));
    select(tab(locale === 'en' ? 'Map' : 'Mappa'));
    return phone;
  };

  it('finds the own token and shows the whole map again, with 44 px buttons', async () => {
    const phone = await openMap(true);
    fireEvent.click(button('Find me'));
    expect(phone.engine.state.findsOwn).toBe(1);
    expect(phone.engine.state.fits).toBe(0);
    fireEvent.click(button('Whole map'));
    expect(phone.engine.state.fits).toBe(1);
    for (const name of ['Find me', 'Whole map']) expect(button(name).className).toMatch(/h-11/);
    expect(screen.queryByText('Not on this map')).toBeNull();
  });

  it('disables Find me, and says why, when the character has no token on this map', async () => {
    const phone = await openMap(false);
    const findMe = button('Find me') as HTMLButtonElement;
    expect(findMe.disabled).toBe(true);
    const reason = document.getElementById(findMe.getAttribute('aria-describedby')!)!;
    expect(reason.textContent).toBe('Not on this map');
    fireEvent.click(findMe);
    expect(phone.engine.state.findsOwn).toBe(0);
    expect((button('Whole map') as HTMLButtonElement).disabled).toBe(false);
  });

  it('writes the caption as the heading of the map', async () => {
    await openMap(true);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('The cellar');
  });

  it('says Reconnecting only while the connection is down', () => {
    const phone = openPhone();
    phone.status('connected');
    phone.send({ characters: holding('c1', 'Mira') });
    expect(screen.queryByTestId('connection-status')).toBeNull();
    phone.status('reconnecting');
    expect(screen.getAllByTestId('connection-status')).toHaveLength(1);
    expect(screen.getByTestId('connection-status').textContent).toBe('Reconnecting…');
    phone.status('connected');
    expect(screen.queryByTestId('connection-status')).toBeNull();
  });

  it('speaks Italian', async () => {
    await openMap(false, 'it');
    expect(button('Trovami')).toBeTruthy();
    expect(button('Tutta la mappa')).toBeTruthy();
    expect(screen.getByText('Non sei su questa mappa')).toBeTruthy();
  });
});

describe('changing character', () => {
  const open = (locale: 'en' | 'it' = 'en') => {
    const phone = openPhone(locale);
    phone.send({ characters: holding('c1', 'Mira') });
    fireEvent.click(screen.getByTestId('phone-header'));
    return phone;
  };

  it('is behind the header, in a sheet that can be cancelled', () => {
    const phone = open();
    const menu = screen.getByTestId('character-menu');
    fireEvent.click(within(menu).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByTestId('character-menu')).toBeNull();
    expect(phone.releaseMyCharacter).not.toHaveBeenCalled();
  });

  it('asks first, and keeping the character changes nothing', () => {
    const phone = open();
    fireEvent.click(button('Change character…'));
    expect(phone.releaseMyCharacter).not.toHaveBeenCalled();
    const question = screen.getByTestId('character-confirm');
    expect(question.textContent).toContain('Stop playing Mira?');
    expect(question.textContent).toContain('stays on the map and keeps the handouts');
    fireEvent.click(button('Keep playing Mira'));
    expect(screen.queryByTestId('character-confirm')).toBeNull();
    expect(phone.releaseMyCharacter).not.toHaveBeenCalled();
  });

  it('gives the focus back to the header when it is closed without a change', async () => {
    open();
    const header = screen.getByTestId('phone-header');
    fireEvent.click(button('Cancel'));
    await waitFor(() => expect(document.activeElement).toBe(header));
    fireEvent.click(header);
    fireEvent.click(button('Change character…'));
    fireEvent.click(button('Keep playing Mira'));
    await waitFor(() => expect(document.activeElement).toBe(header));
  });

  it('releases the character once, only after the yes', () => {
    const phone = open();
    fireEvent.click(button('Change character…'));
    fireEvent.click(button('Change character'));
    expect(phone.releaseMyCharacter).toHaveBeenCalledOnce();
    expect(screen.queryByTestId('character-confirm')).toBeNull();
  });

  it('says so when the release fails', async () => {
    const phone = open();
    phone.releaseMyCharacter.mockRejectedValue(new Error('offline'));
    fireEvent.click(button('Change character…'));
    fireEvent.click(button('Change character'));
    expect(await screen.findByText('Not connected. Try again in a moment.')).toBeTruthy();
  });

  // The steps themselves are the tablet's (stage.test.tsx); here, that the sheet offers them and stays open.
  it('steps the theme from its sheet, which stays open', () => {
    // A system that prefers dark: jsdom has no matchMedia.
    vi.stubGlobal('matchMedia', () => ({
      matches: false,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    open();
    const theme = () => within(screen.getByTestId('character-menu')).getByTestId('theme-button');
    expect(theme().textContent).toBe('Theme: Like the system');
    fireEvent.click(theme());
    fireEvent.click(theme());
    expect(theme().textContent).toBe('Theme: Light');
    expect(document.documentElement.dataset.theme).toBe('light');
  });

  it('every choice is at least 44 px', () => {
    open();
    for (const name of ['Change character…', 'Theme: Like the system', 'Cancel'])
      expect(button(name).className).toMatch(/h-11/);
    fireEvent.click(button('Change character…'));
    for (const name of ['Change character', 'Keep playing Mira'])
      expect(button(name).className).toMatch(/h-11/);
  });

  it('speaks Italian', () => {
    open('it');
    fireEvent.click(button('Cambia personaggio…'));
    expect(screen.getByTestId('character-confirm').textContent).toContain(
      'Smettere di interpretare Mira?',
    );
    expect(button('Continua con Mira')).toBeTruthy();
    expect(button('Cambia personaggio')).toBeTruthy();
  });
});

describe('a phone with no character to play', () => {
  it('shows the map as before, with no header and no tabs, when the GM has made no characters', () => {
    const phone = openPhone();
    phone.send({
      maps: { map: tableMapExample },
      characters: { characters: [], ownCharacterId: null },
    });
    expect(screen.queryByTestId('phone-header')).toBeNull();
    expect(screen.queryByRole('tab')).toBeNull();
    expect(screen.getByRole('region', { name: 'Map' })).toBeTruthy();
  });
});
