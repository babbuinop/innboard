// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { MoveTokenAck, SnapshotMessage } from '@innboard/contracts';
import {
  fakeApi,
  fakeMapEngine,
  fakeRealtime,
  tableMapExample,
  withLocale,
} from '../support/testing.js';
import { TableViewScreen } from '../../src/views/TableViewScreen.js';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

type Square = [column: number, row: number];

const token = (id: string, name: string, [column, row]: Square) => ({
  id,
  label: name,
  name,
  glyph: name[0],
  color: '#2f6fb3',
  column,
  row,
  own: false,
  movable: true,
});

function open(view: 'interactive' | 'player' = 'interactive', locale: 'en' | 'it' = 'en') {
  const realtime = fakeRealtime();
  const engine = fakeMapEngine();
  render(
    withLocale(
      locale,
      <TableViewScreen
        view={view}
        realtime={realtime.realtime}
        api={fakeApi()}
        navigate={vi.fn()}
        createMapView={engine.create}
      />,
    ),
  );
  let revision = 0;
  /** The server's picture: where Mira and Bran stand now. */
  const send = (mira: Square | null, bran: Square = [8, 1], shown: unknown = null) =>
    act(async () =>
      realtime.state.options!.onSnapshot({
        revision: (revision += 1),
        view,
        modules: {
          maps: { map: tableMapExample },
          handouts: { shown },
          tokens: {
            tokens: [...(mira ? [token('mira', 'Mira', mira)] : []), token('bran', 'Bran', bran)],
          },
        },
      } as SnapshotMessage),
    );
  /** A finger drops a token on a square. */
  const drop = (id: string, [column, row]: Square) =>
    act(async () => void (await engine.state.options!.onTokenMove!(id, column, row)));
  const answer = (next: MoveTokenAck) => void (realtime.state.answer = next);
  return { realtime, engine, send, drop, answer, moves: realtime.state.moves };
}

const wait = (milliseconds: number) => act(() => void vi.advanceTimersByTime(milliseconds));
const undo = () => screen.queryByRole('button', { name: 'Undo' });
const pill = () => screen.queryByTestId('undo-move');

async function movedMira() {
  const t = open();
  await t.send([2, 3]);
  await t.drop('mira', [5, 4]);
  await t.send([5, 4]);
  return t;
}

describe('Undo after a move made on the tablet', () => {
  it('says who moved, and puts the token back on its previous square', async () => {
    const t = await movedMira();
    expect(pill()?.textContent).toContain('Mira moved');

    await act(async () => void fireEvent.click(undo()!));
    expect(t.moves).toEqual([
      { instanceId: 'mira', column: 5, row: 4 },
      { instanceId: 'mira', column: 2, row: 3 },
    ]);
    // An undo is not a move to undo.
    await t.send([2, 3]);
    expect(pill()).toBeNull();
  });

  it('is offered once the server shows the token where it was dropped', async () => {
    const t = open();
    await t.send([2, 3]);
    await t.drop('mira', [5, 4]);
    expect(pill()).toBeNull();
    await t.send([2, 3], [8, 2]);
    expect(pill()).toBeNull();
    await t.send([5, 4]);
    expect(pill()).not.toBeNull();
  });

  it('is there for six seconds and then gone', async () => {
    const t = await movedMira();
    await wait(4000);
    // Something else changes: the six seconds do not start again.
    await t.send([5, 4], [8, 2]);
    await wait(1900);
    expect(undo()).not.toBeNull();
    await wait(200);
    expect(undo()).toBeNull();
  });

  it('is withdrawn when the token moves again, even if it comes back', async () => {
    const t = await movedMira();
    await t.send([6, 4]);
    expect(undo()).toBeNull();
    await t.send([5, 4]);
    expect(undo()).toBeNull();
  });

  it('is not offered when the token went somewhere else before the move was seen', async () => {
    const t = open();
    await t.send([2, 3]);
    await t.drop('mira', [5, 4]);
    await t.send([7, 0]);
    await t.send([5, 4]);
    expect(undo()).toBeNull();
  });

  it('is withdrawn when the token leaves the map', async () => {
    const t = await movedMira();
    await t.send(null);
    await t.send([5, 4]);
    expect(undo()).toBeNull();
  });

  it('is not offered for a move the server refused', async () => {
    const t = open();
    await t.send([2, 3]);
    t.answer({ ok: false, code: 'FORBIDDEN' });
    await t.drop('mira', [5, 4]);
    await t.send([5, 4]);
    expect(undo()).toBeNull();
  });

  it.each([
    ['one snapshot at a time', true],
    ['both moves in one snapshot', false],
  ])('puts a token dragged twice in a hurry back one move, with %s', async (_, between) => {
    const t = open();
    await t.send([2, 3]);
    await t.drop('mira', [5, 4]);
    await t.drop('mira', [7, 2]);
    if (between) await t.send([5, 4]);
    await t.send([7, 2]);
    await act(async () => void fireEvent.click(undo()!));
    expect(t.moves.at(-1)).toEqual({ instanceId: 'mira', column: 5, row: 4 });
  });

  it('gives up on a move the server never shows, so it cannot be offered much later', async () => {
    const t = open();
    await t.send([2, 3]);
    await t.drop('mira', [5, 4]);
    await wait(6100);
    await t.send([5, 4]);
    expect(undo()).toBeNull();
  });

  it('speaks of the last move only', async () => {
    const t = await movedMira();
    await t.drop('bran', [8, 2]);
    await t.send([5, 4], [8, 2]);
    expect(pill()?.textContent).toContain('Bran moved');
    await act(async () => void fireEvent.click(undo()!));
    expect(t.moves.at(-1)).toEqual({ instanceId: 'bran', column: 8, row: 1 });
  });

  it('keeps out of the way of a shown handout', async () => {
    const t = await movedMira();
    await t.send([5, 4], [8, 1], {
      id: 'h-1',
      title: 'A torn plan',
      description: '',
      contentType: 'DOCUMENT',
      document: { heading: 'A torn plan', subtitle: '', sections: [], quote: '' },
      updatedAt: '2026-12-02T10:00:00.000Z',
    });
    expect(screen.getByTestId('shown-handout')).toBeTruthy();
    expect(pill()).toBeNull();
  });

  it('is the tablet only: a phone is offered nothing', async () => {
    const t = open('player');
    await t.send([2, 3]);
    await t.drop('mira', [5, 4]);
    await t.send([5, 4]);
    expect(undo()).toBeNull();
  });

  it('speaks Italian', async () => {
    const t = open('interactive', 'it');
    await t.send([2, 3]);
    await t.drop('mira', [5, 4]);
    await t.send([5, 4]);
    expect(pill()?.textContent).toContain('Mira: pedina spostata');
    expect(screen.getByRole('button', { name: 'Annulla' })).toBeTruthy();
  });
});
