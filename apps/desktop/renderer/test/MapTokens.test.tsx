// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { GmMapsModule, GmTokensModule } from '@innboard/contracts';
import { MapsScreen } from '../src/MapsScreen.js';
import {
  fakeApi,
  fakeMapEngine,
  gmArea,
  gmDungeon,
  gmMap,
  gmMaps,
  withLocale,
} from './support/testing.js';

/*
 * NPC tokens in the studio's map editor (DESIGN_SYSTEM §9.3.1, §11.2): placed on any map while planning, from the
 * Tokens tab, and moved, hidden and taken off there. The server is the fake API, the map engine a double.
 */

afterEach(cleanup);

const definition = (id: string, name: string, characterId: string | null = null) => ({
  id,
  name,
  glyph: name[0]!,
  color: '#b23a3a',
  characterId,
  nameOnTv: false,
  placed: 0,
});
const instance = (id: string, definitionId: string, number: number, over: object = {}) => ({
  id,
  definitionId,
  mapId: 'm-2',
  number,
  label: `${definitionId === 'd-mira' ? 'Mira' : 'Skeleton'} ${number}`,
  column: 0,
  row: 0,
  hidden: true,
  ...over,
});

/** Mira stands on the second square of the prepared map, two skeletons on the first and third. */
const TOKENS = {
  definitions: [definition('d-mira', 'Mira', 'c-mira'), definition('d-skel', 'Skeleton')],
  instances: [
    instance('i-1', 'd-skel', 1),
    instance('i-mira', 'd-mira', 1, { column: 1, hidden: false, label: 'Mira' }),
    instance('i-3', 'd-skel', 3, { column: 2, hidden: false }),
    instance('i-other', 'd-skel', 4, { mapId: 'm-1', column: 5 }),
  ],
} satisfies GmTokensModule;

/** The table shows the first map; the second is the one being prepared. */
const MAPS = gmMaps({
  activeMapId: 'm-1',
  dungeons: [gmDungeon({ maps: [gmMap(), gmMap({ id: 'm-2', name: 'Ossuary', position: 1 })] })],
});

// The map double shows the 10 x 6 map in the window's top-left corner, squares of 10 px.
const ON = (column: number, row: number) => ({ x: column * 10 + 5, y: row * 10 + 5 });
const OFF_MAP = { x: 500, y: 400 };

async function editor(
  options: {
    api?: Parameters<typeof fakeApi>[0];
    maps?: GmMapsModule;
    tokens?: GmTokensModule;
  } = {},
) {
  const api = fakeApi(options.api);
  const engine = fakeMapEngine();
  engine.state.squareAt = ({ x, y }) =>
    x >= 0 && y >= 0 && x < 100 && y < 60
      ? { column: Math.floor(x / 10), row: Math.floor(y / 10) }
      : null;
  const failures: unknown[] = [];
  const run = async (action: () => Promise<unknown>) => {
    try {
      await action();
    } catch (failure) {
      failures.push(failure);
    }
  };
  render(
    withLocale(
      'en',
      <MapsScreen
        maps={options.maps ?? MAPS}
        tokens={options.tokens ?? TOKENS}
        api={api}
        busy={false}
        act={run}
        createMapView={engine.create}
      />,
    ),
  );
  await open('Ossuary');
  return { api, engine, failures };
}

async function open(name: string) {
  fireEvent.click(screen.getByRole('button', { name }));
  await act(() => Promise.resolve());
  fireEvent.mouseDown(screen.getByRole('tab', { name: 'Tokens' }));
}

const panel = () => within(screen.getByRole('tabpanel'));
const button = (name: string) => panel().getByRole('button', { name }) as HTMLButtonElement;
const howMany = () => panel().getByLabelText('How many Skeleton') as HTMLInputElement;
const startHidden = () => panel().getByLabelText('New copies start hidden') as HTMLInputElement;

type Spot = { x: number; y: number };
function pointer(target: Element, type: string, at: Spot) {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: at.x,
    clientY: at.y,
  });
  Object.defineProperty(event, 'pointerId', { value: 7 });
  fireEvent(target, event);
}
const dragTo = (to: Spot) => {
  pointer(document.body, 'pointermove', to);
  pointer(document.body, 'pointerup', to);
};
const dragCoin = (to: Spot) => {
  pointer(button('Place Skeleton'), 'pointerdown', { x: 600, y: 300 });
  dragTo(to);
};
const dragFromMap = (engine: ReturnType<typeof fakeMapEngine>, id: string, to: Spot) => {
  act(() => engine.state.options!.onTokenLift!(id, { pointerId: 7, clientX: 5, clientY: 5 }));
  act(() => dragTo(to));
};

const placing = () => vi.fn().mockResolvedValue({ ids: ['n'] });

describe('the Tokens tab of the map editor', () => {
  it('lists the NPC tokens only, with how many stand on this map', async () => {
    await editor();
    expect(button('Place Skeleton')).toBeTruthy();
    expect(panel().queryByRole('button', { name: /Mira/ })).toBeNull();
    expect(panel().getByTestId('studio-token').textContent).toContain('2 here');
    expect(startHidden().checked).toBe(true);
    expect(howMany().value).toBe('1');
  });

  it('places a hidden copy with +1 on the first free square, on a map the table is not showing', async () => {
    const placeTokens = placing();
    await editor({ api: { placeTokens } });
    fireEvent.click(button('+1 Skeleton'));
    expect(placeTokens).toHaveBeenCalledExactlyOnceWith('m-2', {
      definitionId: 'd-skel',
      column: 3,
      row: 0,
      hidden: true,
      count: 1,
    });
  });

  it('places as many as asked, visible once new copies no longer start hidden', async () => {
    const placeTokens = placing();
    await editor({ api: { placeTokens } });
    fireEvent.change(howMany(), { target: { value: '4' } });
    fireEvent.click(startHidden());
    fireEvent.click(button('+4 Skeleton'));
    expect(placeTokens.mock.calls[0]![1]).toMatchObject({ column: 3, count: 4, hidden: false });
  });

  it('keeps How many between 1 and 20', async () => {
    const placeTokens = placing();
    await editor({ api: { placeTokens } });
    fireEvent.change(howMany(), { target: { value: '50' } });
    fireEvent.click(button('+20 Skeleton'));
    fireEvent.change(howMany(), { target: { value: '' } });
    fireEvent.click(button('+1 Skeleton'));
    expect(placeTokens.mock.calls.map((call) => call[1].count)).toEqual([20, 1]);
  });

  it('places from the square the coin is dropped on, as many as asked, and nothing off the map', async () => {
    const placeTokens = placing();
    await editor({ api: { placeTokens } });
    fireEvent.change(howMany(), { target: { value: '3' } });
    dragCoin(OFF_MAP);
    expect(placeTokens).not.toHaveBeenCalled();
    dragCoin(ON(4, 2));
    expect(placeTokens).toHaveBeenCalledExactlyOnceWith('m-2', {
      definitionId: 'd-skel',
      column: 4,
      row: 2,
      hidden: true,
      count: 3,
    });
  });

  it('keeps "new copies start hidden" when the GM jumps to another map', async () => {
    await editor();
    fireEvent.click(startHidden());
    await open(MAPS.dungeons[0]!.maps[0]!.name);
    expect(startHidden().checked).toBe(false);
  });

  it('places nothing on a map that cannot be drawn', async () => {
    const broken = gmMap({
      id: 'm-2',
      name: 'Ossuary',
      source: 'DRAWING',
      error: 'DRAWING_UNAVAILABLE',
    });
    await editor({ maps: gmMaps({ dungeons: [gmDungeon({ maps: [broken] })] }) });
    expect(button('Place Skeleton').disabled).toBe(true);
    expect(button('+1 Skeleton').disabled).toBe(true);
  });

  it('offers no +1 once every square is taken', async () => {
    const full = Array.from({ length: 60 }, (_, i) =>
      instance(`f-${i}`, 'd-skel', i + 1, { column: i % 10, row: Math.floor(i / 10) }),
    );
    await editor({ tokens: { ...TOKENS, instances: full } });
    expect(button('+1 Skeleton').disabled).toBe(true);
  });

  it('lists the copies on this map as S1, S3, each hidden or visible and removable', async () => {
    const patchToken = vi.fn().mockResolvedValue(undefined);
    const deleteToken = vi.fn().mockResolvedValue(undefined);
    await editor({ api: { patchToken, deleteToken } });
    const rows = panel().getAllByTestId('studio-copy');
    expect(rows.map((row) => within(row).getByTestId('copy-code').textContent)).toEqual([
      'S1',
      'S3',
    ]);
    fireEvent.click(button('Skeleton 1: Hidden'));
    expect(patchToken).toHaveBeenLastCalledWith('i-1', { hidden: false });
    fireEvent.click(button('Skeleton 3: Visible'));
    expect(patchToken).toHaveBeenLastCalledWith('i-3', { hidden: true });
    fireEvent.click(button('Remove Skeleton 3'));
    expect(deleteToken).toHaveBeenCalledExactlyOnceWith('i-3');
  });
});

describe('the tokens on the editor’s map', () => {
  it('are moved by dragging, and taken off by being dropped off the map', async () => {
    const patchToken = vi.fn().mockResolvedValue(undefined);
    const deleteToken = vi.fn().mockResolvedValue(undefined);
    const { engine } = await editor({ api: { patchToken, deleteToken } });
    dragFromMap(engine, 'i-1', ON(6, 3));
    expect(patchToken).toHaveBeenCalledExactlyOnceWith('i-1', { column: 6, row: 3 });
    expect(engine.state.held).toEqual([{ id: 'i-1', column: 6, row: 3 }]);
    dragFromMap(engine, 'i-1', OFF_MAP);
    expect(deleteToken).toHaveBeenCalledExactlyOnceWith('i-1');
  });

  it('never takes a player character off, by pointer or by keyboard', async () => {
    const patchToken = vi.fn().mockResolvedValue(undefined);
    const deleteToken = vi.fn().mockResolvedValue(undefined);
    const { engine } = await editor({
      api: { patchToken, deleteToken },
      tokens: { ...TOKENS, instances: [instance('i-mira', 'd-mira', 1, { column: 4, row: 2 })] },
    });
    dragFromMap(engine, 'i-mira', OFF_MAP);
    // The middle of the 10 x 6 map, where the cursor appears, is her square.
    const map = screen.getByRole('application');
    fireEvent.keyDown(map, { key: 'ArrowLeft' });
    fireEvent.keyDown(map, { key: 'Delete' });
    expect(deleteToken).not.toHaveBeenCalled();
    dragFromMap(engine, 'i-mira', ON(2, 2));
    expect(patchToken).toHaveBeenCalledExactlyOnceWith('i-mira', { column: 2, row: 2 });
  });

  it('are placed from the keyboard too: the coin is picked up and put down on a square', async () => {
    const placeTokens = placing();
    await editor({ api: { placeTokens } });
    fireEvent.change(howMany(), { target: { value: '2' } });
    fireEvent.click(button('Place Skeleton'), { detail: 0 });
    const map = screen.getByRole('application');
    fireEvent.keyDown(map, { key: 'ArrowRight' });
    expect(screen.getByTestId('map-cursor').textContent).toContain('Holding Skeleton');
    fireEvent.keyDown(map, { key: 'Enter' });
    await waitFor(() =>
      expect(placeTokens).toHaveBeenCalledExactlyOnceWith('m-2', {
        definitionId: 'd-skel',
        column: 5,
        row: 2,
        hidden: true,
        count: 2,
      }),
    );
  });

  it('shows the Tokens tab when a token on the map is taken in hand', async () => {
    const { engine } = await editor();
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Areas' }));
    act(() => engine.state.options!.onTokenLift!('i-1', { pointerId: 7, clientX: 5, clientY: 5 }));
    expect(screen.getByRole('tab', { name: 'Tokens' }).getAttribute('aria-selected')).toBe('true');
    act(() => dragTo(ON(0, 0)));
  });

  it('keeps the keyboard on the map after Enter chooses a room', async () => {
    const area = gmArea({ column: 3, row: 1, width: 4, height: 3 });
    await editor({
      maps: gmMaps({
        dungeons: [gmDungeon({ maps: [gmMap({ id: 'm-2', name: 'Ossuary', areas: [area] })] })],
      }),
    });
    const map = screen.getByRole('application');
    map.focus();
    fireEvent.keyDown(map, { key: 'ArrowLeft' });
    fireEvent.keyDown(map, { key: 'Enter' });
    expect(screen.getByRole('tab', { name: 'Areas' }).getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(map);
  });

  it('places and moves nothing while a typed grid is not applied: its squares are not the saved ones', async () => {
    const placeTokens = placing();
    const patchToken = vi.fn().mockResolvedValue(undefined);
    const { engine } = await editor({ api: { placeTokens, patchToken } });
    fireEvent.mouseDown(screen.getByRole('tab', { name: /^Grid/ }));
    fireEvent.change(screen.getByLabelText('Square size (pixels)'), { target: { value: '35' } });
    dragFromMap(engine, 'i-1', ON(6, 3));
    expect(patchToken).not.toHaveBeenCalled();
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Tokens' }));
    expect(button('Place Skeleton').disabled).toBe(true);
    expect(button('+1 Skeleton').disabled).toBe(true);
    expect(panel().getByText(/Apply or undo the grid/)).toBeTruthy();
    expect(screen.queryByRole('application')).toBeNull();
  });

  it('are not drawn hidden in Players’ view', async () => {
    const { engine } = await editor();
    expect(engine.lastMap()!.tokens!.map((token) => token.id)).toEqual(['i-1', 'i-mira', 'i-3']);
    fireEvent.click(screen.getByRole('button', { name: 'Players’ view' }));
    expect(engine.lastMap()!.tokens!.map((token) => token.id)).toEqual(['i-mira', 'i-3']);
  });
});
