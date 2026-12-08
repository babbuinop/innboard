import type { ReactNode } from 'react';
import type { Api, ConnectionOptions } from '@innboard/client';
import type { DeviceSelf, MoveTokenAck, MoveTokenMessage } from '@innboard/contracts';
import { createI18n } from '@innboard/i18n';
import { I18nextProvider } from '@innboard/i18n/react';
import type { SupportedLocale } from '@innboard/domain';
import type { MapModel, MapView, MapViewOptions } from '@innboard/map-engine';
import type { Realtime } from '../../src/useConnection.js';

export function withLocale(locale: SupportedLocale, children: ReactNode) {
  return <I18nextProvider i18n={createI18n(locale)}>{children}</I18nextProvider>;
}

export const waitingSelf = (shortId = 'K7P2'): DeviceSelf => ({
  shortId,
  status: 'WAITING',
  deviceClass: null,
  view: 'join',
});

/** A realtime double that exposes the options the view passed, so a test can play the server. */
export function fakeRealtime() {
  const state = {
    options: null as ConnectionOptions | null,
    closed: 0,
    connections: 0,
    /** Every token move the page asked for, and how the test wants the server to answer. */
    moves: [] as MoveTokenMessage[],
    answer: { ok: true } as MoveTokenAck,
  };
  const realtime: Realtime = {
    connect(options) {
      state.options = options;
      state.connections += 1;
      return {
        retryNow() {},
        moveToken(message) {
          state.moves.push(message);
          return Promise.resolve(state.answer);
        },
        close: () => void (state.closed += 1),
      };
    },
  };
  return { realtime, state };
}

export function fakeApi(overrides: Partial<Record<keyof Api, unknown>> = {}): Api {
  const reject = () => Promise.reject(new Error('not expected in this test'));
  return {
    join: async () => waitingSelf(),
    me: reject,
    redeem: reject,
    genericQr: () => Promise.reject(new Error('no qr')),
    ...overrides,
  } as unknown as Api;
}

/** A map view double: it records what the page gave it, instead of needing WebGL. */
export function fakeMapEngine() {
  const state = {
    created: 0,
    destroyed: 0,
    maps: [] as Array<MapModel | null>,
    fits: 0,
    findsOwn: 0,
    /** What the page gave the view, so a test can play a finger dropping a token. */
    options: null as MapViewOptions | null,
  };
  const create = (_host: HTMLElement, options: MapViewOptions): Promise<MapView> => {
    state.created += 1;
    state.options = options;
    return Promise.resolve({
      setMap: (map) => void state.maps.push(map),
      setShowGrid: () => undefined,
      setDrawing: () => undefined,
      setSelectedArea: () => undefined,
      setSpot: () => undefined,
      setLiftedToken: () => undefined,
      squareAt: () => null,
      holdMove: () => undefined,
      fit: () => void (state.fits += 1),
      findOwn: () => void (state.findsOwn += 1),
      state: 'ready',
      destroy: () => void (state.destroyed += 1),
    });
  };
  return { create, state };
}

export const tableMapExample = {
  id: 'm-1',
  caption: 'The cellar',
  width: 700,
  height: 420,
  columns: 10,
  rows: 6,
  grid: { enabled: true, cellSize: 70, offsetX: 0, offsetY: 0 },
  imageUrl: '/api/v1/maps/m-1/image?k=abcdef012345',
  covers: [{ column: 6, row: 2, width: 4, height: 3 }],
  unavailable: false,
};
