// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Api } from '@innboard/client';
import type { SnapshotMessage } from '@innboard/contracts';
import {
  fakeApi,
  fakeMapEngine,
  fakeRealtime,
  tableMapExample,
  withLocale,
} from '../support/testing.js';
import { TableViewScreen } from '../../src/views/TableViewScreen.js';

afterEach(cleanup);

const token = (over: Record<string, unknown> = {}) => ({
  id: 't-1',
  label: 'Mira',
  glyph: 'M',
  color: '#2f6fb3',
  column: 2,
  row: 3,
  own: false,
  ...over,
});

const snapshot = (modules: Record<string, unknown>, revision = 1): SnapshotMessage => ({
  revision,
  view: 'player',
  modules,
});

function open(
  view: 'interactive' | 'display' | 'player',
  api: Partial<Record<keyof Api, unknown>> = {},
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
        api={fakeApi(api)}
        navigate={vi.fn()}
        createMapView={engine.create}
      />,
    ),
  );
  const send = (modules: Record<string, unknown>, revision = 1) =>
    act(() => realtime.state.options!.onSnapshot(snapshot(modules, revision)));
  const lastMap = () => engine.state.maps.at(-1)!;
  return { ...page, realtime, engine, send, lastMap };
}

const withTokens = (tokens: unknown[], extra: Record<string, unknown> = {}) => ({
  maps: { map: tableMapExample },
  tokens: { tokens },
  ...extra,
});

describe('which tokens each device may pick up', () => {
  const tokens = [
    token({ id: 'pc', label: 'Mira', own: true }),
    token({ id: 'bran', label: 'Bran' }),
    token({ id: 'gob', label: 'Goblin 1', glyph: 'G', color: '#b23a3a' }),
  ];
  const picker = {
    characters: [{ id: 'c-1', name: 'Mira', taken: true, portrait: null }],
    ownCharacterId: 'c-1',
  };

  it('the tablet may move what the server says it may, and nothing else', async () => {
    const t = open('interactive');
    const [mira, bran, goblin] = tokens;
    t.send(
      withTokens([
        { ...mira, movable: true },
        { ...bran, movable: true },
        { ...goblin, movable: false },
      ]),
    );
    await waitFor(() => expect(t.engine.state.maps).toHaveLength(1));
    expect(t.lastMap()?.tokens?.map((x) => [x.id, x.movable])).toEqual([
      ['pc', true],
      ['bran', true],
      ['gob', false],
    ]);
  });

  it('a phone may move only its own token', async () => {
    const t = open('player');
    t.send(withTokens(tokens, { characters: picker }));
    await waitFor(() => expect(t.engine.state.maps).toHaveLength(1));
    expect(t.lastMap()?.tokens?.map((x) => [x.id, x.movable])).toEqual([
      ['pc', true],
      ['bran', false],
      ['gob', false],
    ]);
  });

  it('a TV may move nothing', async () => {
    const t = open('display');
    t.send(withTokens(tokens));
    await waitFor(() => expect(t.engine.state.maps).toHaveLength(1));
    expect(t.lastMap()?.tokens?.every((x) => x.movable === false)).toBe(true);
  });

  it('draws nothing from a payload that carries more than the table may have', async () => {
    const t = open('interactive');
    t.send(withTokens([token({ definitionId: 'def-1', hidden: false })]));
    await waitFor(() => expect(t.engine.state.maps).toHaveLength(1));
    expect(t.lastMap()?.tokens).toEqual([]);
  });
});

describe('dropping a token', () => {
  it('asks the server to move it, naming the token and the square and nothing about who', async () => {
    const t = open('interactive');
    t.send(withTokens([token()]));
    await waitFor(() => expect(t.engine.state.options).not.toBeNull());
    await act(async () => {
      await t.engine.state.options!.onTokenMove!('t-1', 5, 4);
    });
    expect(t.realtime.state.moves).toEqual([{ instanceId: 't-1', column: 5, row: 4 }]);
  });

  it('tells the view to put the token back, and tells the person, when the server refuses', async () => {
    const t = open('player');
    t.realtime.state.answer = { ok: false, code: 'FORBIDDEN' };
    t.send(
      withTokens([token({ own: true })], {
        characters: {
          characters: [{ id: 'c-1', name: 'Mira', taken: true, portrait: null }],
          ownCharacterId: 'c-1',
        },
      }),
    );
    await waitFor(() => expect(t.engine.state.options).not.toBeNull());
    let outcome: unknown;
    await act(async () => {
      outcome = await t.engine.state.options!.onTokenMove!('t-1', 9, 9);
    });
    expect(outcome).toBe(false);
    expect(await screen.findByText('That token cannot be moved.')).toBeTruthy();
  });

  it('says it is not connected, in Italian too, when there was nobody to ask', async () => {
    const t = open('interactive', {}, 'it');
    t.realtime.state.answer = { ok: false, code: 'SERVICE_UNAVAILABLE' };
    t.send(withTokens([token()]));
    await waitFor(() => expect(t.engine.state.options).not.toBeNull());
    await act(async () => {
      await t.engine.state.options!.onTokenMove!('t-1', 1, 1);
    });
    expect(await screen.findByText('Non sei connesso. Riprova tra un attimo.')).toBeTruthy();
  });
});

describe("a phone's character", () => {
  const free = {
    characters: [
      { id: 'c-1', name: 'Mira', taken: false, portrait: null },
      { id: 'c-2', name: 'Bran', taken: true, portrait: null },
    ],
    ownCharacterId: null,
  };

  it('is chosen before anything else: the picker shows taken characters as taken and disabled', () => {
    const t = open('player');
    t.send({ maps: { map: tableMapExample }, characters: free });
    expect(screen.getByTestId('character-picker')).toBeTruthy();
    expect((screen.getByRole('button', { name: /Play Mira/ }) as HTMLButtonElement).disabled).toBe(
      false,
    );
    const bran = screen.getByRole('button', { name: /Play Bran/ }) as HTMLButtonElement;
    expect(bran.disabled).toBe(true);
    expect(bran.textContent).toContain('Taken');
    expect(screen.queryByRole('region', { name: 'Map' })).toBeNull();
  });

  it('is taken with one tap, and the page sends the character and nothing else', () => {
    const claimCharacter = vi.fn().mockResolvedValue(free);
    const t = open('player', { claimCharacter });
    t.send({ maps: { map: tableMapExample }, characters: free });
    fireEvent.click(screen.getByRole('button', { name: /Play Mira/ }));
    expect(claimCharacter).toHaveBeenCalledExactlyOnceWith('c-1');
  });

  it('shows why when the character was taken a moment earlier', async () => {
    const claimCharacter = vi.fn().mockRejectedValue(new Error('taken'));
    const t = open('player', { claimCharacter });
    t.send({ maps: { map: tableMapExample }, characters: free });
    fireEvent.click(screen.getByRole('button', { name: /Play Mira/ }));
    expect(await screen.findByText('Could not take that character.')).toBeTruthy();
  });

  it('shows the map as before, with no picker, when the GM has made no characters', async () => {
    const t = open('player');
    t.send({
      maps: { map: tableMapExample },
      characters: { characters: [], ownCharacterId: null },
    });
    expect(screen.queryByTestId('character-picker')).toBeNull();
    expect(screen.getByRole('region', { name: 'Map' })).toBeTruthy();
    await waitFor(() => expect(t.engine.state.maps).toHaveLength(1));
  });

  it('once chosen, the header says who you play and the character can be changed, after a question', async () => {
    const releaseMyCharacter = vi.fn().mockResolvedValue(undefined);
    const t = open('player', { releaseMyCharacter });
    t.send(
      withTokens([token({ own: true })], {
        characters: {
          characters: [{ id: 'c-1', name: 'Mira', taken: true, portrait: null }],
          ownCharacterId: 'c-1',
        },
      }),
    );
    expect((await screen.findByTestId('phone-header')).textContent).toContain('Mira');
    fireEvent.click(screen.getByTestId('phone-header'));
    fireEvent.click(screen.getByRole('button', { name: 'Change character…' }));
    fireEvent.click(screen.getByRole('button', { name: 'Change character' }));
    expect(releaseMyCharacter).toHaveBeenCalledOnce();
  });

  it('is in Italian for an Italian phone', () => {
    const t = open('player', {}, 'it');
    t.send({ maps: { map: tableMapExample }, characters: free });
    expect(screen.getByText('Chi interpreti?')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Gioca Mira/ })).toBeTruthy();
  });

  it('a tablet and a TV never show a picker, whatever they were sent', () => {
    for (const view of ['interactive', 'display'] as const) {
      const t = open(view);
      t.send({ maps: { map: tableMapExample }, characters: free });
      expect(screen.queryByTestId('character-picker')).toBeNull();
      cleanup();
    }
  });
});
