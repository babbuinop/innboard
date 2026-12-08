// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { Api } from '@innboard/client';
import { App } from '../src/App.js';
import {
  fakeApi,
  fakeGmRealtime,
  fakeMapEngine,
  gmArea,
  gmDungeon,
  gmMap,
  gmMaps,
  gmModule,
  OPEN_CAMPAIGN,
  stubHealth,
  withLocale,
} from './support/testing.js';

/*
 * Tokens on the session map (DESIGN_SYSTEM §11.2): dragged from the Tokens and PCs pane onto a square, moved on the
 * map, and taken off by being dropped anywhere else; each of these from the keyboard too. The server is played by the
 * fake realtime and API, and the map engine by a double.
 */

beforeEach(() => {
  stubHealth((impl) => vi.stubGlobal('fetch', impl));
  Object.assign(window, { innerWidth: 1024, innerHeight: 768 });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const LIVE = gmModule({ mode: 'SESSION' });
/** One map of 10 x 6 squares is on the table. */
const MAPS = gmMaps({ activeMapId: 'm-1' });

const definition = (id: string, name: string, characterId: string | null = null) => ({
  id,
  name,
  glyph: name[0]!,
  color: '#b23a3a',
  characterId,
  nameOnTv: false,
  placed: 0,
});
const instance = (id: string, definitionId: string, label: string, over: object = {}) => ({
  id,
  definitionId,
  mapId: 'm-1',
  number: 1,
  label,
  column: 2,
  row: 1,
  hidden: false,
  ...over,
});

/** Mira and Bram are player characters, Bram on the map; one goblin of two is on this map; no wolf anywhere. */
const TOKENS = {
  definitions: [
    definition('d-mira', 'Mira', 'c-mira'),
    definition('d-bram', 'Bram', 'c-bram'),
    definition('d-goblin', 'Goblin'),
    definition('d-wolf', 'Wolf'),
  ],
  instances: [
    instance('i-bram', 'd-bram', 'Bram', { column: 7, row: 4 }),
    instance('i-1', 'd-goblin', 'Goblin 1'),
    instance('i-2', 'd-goblin', 'Goblin 2', { number: 2, mapId: 'm-2', hidden: true }),
  ],
};

// The map double shows the 10 x 6 map in the window's top-left corner, squares of 10 px: (35, 25) is square (3, 2).
const squareUnder = ({ x, y }: { x: number; y: number }) =>
  x >= 0 && y >= 0 && x < 100 && y < 60
    ? { column: Math.floor(x / 10), row: Math.floor(y / 10) }
    : null;
const ON = (column: number, row: number) => ({ x: column * 10 + 5, y: row * 10 + 5 });
const OFF_MAP = { x: 500, y: 400 };

async function session(api: Api = fakeApi(), modules: Record<string, unknown> = {}) {
  const rt = fakeGmRealtime();
  const engine = fakeMapEngine();
  engine.state.squareAt = squareUnder;
  render(withLocale('en', <App api={api} realtime={rt.realtime} createMapView={engine.create} />));
  let revision = 0;
  const snapshot = (next: Record<string, unknown> = {}) =>
    act(() =>
      rt.state.options!.onSnapshot({
        revision: ++revision,
        view: 'gm',
        modules: {
          devices: LIVE,
          campaign: OPEN_CAMPAIGN,
          maps: MAPS,
          tokens: TOKENS,
          ...next,
        },
      }),
    );
  snapshot(modules);
  fireEvent.click(screen.getByTestId('session-back'));
  await waitFor(() => expect(engine.state.created).toBe(1));
  await act(() => Promise.resolve());
  return { engine, snapshot };
}

const pane = () => within(screen.getByTestId('pane-tokens'));
const coin = (name: string) => pane().getByRole('button', { name }) as HTMLButtonElement;

type Spot = { x: number; y: number };
/** A pointer event with a position, which jsdom has no constructor for. */
function pointer(target: Element, type: string, at: Spot, pointerId = 7) {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: at.x,
    clientY: at.y,
  });
  Object.defineProperty(event, 'pointerId', { value: pointerId });
  fireEvent(target, event);
}
const moveTo = (at: Spot) => pointer(document.body, 'pointermove', at);
const letGo = (at: Spot, type = 'pointerup') => pointer(document.body, type, at);
/** A coin of the pane pressed, taken to `to` and let go there. */
function dragCoin(name: string, to: Spot) {
  pointer(coin(name), 'pointerdown', { x: 600, y: 300 });
  moveTo(to);
  letGo(to);
}

describe('dragging a token from the pane', () => {
  it('places a new copy on the square it is dropped on', async () => {
    const placeTokens = vi.fn().mockResolvedValue({ ids: ['i-3'] });
    await session(fakeApi({ placeTokens }));
    dragCoin('Place Goblin', ON(3, 2));
    expect(placeTokens).toHaveBeenCalledExactlyOnceWith('m-1', {
      definitionId: 'd-goblin',
      column: 3,
      row: 2,
      hidden: false,
      count: 1,
    });
  });

  it('places it hidden from the table when the pane says so, also after a visit to Planning', async () => {
    const placeTokens = vi.fn().mockResolvedValue({ ids: ['i-3'] });
    await session(fakeApi({ placeTokens }));
    fireEvent.click(pane().getByLabelText('Hidden from the table'));
    fireEvent.click(screen.getByRole('button', { name: 'Menu' }));
    fireEvent.click(screen.getByRole('button', { name: 'Library' }));
    fireEvent.click(screen.getByTestId('session-back'));
    await act(() => Promise.resolve());
    dragCoin('Place Goblin', ON(0, 0));
    expect(placeTokens.mock.calls[0]![1]).toMatchObject({ hidden: true });
  });

  it('places a player character that is not on the map', async () => {
    const placeTokens = vi.fn().mockResolvedValue({ ids: ['i-3'] });
    await session(fakeApi({ placeTokens }));
    dragCoin('Place Mira', ON(9, 5));
    expect(placeTokens.mock.calls[0]![1]).toMatchObject({
      definitionId: 'd-mira',
      column: 9,
      row: 5,
    });
  });

  it('places nothing when dropped off the grid', async () => {
    const placeTokens = vi.fn();
    const deleteToken = vi.fn();
    await session(fakeApi({ placeTokens, deleteToken }));
    dragCoin('Place Goblin', OFF_MAP);
    expect(placeTokens).not.toHaveBeenCalled();
    expect(deleteToken).not.toHaveBeenCalled();
  });

  it('moves a token that is already on the map, and leaves it there when dropped off the map', async () => {
    const patchToken = vi.fn().mockResolvedValue(undefined);
    const deleteToken = vi.fn();
    const placeTokens = vi.fn();
    const { engine } = await session(fakeApi({ patchToken, deleteToken, placeTokens }));
    dragCoin('Move Bram', ON(1, 1));
    expect(patchToken).toHaveBeenCalledExactlyOnceWith('i-bram', { column: 1, row: 1 });
    // The map shows it there at once, until the server's picture does.
    expect(engine.state.held).toEqual([{ id: 'i-bram', column: 1, row: 1 }]);
    dragCoin('Move Goblin 1', OFF_MAP);
    expect(patchToken).toHaveBeenCalledOnce();
    expect(deleteToken).not.toHaveBeenCalled();
    expect(placeTokens).not.toHaveBeenCalled();
  });

  it('shows the coin under the pointer and highlights the square under it', async () => {
    const { engine } = await session(fakeApi({ placeTokens: vi.fn().mockResolvedValue({}) }));
    pointer(coin('Place Goblin'), 'pointerdown', { x: 600, y: 300 });
    expect(screen.queryByTestId('token-ghost')).toBeNull();
    moveTo(ON(3, 2));
    const ghost = screen.getByTestId('token-ghost');
    expect([ghost.style.left, ghost.style.top]).toEqual(['35px', '25px']);
    expect(ghost.textContent).toBe('G');
    expect(engine.state.spot).toEqual({ column: 3, row: 2 });
    moveTo(OFF_MAP);
    expect(engine.state.spot).toBeNull();
    expect(screen.getByTestId('token-ghost').style.left).toBe('500px');
    letGo(OFF_MAP);
    expect(screen.queryByTestId('token-ghost')).toBeNull();
  });

  it('does nothing for a press that does not move', async () => {
    const placeTokens = vi.fn();
    await session(fakeApi({ placeTokens }));
    pointer(coin('Place Goblin'), 'pointerdown', ON(3, 2));
    // A finger is not steady: a few pixels of wandering are still a press.
    moveTo({ x: 38, y: 27 });
    expect(screen.queryByTestId('token-ghost')).toBeNull();
    letGo({ x: 38, y: 27 });
    expect(placeTokens).not.toHaveBeenCalled();
  });

  it('is given up when the system takes the pointer away, or with Esc', async () => {
    const placeTokens = vi.fn();
    const { engine } = await session(fakeApi({ placeTokens }));
    pointer(coin('Place Goblin'), 'pointerdown', { x: 600, y: 300 });
    moveTo(ON(3, 2));
    letGo(ON(3, 2), 'pointercancel');
    expect(screen.queryByTestId('token-ghost')).toBeNull();
    expect(engine.state.spot).toBeNull();

    pointer(coin('Place Goblin'), 'pointerdown', { x: 600, y: 300 });
    moveTo(ON(3, 2));
    fireEvent.keyDown(window, { key: 'Escape' });
    letGo(ON(3, 2));
    expect(screen.queryByTestId('token-ghost')).toBeNull();
    expect(placeTokens).not.toHaveBeenCalled();
  });

  it('follows only the pointer that picked the coin up', async () => {
    const placeTokens = vi.fn().mockResolvedValue({});
    await session(fakeApi({ placeTokens }));
    pointer(coin('Place Goblin'), 'pointerdown', { x: 600, y: 300 });
    moveTo(ON(3, 2));
    pointer(document.body, 'pointerup', OFF_MAP, 8);
    expect(screen.getByTestId('token-ghost')).toBeTruthy();
    letGo(ON(3, 2));
    expect(placeTokens).toHaveBeenCalledOnce();
  });

  it('is given up when another map is put on the table meanwhile', async () => {
    const placeTokens = vi.fn();
    const { snapshot } = await session(fakeApi({ placeTokens }));
    pointer(coin('Place Goblin'), 'pointerdown', { x: 600, y: 300 });
    moveTo(ON(3, 2));
    snapshot({ maps: { ...MAPS, activeMapId: null } });
    expect(screen.queryByTestId('token-ghost')).toBeNull();
    letGo(ON(3, 2));
    expect(placeTokens).not.toHaveBeenCalled();
  });

  it('does nothing when the map cannot say where the pointer is, rather than taking the token off', async () => {
    const deleteToken = vi.fn();
    const { engine } = await session(fakeApi({ deleteToken }));
    await liftFromMap(engine, 'i-1', ON(2, 1));
    moveTo(ON(5, 3));
    // The map is drawing again: it cannot tell a square from the margin.
    engine.state.squareAt = () => undefined;
    letGo(ON(5, 3));
    expect(deleteToken).not.toHaveBeenCalled();
    expect(screen.queryByTestId('token-ghost')).toBeNull();
  });

  it('is given up when the window loses the focus, whose pointer release never comes', async () => {
    const placeTokens = vi.fn();
    await session(fakeApi({ placeTokens }));
    pointer(coin('Place Goblin'), 'pointerdown', { x: 600, y: 300 });
    moveTo(ON(3, 2));
    act(() => void window.dispatchEvent(new Event('blur')));
    expect(screen.queryByTestId('token-ghost')).toBeNull();
    // The next pointer is a new one's business, not the old drag's.
    letGo(ON(3, 2));
    expect(placeTokens).not.toHaveBeenCalled();
  });

  it('says why the server refused', async () => {
    const placeTokens = vi.fn().mockRejectedValue(new Error('no'));
    await session(fakeApi({ placeTokens }));
    dragCoin('Place Goblin', ON(3, 2));
    await screen.findByTestId('gm-error');
  });
});

/** What the map view reports when a pointer goes down on one of its tokens. */
const liftFromMap = (
  engine: ReturnType<typeof fakeMapEngine>,
  id: string,
  at: Spot,
  pointerId = 7,
) => act(() => engine.state.options!.onTokenLift!(id, { pointerId, clientX: at.x, clientY: at.y }));

describe('dragging a token on the map', () => {
  // Goblin 1 stands on square (2, 1).
  const FROM = ON(2, 1);

  it('moves it to the square it is dropped on, showing it there at once', async () => {
    const patchToken = vi.fn().mockResolvedValue(undefined);
    const { engine } = await session(fakeApi({ patchToken }));
    await liftFromMap(engine, 'i-1', FROM);
    moveTo(ON(5, 3));
    letGo(ON(5, 3));
    expect(patchToken).toHaveBeenCalledExactlyOnceWith('i-1', { column: 5, row: 3 });
    expect(engine.state.held).toEqual([{ id: 'i-1', column: 5, row: 3 }]);
  });

  it('takes it off when dropped anywhere that is not the map', async () => {
    const deleteToken = vi.fn().mockResolvedValue(undefined);
    const patchToken = vi.fn();
    const { engine } = await session(fakeApi({ deleteToken, patchToken }));
    await liftFromMap(engine, 'i-1', FROM);
    moveTo(OFF_MAP);
    letGo(OFF_MAP);
    expect(deleteToken).toHaveBeenCalledExactlyOnceWith('i-1');
    expect(patchToken).not.toHaveBeenCalled();
  });

  it('keeps the lifted token faint on its square until it is dropped', async () => {
    const { engine } = await session(fakeApi({ deleteToken: vi.fn().mockResolvedValue({}) }));
    await liftFromMap(engine, 'i-1', FROM);
    moveTo(ON(5, 3));
    expect(engine.state.lifted).toBe('i-1');
    expect(engine.state.spot).toEqual({ column: 5, row: 3 });
    expect(screen.getByTestId('token-ghost').textContent).toBe('G');
    letGo(OFF_MAP);
    expect(engine.state.lifted).toBeNull();
    expect(engine.state.spot).toBeNull();
  });

  it('asks for nothing when tapped, or dropped back on its own square', async () => {
    const deleteToken = vi.fn();
    const patchToken = vi.fn();
    const { engine } = await session(fakeApi({ deleteToken, patchToken }));
    await liftFromMap(engine, 'i-1', FROM);
    letGo(FROM);
    await liftFromMap(engine, 'i-1', FROM);
    moveTo(ON(8, 5));
    moveTo(FROM);
    letGo(FROM);
    expect(deleteToken).not.toHaveBeenCalled();
    expect(patchToken).not.toHaveBeenCalled();
  });

  it('is one at a time: a second finger picks up nothing', async () => {
    const deleteToken = vi.fn().mockResolvedValue({});
    const { engine } = await session(fakeApi({ deleteToken }));
    await liftFromMap(engine, 'i-1', FROM);
    await liftFromMap(engine, 'i-bram', ON(7, 4), 9);
    pointer(document.body, 'pointermove', OFF_MAP, 9);
    pointer(document.body, 'pointerup', OFF_MAP, 9);
    expect(deleteToken).not.toHaveBeenCalled();
    moveTo(OFF_MAP);
    letGo(OFF_MAP);
    expect(deleteToken).toHaveBeenCalledExactlyOnceWith('i-1');
  });

  it('puts the token back when the server refuses the move', async () => {
    const patchToken = vi.fn().mockRejectedValue(new Error('no'));
    const { engine } = await session(fakeApi({ patchToken }));
    await liftFromMap(engine, 'i-1', FROM);
    moveTo(ON(5, 3));
    letGo(ON(5, 3));
    await screen.findByTestId('gm-error');
    await expect(engine.state.outcomes[0]).resolves.toBe(false);
  });
});

describe('the Tokens and PCs pane', () => {
  const row = (name: string) =>
    [...pane().queryAllByTestId('pane-token'), ...pane().queryAllByTestId('pane-copy')].find(
      (candidate) => within(candidate).queryByText(name, { exact: true }),
    )!;

  it('says of each token whether it is on the map on the table', async () => {
    const { snapshot } = await session();
    expect(row('Mira').textContent).toContain('off map');
    expect(row('Bram').textContent).toContain('on map');
    expect(row('Goblin').textContent).toContain('on map');
    expect(row('Wolf').textContent).toContain('off map');
    // Its copies on this map only.
    expect(pane().getAllByTestId('pane-copy')).toHaveLength(1);
    snapshot({ tokens: { ...TOKENS, instances: [] } });
    expect(row('Goblin').textContent).toContain('off map');
    expect(pane().queryAllByTestId('pane-copy')).toHaveLength(0);
  });

  it('has no remove button: a token comes off by being dragged off the map', async () => {
    await session();
    expect(pane().queryByRole('button', { name: /remove|take off/i })).toBeNull();
    expect(pane().queryByRole('button', { name: 'Place' })).toBeNull();
  });

  it('shows and hides a token that is on the map', async () => {
    const patchToken = vi.fn().mockResolvedValue(undefined);
    const { snapshot } = await session(fakeApi({ patchToken }));
    fireEvent.click(coin('Hide Goblin 1'));
    expect(patchToken).toHaveBeenLastCalledWith('i-1', { hidden: true });
    await act(() => Promise.resolve());
    snapshot({
      tokens: {
        ...TOKENS,
        instances: [instance('i-1', 'd-goblin', 'Goblin 1', { hidden: true })],
      },
    });
    expect(row('Goblin 1').textContent).toContain('hidden');
    fireEvent.click(coin('Show Goblin 1'));
    expect(patchToken).toHaveBeenLastCalledWith('i-1', { hidden: false });
    expect(pane().queryByRole('button', { name: 'Hide Mira' })).toBeNull();
  });

  it('says where to choose a map when none is on the table', async () => {
    const { snapshot } = await session();
    snapshot({ maps: { ...MAPS, activeMapId: null } });
    expect(pane().getByTestId('place-no-map').textContent).toBe(
      'No map is on the table yet. Choose one in the Table pane.',
    );
    expect(pane().queryByRole('button', { name: /^(Place|Move) / })).toBeNull();
  });

  it('says where tokens come from when there is none', async () => {
    await session(fakeApi(), { tokens: { definitions: [], instances: [] } });
    expect(
      pane().getByText('No tokens yet. Add them in Planning, under Characters and tokens.'),
    ).toBeTruthy();
  });

  it('gives every coin a 44 px target that a finger can drag', async () => {
    await session();
    for (const name of ['Place Mira', 'Move Bram', 'Place Goblin', 'Move Goblin 1']) {
      const classes = coin(name).className.split(' ');
      expect(classes, name).toEqual(expect.arrayContaining(['size-11', 'touch-none']));
    }
  });
});

/** The map, which takes the keyboard. */
const keyboard = () => screen.getByRole('application');
const press = (...keys: string[]) => {
  for (const key of keys) fireEvent.keyDown(keyboard(), { key });
};
/** Enter or Space on a button: the browser answers with a click no pointer made. */
const enterOn = (name: string) => fireEvent.click(coin(name), { detail: 0 });
const said = () => screen.getByTestId('map-cursor').textContent;

/** The map on the table with a hidden room over columns 6 to 9, rows 2 to 4. */
const ROOMS = gmMaps({
  activeMapId: 'm-1',
  dungeons: [
    gmDungeon({
      maps: [
        gmMap({
          areas: [
            gmArea({ id: 'a-1', name: 'Strongroom', column: 6, row: 2, hidden: true }),
            // In the middle of the map, where the keyboard's cursor appears.
            gmArea({ id: 'a-2', name: 'Antechamber', column: 4, row: 2, width: 1, height: 1 }),
          ],
        }),
      ],
    }),
  ],
});

describe('tokens by keyboard', () => {
  it('places one: Enter on its coin takes the keyboard to the map, arrows choose a square, Enter drops', async () => {
    const placeTokens = vi.fn().mockResolvedValue({ ids: [] });
    const { engine } = await session(fakeApi({ placeTokens }));
    enterOn('Place Goblin');
    expect(document.activeElement).toBe(keyboard());
    // The middle of the 10 x 6 map.
    expect(engine.state.spot).toEqual({ column: 4, row: 2 });
    press('ArrowRight', 'ArrowDown');
    expect(engine.state.spot).toEqual({ column: 5, row: 3 });
    expect(placeTokens).not.toHaveBeenCalled();
    press('Enter');
    expect(placeTokens).toHaveBeenCalledExactlyOnceWith('m-1', {
      definitionId: 'd-goblin',
      column: 5,
      row: 3,
      hidden: false,
      count: 1,
    });
    // The keyboard stays on the map, with nothing left in hand.
    expect(document.activeElement).toBe(keyboard());
    expect(said()).not.toContain('Holding');
  });

  it('moves one picked up from the pane, starting on its square', async () => {
    const patchToken = vi.fn().mockResolvedValue(undefined);
    const { engine } = await session(fakeApi({ patchToken }));
    enterOn('Move Goblin 1');
    expect(engine.state.spot).toEqual({ column: 2, row: 1 });
    expect(engine.state.lifted).toBe('i-1');
    press('ArrowLeft', 'ArrowUp', ' ');
    expect(patchToken).toHaveBeenCalledExactlyOnceWith('i-1', { column: 1, row: 0 });
    expect(engine.state.held).toEqual([{ id: 'i-1', column: 1, row: 0 }]);
    expect(engine.state.lifted).toBeNull();
  });

  it('picks one up on the map itself, where the first key only shows the cursor', async () => {
    const patchToken = vi.fn().mockResolvedValue(undefined);
    const { engine } = await session(fakeApi({ patchToken }));
    act(() => keyboard().focus());
    expect(engine.state.spot).toBeNull();
    press('Enter');
    expect(engine.state.spot).toEqual({ column: 4, row: 2 });
    press('ArrowLeft', 'ArrowLeft', 'ArrowUp', 'Enter');
    expect(engine.state.lifted).toBe('i-1');
    expect(said()).toContain('Holding Goblin 1');
    press('ArrowDown', 'Enter');
    expect(patchToken).toHaveBeenCalledExactlyOnceWith('i-1', { column: 2, row: 2 });
  });

  it('takes one off with Delete or Backspace, in hand or under the cursor', async () => {
    const deleteToken = vi.fn().mockResolvedValue(undefined);
    await session(fakeApi({ deleteToken }));
    enterOn('Move Bram');
    press('ArrowLeft', 'Delete');
    expect(deleteToken).toHaveBeenLastCalledWith('i-bram');
    await act(() => Promise.resolve());
    // The cursor is on column 6, row 4 now; Goblin 1 stands on column 2, row 1.
    press('ArrowLeft', 'ArrowLeft', 'ArrowLeft', 'ArrowLeft', 'ArrowUp', 'ArrowUp', 'ArrowUp');
    press('Backspace');
    expect(deleteToken).toHaveBeenLastCalledWith('i-1');
    expect(deleteToken).toHaveBeenCalledTimes(2);
  });

  it('places nothing when a new one is given up with Delete', async () => {
    const placeTokens = vi.fn();
    const deleteToken = vi.fn();
    await session(fakeApi({ placeTokens, deleteToken }));
    enterOn('Place Goblin');
    press('Delete', 'Enter');
    expect(placeTokens).not.toHaveBeenCalled();
    expect(deleteToken).not.toHaveBeenCalled();
  });

  it('lets go with Esc, and a second Esc still covers the screen', async () => {
    const patchToken = vi.fn();
    const { engine } = await session(fakeApi({ patchToken }));
    enterOn('Move Goblin 1');
    press('ArrowDown', 'Escape');
    expect(engine.state.lifted).toBeNull();
    expect(screen.queryByTestId('curtain')).toBeNull();
    press('Escape');
    expect(screen.getByTestId('curtain')).toBeTruthy();
    expect(patchToken).not.toHaveBeenCalled();
  });

  it('lets go when the keyboard leaves the map, or a pointer touches it', async () => {
    const placeTokens = vi.fn();
    const { engine } = await session(fakeApi({ placeTokens }));
    enterOn('Place Goblin');
    act(() => keyboard().blur());
    expect(engine.state.spot).toBeNull();
    enterOn('Place Goblin');
    pointer(keyboard(), 'pointerdown', ON(1, 1));
    expect(engine.state.spot).toBeNull();
    press('Enter', 'Enter');
    expect(placeTokens).not.toHaveBeenCalled();
  });

  it('puts the cursor away when a pointer takes a token, also one from the pane', async () => {
    const { engine } = await session();
    enterOn('Move Goblin 1');
    pointer(coin('Place Wolf'), 'pointerdown', { x: 600, y: 300 });
    expect(engine.state.spot).toBeNull();
    expect(engine.state.lifted).toBeNull();
    expect(said()).toBe('');
    letGo({ x: 600, y: 300 });
  });

  it('says where it is without covering the square it is on', async () => {
    await session();
    const box = () => screen.getByTestId('map-cursor').parentElement!.className.split(' ');
    // Square (2, 1) is in the top half of the 10 x 6 map: the words go to the bottom.
    enterOn('Move Goblin 1');
    expect(box()).toContain('bottom-4');
    press('ArrowDown', 'ArrowDown');
    expect(box()).toContain('top-24');
    expect(box()).not.toContain('bottom-4');
  });

  it('picks nothing up for a click of the mouse on a coin', async () => {
    const { engine } = await session();
    fireEvent.click(coin('Place Goblin'), { detail: 1 });
    expect(engine.state.spot).toBeNull();
    expect(document.activeElement).not.toBe(keyboard());
  });

  it('keeps the cursor on the map', async () => {
    const { engine } = await session();
    enterOn('Move Goblin 1');
    press('ArrowLeft', 'ArrowLeft', 'ArrowLeft', 'ArrowUp', 'ArrowUp');
    expect(engine.state.spot).toEqual({ column: 0, row: 0 });
    for (let step = 0; step < 12; step++) press('ArrowRight', 'ArrowDown');
    expect(engine.state.spot).toEqual({ column: 9, row: 5 });
  });

  it('acts once for a key held down', async () => {
    const patchArea = vi.fn().mockResolvedValue(undefined);
    await session(fakeApi({ patchArea }), { maps: ROOMS });
    act(() => keyboard().focus());
    press('Enter', 'ArrowRight', 'ArrowRight', 'Enter');
    fireEvent.keyDown(keyboard(), { key: 'Enter', repeat: true });
    expect(patchArea).toHaveBeenCalledOnce();
  });
});

describe('rooms by keyboard', () => {
  it('reveals the room under the cursor with Enter, and says what is there', async () => {
    const patchArea = vi.fn().mockResolvedValue(undefined);
    await session(fakeApi({ patchArea }), { maps: ROOMS });
    act(() => keyboard().focus());
    press('Enter');
    // Columns and rows are counted from 1 for the GM.
    expect(said()).toContain('Column 5, row 3');
    expect(said()).toContain('Antechamber, hidden');
    expect(patchArea).not.toHaveBeenCalled();
    // An empty square answers nothing.
    press('ArrowRight', 'Enter');
    expect(patchArea).not.toHaveBeenCalled();
    press('ArrowRight');
    expect(said()).toContain('Column 7, row 3');
    expect(said()).toContain('Strongroom, hidden');
    press('Enter');
    expect(patchArea).toHaveBeenCalledExactlyOnceWith('a-1', { hidden: false });
  });

  it('keeps saying what is under the cursor while a token is in hand', async () => {
    await session();
    enterOn('Move Goblin 1');
    // Bram stands on column 7, row 4 (from 0).
    for (let step = 0; step < 5; step++) press('ArrowRight');
    press('ArrowDown', 'ArrowDown', 'ArrowDown');
    expect(said()).toContain('Holding Goblin 1');
    expect(said()).toContain('Bram');
  });

  it('picks up a token on a room instead of revealing it, as a click does', async () => {
    const patchArea = vi.fn();
    const { engine } = await session(fakeApi({ patchArea }), { maps: ROOMS });
    act(() => keyboard().focus());
    // Bram stands on column 7, row 4 (counted from 0), inside the room.
    press('Enter', 'ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowDown', 'ArrowDown', 'Enter');
    expect(engine.state.lifted).toBe('i-bram');
    expect(patchArea).not.toHaveBeenCalled();
  });

  it('does not pick up a hidden token in the Player view, where it is not shown', async () => {
    const patchArea = vi.fn();
    const { engine } = await session(fakeApi({ patchArea }), {
      tokens: { ...TOKENS, instances: [instance('i-1', 'd-goblin', 'Goblin 1', { hidden: true })] },
    });
    fireEvent.click(within(screen.getByTestId('pane-table')).getByText('Player view'));
    act(() => keyboard().focus());
    press('Enter', 'ArrowLeft', 'ArrowLeft', 'ArrowUp', 'Enter');
    expect(engine.state.lifted).toBeNull();
    expect(said()).not.toContain('Goblin');
  });

  it('tells how the keys work to whoever reaches the map', async () => {
    await session();
    const help = document.getElementById(keyboard().getAttribute('aria-describedby')!)!;
    expect(help.textContent).toContain('Arrows');
    expect(help.textContent).toContain('Delete');
  });
});
