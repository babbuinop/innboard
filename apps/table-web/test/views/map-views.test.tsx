// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import type { SnapshotMessage } from '@innboard/contracts';
import { fakeMapEngine, fakeRealtime, tableMapExample, withLocale } from '../support/testing.js';
import { TableViewScreen } from '../../src/views/TableViewScreen.js';

afterEach(cleanup);

const snapshot = (maps: unknown, revision = 1): SnapshotMessage => ({
  revision,
  view: 'display',
  modules: { devices: { deviceClass: 'DISPLAY' }, ...(maps === undefined ? {} : { maps }) },
});

function open(view: 'interactive' | 'display' | 'player', locale: 'en' | 'it' = 'en') {
  const realtime = fakeRealtime();
  const engine = fakeMapEngine();
  const page = render(
    withLocale(
      locale,
      <TableViewScreen
        view={view}
        realtime={realtime.realtime}
        navigate={vi.fn()}
        createMapView={engine.create}
      />,
    ),
  );
  const send = (maps: unknown, revision = 1) =>
    act(() => realtime.state.options!.onSnapshot(snapshot(maps, revision)));
  return { ...page, engine, send };
}

describe('the table views and the active map', () => {
  it('wait for phones while no map is on the table', async () => {
    const { container, send, engine } = open('display');
    expect(container.textContent).toContain('Scan to join');
    send({ map: null });
    expect(container.textContent).toContain('Scan to join');
    expect(screen.queryByRole('region', { name: 'Map' })).toBeNull();
    expect(engine.state.created).toBe(0);
  });

  it('draw the active map, with its covers, as soon as the snapshot arrives', async () => {
    const { send, engine, container } = open('display');
    send({ map: tableMapExample });
    expect(screen.getByRole('region', { name: 'Map' })).toBeTruthy();
    await waitFor(() => expect(engine.state.maps).toHaveLength(1));
    expect(engine.state.maps[0]).toMatchObject({
      imageUrl: tableMapExample.imageUrl,
      width: 700,
      covers: [{ column: 6, row: 2, width: 4, height: 3 }],
    });
    expect(container.textContent).not.toContain('Scan to join');
  });

  it('say "map not available" for a map that cannot be drawn, and draw nothing', async () => {
    const { send, engine, container } = open('display');
    send({ map: { ...tableMapExample, imageUrl: '', covers: [], unavailable: true } });
    expect(screen.getByText('Map not available')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Map' })).toBeNull();
    expect(engine.state.created).toBe(0);
    expect(container.textContent).not.toContain('The cellar');
  });

  it('say it in Italian too', async () => {
    const { send } = open('player', 'it');
    send({ map: { ...tableMapExample, imageUrl: '', covers: [], unavailable: true } });
    expect(screen.getByText('Mappa non disponibile')).toBeTruthy();
  });

  it('show the title the GM chose for the players, as the heading', async () => {
    const { send } = open('player');
    send({ map: tableMapExample });
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('The cellar');
  });

  it('keep a heading for screen readers when the map has no title, and show nothing visible', async () => {
    const { send } = open('player');
    send({ map: { ...tableMapExample, caption: '' } });
    const heading = screen.getByRole('heading', { level: 1 });
    expect(heading.textContent).toBe('Player');
    expect(heading.className).toContain('sr-only');
  });

  it('follow the GM: a new map is drawn in the same view, and no map empties the screen', async () => {
    const { send, engine } = open('display');
    send({ map: tableMapExample }, 1);
    await waitFor(() => expect(engine.state.maps).toHaveLength(1));
    send(
      { map: { ...tableMapExample, id: 'm-2', imageUrl: '/api/v1/maps/m-2/image?k=ffffffffffff' } },
      2,
    );
    await waitFor(() => expect(engine.state.maps).toHaveLength(2));
    expect(engine.state.created).toBe(1);
    send({ map: null }, 3);
    expect(screen.queryByRole('region', { name: 'Map' })).toBeNull();
    expect(engine.state.destroyed).toBe(1);
  });

  it('give the tablet a button to see the whole map again, and the TV none', async () => {
    const tablet = open('interactive');
    tablet.send({ map: tableMapExample });
    const fit = await screen.findByRole('button', { name: 'Whole map' });
    await waitFor(() => expect(tablet.engine.state.maps).toHaveLength(1));
    act(() => fit.click());
    expect(tablet.engine.state.fits).toBe(1);
    tablet.unmount();

    const tv = open('display');
    tv.send({ map: tableMapExample });
    expect(screen.queryByRole('button', { name: 'Whole map' })).toBeNull();
  });

  it('draw nothing from a payload that carries more than a table may receive', async () => {
    const { send, engine, container } = open('display');
    send({ map: { ...tableMapExample, name: 'Vault of the lich' } });
    expect(screen.queryByRole('region', { name: 'Map' })).toBeNull();
    expect(engine.state.created).toBe(0);
    expect(container.textContent).not.toContain('Vault of the lich');
    send(
      {
        map: {
          ...tableMapExample,
          covers: [{ column: 1, row: 1, width: 1, height: 1, name: 'Treasure' }],
        },
      },
      2,
    );
    expect(screen.queryByRole('region', { name: 'Map' })).toBeNull();
  });

  it('ignore a snapshot with no maps slice at all', () => {
    const { send, container } = open('display');
    send(undefined);
    expect(container.textContent).toContain('Scan to join');
  });

  it('speak Italian', async () => {
    const { send } = open('interactive', 'it');
    send({ map: tableMapExample });
    expect(screen.getByRole('region', { name: 'Mappa' })).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Tutta la mappa' })).toBeTruthy();
  });
});
