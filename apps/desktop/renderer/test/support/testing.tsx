import type { ReactNode } from 'react';
import type { Api, ConnectionOptions } from '@innboard/client';
import type {
  GmArea,
  GmDevice,
  GmDevicesModule,
  GmDungeon,
  GmMap,
  GmMapsModule,
} from '@innboard/contracts';
import type { MapModel, MapView, MapViewOptions } from '@innboard/map-engine';
import type { SupportedLocale } from '@innboard/domain';
import { createI18n } from '@innboard/i18n';
import { I18nextProvider } from '@innboard/i18n/react';
import type { GmRealtime } from '../../src/useGm.js';

export function withLocale(locale: SupportedLocale, children: ReactNode) {
  return <I18nextProvider i18n={createI18n(locale)}>{children}</I18nextProvider>;
}

export const gmDevice = (over: Partial<GmDevice> = {}): GmDevice => ({
  id: 'id-1',
  shortId: 'K7P2',
  name: 'iPad · Safari',
  deviceClass: null,
  status: 'WAITING',
  online: false,
  roundTripMs: null,
  characterId: null,
  label: null,
  lastSeenAt: null,
  ...over,
});

export const gmModule = (over: Partial<GmDevicesModule> = {}): GmDevicesModule => ({
  mode: 'PLANNING',
  lan: [],
  tabletTokenExpiresAt: null,
  devices: [],
  ...over,
});

export const OPEN_CAMPAIGN = { id: 'c-1', name: 'The Forgotten Keep', description: null };

/** Lets a test play the server: it keeps the options the console connected with. */
export function fakeGmRealtime() {
  const state = { options: null as ConnectionOptions | null, closed: 0 };
  const realtime: GmRealtime = {
    connect(options) {
      state.options = options;
      return {
        retryNow() {},
        moveToken: () => Promise.resolve({ ok: true }),
        close: () => void (state.closed += 1),
      };
    },
  };
  const push = (module: GmDevicesModule, revision = 1) =>
    state.options!.onSnapshot({ revision, view: 'gm', modules: { devices: module } });
  /** A snapshot that also carries the maps slice, as the real server sends to the GM. */
  const pushMaps = (maps: GmMapsModule, revision = 1) =>
    state.options!.onSnapshot({
      revision,
      view: 'gm',
      modules: { devices: gmModule(), campaign: OPEN_CAMPAIGN, maps },
    });
  /** A snapshot with the maps, the tokens and the characters, as the real server sends to the GM. */
  const pushCharactersAndTokens = (
    modules: { maps?: GmMapsModule; tokens?: unknown; characters?: unknown },
    revision = 1,
  ) =>
    state.options!.onSnapshot({
      revision,
      view: 'gm',
      modules: { devices: gmModule(), campaign: OPEN_CAMPAIGN, ...modules },
    });
  /** A snapshot naming the open campaign, or none (`null`), as the real server sends to the GM. */
  const pushCampaign = (
    campaign: { id: string; name: string; description?: string | null } | null,
    revision = 1,
    devices: GmDevicesModule = gmModule(),
  ) =>
    state.options!.onSnapshot({
      revision,
      view: 'gm',
      modules: { devices, campaign: campaign && { description: null, ...campaign } },
    });
  return { realtime, state, push, pushMaps, pushCharactersAndTokens, pushCampaign };
}

export function fakeApi(overrides: Partial<Record<keyof Api, unknown>> = {}): Api {
  const reject = () => Promise.reject(new Error('not expected in this test'));
  return {
    join: reject,
    me: reject,
    redeem: reject,
    genericQr: reject,
    devices: reject,
    assign: reject,
    labelDevice: reject,
    revoke: reject,
    localTvCode: reject,
    tabletQr: reject,
    gmQr: reject,
    startSession: reject,
    stopSession: reject,
    network: reject,
    campaigns: reject,
    nameProblems: reject,
    backups: async () => [],
    orphanBackups: async () => [],
    demoTried: async () => false,
    tryDemo: async () => 'demo',
    rebuildCampaign: reject,
    createCampaign: reject,
    openCampaign: reject,
    closeCampaign: reject,
    addCampaignFolder: reject,
    locateCampaign: reject,
    forgetCampaign: reject,
    archiveCampaign: reject,
    unarchiveCampaign: reject,
    renameCampaign: reject,
    describeCampaign: reject,
    maps: reject,
    createDungeon: reject,
    renameDungeon: reject,
    deleteDungeon: reject,
    uploadMap: reject,
    drawings: reject,
    createDrawnMap: reject,
    patchMap: reject,
    replaceImage: reject,
    setPlayerImage: reject,
    removePlayerImage: reject,
    deleteMap: reject,
    createArea: reject,
    patchArea: reject,
    patchDrawn: reject,
    deleteArea: reject,
    showMap: reject,
    handouts: reject,
    setHandoutStatus: reject,
    grantHandout: reject,
    revokeHandout: reject,
    showHandout: reject,
    createHandout: reject,
    patchHandout: reject,
    deleteHandout: reject,
    createPictureHandout: reject,
    replaceHandoutImage: reject,
    ...overrides,
  } as unknown as Api;
}

/** The REST answers the console reads when it opens, so the health cards fill in. */
export function stubHealth(fetchStub: (impl: typeof fetch) => void, lanEnabled = false) {
  const body = (data: unknown) => new Response(JSON.stringify({ data }), { status: 200 });
  fetchStub((async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.endsWith('/health'))
      return body({ status: 'OK', version: '0.1.0', apiVersion: 'v1', database: 'CONNECTED' });
    return body({
      applicationVersion: '0.1.0',
      apiVersion: 'v1',
      serverStatus: 'RUNNING',
      lanEnabled,
      supportedLocales: ['en', 'it'],
    });
  }) as typeof fetch);
}

export const gmArea = (over: Partial<GmArea> = {}): GmArea => ({
  id: 'a-1',
  name: 'Treasure behind the false wall',
  column: 6,
  row: 2,
  width: 4,
  height: 3,
  hidden: true,
  ...over,
});

export const gmMap = (over: Partial<GmMap> = {}): GmMap => ({
  id: 'm-1',
  name: 'Vault of the lich',
  caption: 'The cellar',
  position: 0,
  width: 700,
  height: 420,
  columns: 10,
  rows: 6,
  grid: { enabled: true, cellSize: 70, offsetX: 0, offsetY: 0 },
  source: 'IMAGE',
  hasPlayerVersion: false,
  large: false,
  areas: [],
  drawn: null,
  originalUrl: '/api/v1/maps/m-1/image?variant=original&k=aaaaaaaaaaaa',
  playerUrl: null,
  error: null,
  ...over,
});

export const gmDungeon = (over: Partial<GmDungeon> = {}): GmDungeon => ({
  id: 'd-1',
  name: 'Lich crypt',
  position: 0,
  maps: [gmMap()],
  ...over,
});

export const gmMaps = (over: Partial<GmMapsModule> = {}): GmMapsModule => ({
  activeMapId: null,
  dungeons: [gmDungeon()],
  ...over,
});

/** A map view double that records what the console asked of it, and lets a test play a finished drawing. */
export function fakeMapEngine() {
  const state = {
    created: 0,
    destroyed: 0,
    maps: [] as Array<MapModel | null>,
    drawing: false,
    grid: true,
    selected: null as string | null,
    options: null as MapViewOptions | null,
    spot: null as { column: number; row: number } | null,
    lifted: null as string | null,
    held: [] as Array<{ id: string; column: number; row: number }>,
    /** Whether each held move went through, in the order the moves were made. */
    outcomes: [] as Array<Promise<boolean | void>>,
    /** Where the double says the map's squares are on screen; a test that drags sets it. */
    squareAt: (() => null) as MapView['squareAt'],
  };
  const create = (_host: HTMLElement, options: MapViewOptions): Promise<MapView> => {
    state.created += 1;
    state.options = options;
    return Promise.resolve({
      setMap: (map) => void state.maps.push(map),
      setShowGrid: (show) => void (state.grid = show),
      setDrawing: (on) => void (state.drawing = on),
      setSelectedArea: (id) => void (state.selected = id),
      setSpot: (spot) => void (state.spot = spot),
      setLiftedToken: (id) => void (state.lifted = id),
      squareAt: (point) => state.squareAt(point),
      holdMove: (id, square, outcome) => {
        state.held.push({ id, ...square });
        state.outcomes.push(outcome);
      },
      fit: () => undefined,
      findOwn: () => undefined,
      state: 'ready',
      destroy: () => void (state.destroyed += 1),
    });
  };
  return { create, state, lastMap: () => state.maps.at(-1) ?? null };
}
