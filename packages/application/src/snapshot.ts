import type { Device, DeviceClass, DeviceStatus } from '@innboard/domain';
import type { CharacterHold } from './character-holds.js';
import type { DeviceService } from './device-service.js';
import type { JoinTokenService } from './join-token-service.js';
import type { LanAddress, ServerMode } from './ports.js';
import type { SessionController } from './session-controller.js';
import type { StateBus } from './state-bus.js';

/** What a page declares it wants to open. The server compares it with the session's capabilities. */
export type ViewName = 'gm' | 'interactive' | 'display' | 'player' | 'join';

/** Who a snapshot is for. Everything a viewer may see is decided from this and nothing else. */
export type Viewer =
  | { kind: 'GM' }
  | { kind: 'DEVICE'; deviceClass: DeviceClass; deviceId: string }
  | { kind: 'WAITING'; shortId: string };

/**
 * A slice of the shared state (ARCHITECTURE §14.4). `load` reads it once per change; `filter`
 * returns exactly what one viewer may receive. The core never sends raw state, and a feature that
 * adds data some viewer must not see adds a test that searches what that viewer received.
 */
export interface StateModule<State = unknown, View = unknown> {
  readonly id: string;
  load(): Promise<State>;
  filter(state: State, viewer: Viewer): View;
}

export interface Snapshot {
  /** Increases with every committed change; a client ignores an older one within a connection. */
  revision: number;
  view: ViewName;
  modules: Record<string, unknown>;
}

export interface LoadedState {
  revision: number;
  byModule: ReadonlyMap<string, unknown>;
}

export class SnapshotService {
  constructor(
    private readonly modules: readonly StateModule[],
    private readonly bus: StateBus,
  ) {}

  /** Reads every module once; the result is shared by all viewers of this revision. */
  async load(): Promise<LoadedState> {
    const revision = this.bus.revision;
    const byModule = new Map<string, unknown>();
    for (const module of this.modules) byModule.set(module.id, await module.load());
    return { revision, byModule };
  }

  project(loaded: LoadedState, viewer: Viewer, view: ViewName): Snapshot {
    const modules: Record<string, unknown> = {};
    for (const module of this.modules) {
      const view = module.filter(loaded.byModule.get(module.id), viewer);
      // A module with nothing for this viewer is left out entirely, so a waiting device cannot even see that it exists.
      if (view !== undefined) modules[module.id] = view;
    }
    return { revision: loaded.revision, view, modules };
  }
}

/** Which devices have an open realtime connection right now. */
export interface PresenceReader {
  online(): ReadonlySet<string>;
  /** The latest heartbeat round trip in milliseconds, per connected device. */
  roundTrips(): ReadonlyMap<string, number>;
}

interface DevicesState {
  devices: readonly Device[];
  /** The open campaign's holds: which character each phone holds, for the GM's list. */
  holds: readonly CharacterHold[];
  online: ReadonlySet<string>;
  roundTrips: ReadonlyMap<string, number>;
  mode: ServerMode;
  lan: readonly LanAddress[];
  tabletTokenExpiresAt: string | null;
}

export interface GmDeviceView {
  id: string;
  shortId: string;
  name: string;
  deviceClass: DeviceClass | null;
  status: DeviceStatus;
  online: boolean;
  /** The heartbeat round trip in milliseconds; `null` when offline or not measured yet. GM only. */
  roundTripMs: number | null;
  /** The character this phone holds. The GM sees it; no other view does. */
  characterId: string | null;
  /** The GM's own name for the device. GM only, like everything in this view. */
  label: string | null;
  lastSeenAt: string | null;
}

/** A device as the GM sees it: never a cookie or its hash. The REST list and the snapshot share this shape. */
export function toGmDeviceView(
  device: Device,
  online: boolean,
  characterId: string | null,
  roundTripMs: number | null,
): GmDeviceView {
  return {
    id: device.id,
    shortId: device.shortId,
    name: device.name,
    deviceClass: device.deviceClass,
    status: device.status,
    online,
    roundTripMs: online ? roundTripMs : null,
    characterId,
    label: device.label,
    lastSeenAt: device.lastSeenAt,
  };
}

export type DevicesView =
  | {
      mode: ServerMode;
      lan: LanAddress[];
      tabletTokenExpiresAt: string | null;
      devices: GmDeviceView[];
    }
  | { deviceClass: DeviceClass }
  | { shortId: string };

/**
 * The devices slice. The GM sees every device and the session; an assigned device sees only its
 * own class; a waiting device sees only its short ID and **nothing of the game**.
 * Cookies, cookie hashes, the GM key and join tokens are never part of it.
 */
export function devicesModule(deps: {
  devices: DeviceService;
  session: SessionController;
  tokens: JoinTokenService;
  presence: PresenceReader;
}): StateModule<DevicesState, DevicesView> {
  return {
    id: 'devices',
    async load() {
      return {
        devices: await deps.devices.list(),
        holds: await deps.devices.holds(),
        online: deps.presence.online(),
        roundTrips: deps.presence.roundTrips(),
        mode: deps.session.mode(),
        lan: deps.session.addresses(),
        tabletTokenExpiresAt: deps.tokens.tabletExpiry()?.toISOString() ?? null,
      };
    },
    filter(state, viewer) {
      switch (viewer.kind) {
        case 'GM':
          return {
            mode: state.mode,
            lan: state.lan.map(({ address, port, url }) => ({ address, port, url })),
            tabletTokenExpiresAt: state.tabletTokenExpiresAt,
            devices: state.devices.map((device) =>
              toGmDeviceView(
                device,
                state.online.has(device.id),
                state.holds.find((hold) => hold.deviceId === device.id)?.characterId ?? null,
                state.roundTrips.get(device.id) ?? null,
              ),
            ),
          };
        case 'DEVICE':
          return { deviceClass: viewer.deviceClass };
        case 'WAITING':
          return { shortId: viewer.shortId };
      }
    },
  };
}
