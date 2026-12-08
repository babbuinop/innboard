import type {
  Asset,
  Character,
  Device,
  DeviceStatus,
  Dungeon,
  GameMap,
  MapArea,
  TokenDefinition,
  TokenInstance,
} from '@innboard/domain';
import { DomainError as DomainErrorClass, type DomainError } from '@innboard/domain';
import type { CharacterHold, CharacterHoldRepository } from '../../src/character-holds.js';
import type { HandoutGrantRepository } from '../../src/handout-grants.js';
import type { NoteFiles } from '../../src/note-service.js';
import { noDrawings, type DrawingSource } from '../../src/drawing-source.js';
import type { CampaignScope, OpenCampaign } from '../../src/open-campaign.js';
import type { ScreenHandout, ScreenHandoutRepository } from '../../src/screen-handouts.js';
import type { SceneMarkRepository } from '../../src/scene-marks.js';
import type { SessionRecordRepository, SessionRecorder } from '../../src/session-records.js';
import type {
  AssetRepository,
  AssetStore,
  CharacterRepository,
  Clock,
  DungeonRepository,
  HandoutRepository,
  MapAreaRepository,
  MapRepository,
  SessionSignals,
  TableStateRepository,
  TokenDefinitionRepository,
  TokenInstanceRepository,
  UnitOfWork,
  DeviceRepository,
  IdGenerator,
  LanAddress,
  LanListener,
  SecretService,
} from '../../src/ports.js';

/** Test doubles for the application layer. Not exported from the package. */

export class FakeClock implements Clock {
  constructor(private time = new Date('2026-11-23T15:00:00.000Z')) {}
  now(): Date {
    return new Date(this.time);
  }
  advance(ms: number): void {
    this.time = new Date(this.time.getTime() + ms);
  }
}

export class SequentialIds implements IdGenerator {
  private n = 0;
  next(): string {
    this.n += 1;
    return `id-${this.n}`;
  }
}

/** Predictable secrets: `tok-1`, `tok-2`… and a transparent hash, so tests can reason about them. */
export class FakeSecrets implements SecretService {
  private tokens = 0;
  private ids = 0;
  private readonly queue: string[] = [];

  /** Makes the next `shortId()` calls return these values first (to force a collision). */
  queueShortIds(...values: string[]): void {
    this.queue.push(...values);
  }
  randomToken(): string {
    this.tokens += 1;
    return `tok-${this.tokens}-0123456789abcdef`;
  }
  shortId(): string {
    const queued = this.queue.shift();
    if (queued) return queued;
    this.ids += 1;
    return `AB${String(this.ids).padStart(2, '2')}`.slice(0, 4).replace(/[01IO]/g, '2');
  }
  /** Deterministic and one-way enough for tests: the output never contains the input. */
  hash(secret: string): string {
    let h = 5381;
    for (const character of secret) h = ((h * 33) ^ character.charCodeAt(0)) >>> 0;
    return `hash:${h.toString(16)}`;
  }
  equals(a: string, b: string): boolean {
    return a === b;
  }
  /** Distinguishes different bytes, and is the same for the same bytes. */
  checksum(bytes: Uint8Array): string {
    let h = 5381;
    for (const byte of bytes) h = ((h * 33) ^ byte) >>> 0;
    return `${bytes.length.toString(16).padStart(8, '0')}${h.toString(16).padStart(8, '0')}`.padEnd(
      64,
      '0',
    );
  }
}

export class InMemoryDeviceRepository implements DeviceRepository {
  readonly rows = new Map<string, Device>();
  async insert(device: Device): Promise<void> {
    if (
      [...this.rows.values()].some(
        (d) => d.shortId === device.shortId || d.cookieHash === device.cookieHash,
      )
    ) {
      throw new Error('UNIQUE constraint failed');
    }
    this.rows.set(device.id, device);
  }
  async update(device: Device): Promise<void> {
    this.rows.set(device.id, device);
  }
  async findById(id: string): Promise<Device | null> {
    return this.rows.get(id) ?? null;
  }
  async findByCookieHash(hash: string): Promise<Device | null> {
    return [...this.rows.values()].find((d) => d.cookieHash === hash) ?? null;
  }
  async findByShortId(shortId: string): Promise<Device | null> {
    return [...this.rows.values()].find((d) => d.shortId === shortId) ?? null;
  }
  async list(): Promise<Device[]> {
    return [...this.rows.values()]
      .filter((d) => d.status !== 'REVOKED')
      .sort(
        (a, b) =>
          Number(b.status === 'WAITING') - Number(a.status === 'WAITING') ||
          a.createdAt.localeCompare(b.createdAt),
      );
  }
  async count(status: DeviceStatus): Promise<number> {
    return [...this.rows.values()].filter((d) => d.status === status).length;
  }
}

/** Which phone holds which character, in memory: the same two uniques as the campaign database's `character_holds`. */
export class InMemoryCharacterHoldRepository implements CharacterHoldRepository {
  readonly rows = new Map<string, string>();
  async list(): Promise<CharacterHold[]> {
    return [...this.rows].map(([characterId, deviceId]) => ({ characterId, deviceId }));
  }
  async findByDevice(deviceId: string): Promise<CharacterHold | null> {
    return (await this.list()).find((hold) => hold.deviceId === deviceId) ?? null;
  }
  async findByCharacter(characterId: string): Promise<CharacterHold | null> {
    return (await this.list()).find((hold) => hold.characterId === characterId) ?? null;
  }
  async set(hold: CharacterHold): Promise<void> {
    if (this.rows.has(hold.characterId) && this.rows.get(hold.characterId) !== hold.deviceId)
      throw new DomainErrorClass('CHARACTER_TAKEN');
    for (const [characterId, deviceId] of this.rows)
      if (deviceId === hold.deviceId) this.rows.delete(characterId);
    this.rows.set(hold.characterId, hold.deviceId);
  }
  async clearDevice(deviceId: string): Promise<void> {
    for (const [characterId, held] of this.rows)
      if (held === deviceId) this.rows.delete(characterId);
  }
}

/** What the screens show, in memory: the unit tests of the device service never look at it. */
export class InMemoryScreenHandoutRepository implements ScreenHandoutRepository {
  readonly rows = new Map<string, string>();
  async list(): Promise<ScreenHandout[]> {
    return [...this.rows].map(([target, handoutId]) => ({ target, handoutId }));
  }
  async set({ target, handoutId }: ScreenHandout): Promise<void> {
    this.rows.set(target, handoutId);
  }
  async clear(target: string): Promise<void> {
    this.rows.delete(target);
  }
  async clearHandout(handoutId: string): Promise<void> {
    for (const [target, shown] of this.rows) if (shown === handoutId) this.rows.delete(target);
  }
}

export class FakeLanListener implements LanListener {
  opened = 0;
  closed = 0;
  failWith: DomainError | null = null;
  async open(): Promise<LanAddress[]> {
    if (this.failWith) throw this.failWith;
    this.opened += 1;
    return [{ address: '192.168.1.50', port: 47821, url: 'http://192.168.1.50:47821' }];
  }
  async close(): Promise<void> {
    this.closed += 1;
  }
}

/** For tests that do not care what the TVs are told about a session. */
export const noSignals: SessionSignals = { started: () => {}, ending: () => {} };

/** For tests that do not care about the evening's record. */
export const noRecord: SessionRecorder = {
  started: async () => {},
  alive: async () => {},
  ended: async () => null,
};

export class FakeAssetStore implements AssetStore {
  readonly files = new Map<string, Uint8Array>();
  async put(storageKey: string, bytes: Uint8Array): Promise<void> {
    this.files.set(storageKey, bytes);
  }
  async remove(storageKey: string): Promise<void> {
    this.files.delete(storageKey);
  }
}

/**
 * In-memory implementations of every map repository over shared state, so a test can look at what
 * was stored. Not part of the package's public surface.
 */
export class InMemoryMapStore {
  readonly assets = new Map<string, Asset>();
  readonly dungeons = new Map<string, Dungeon>();
  readonly maps = new Map<string, GameMap>();
  readonly areas = new Map<string, MapArea>();
  readonly characters = new Map<string, Character>();
  readonly definitions = new Map<string, TokenDefinition>();
  readonly instances = new Map<string, TokenInstance>();
  active: string | null = null;

  readonly assetRepository: AssetRepository = {
    insert: async (asset) => void this.assets.set(asset.id, asset),
    findById: async (id) => this.assets.get(id) ?? null,
    findByChecksum: async (checksum) =>
      [...this.assets.values()].find((a) => a.checksum === checksum) ?? null,
    list: async () => [...this.assets.values()],
    delete: async (id) => void this.assets.delete(id),
    isReferenced: async (id) =>
      [...this.maps.values()].some((m) => m.backgroundAssetId === id || m.playerAssetId === id),
  };

  readonly dungeonRepository: DungeonRepository = {
    list: async () => [...this.dungeons.values()].sort((a, b) => a.position - b.position),
    findById: async (id) => this.dungeons.get(id) ?? null,
    insert: async (dungeon) => void this.dungeons.set(dungeon.id, dungeon),
    update: async (dungeon) => void this.dungeons.set(dungeon.id, dungeon),
    delete: async (id) => void this.dungeons.delete(id),
  };

  readonly mapRepository: MapRepository = {
    list: async () => [...this.maps.values()].sort((a, b) => a.position - b.position),
    findById: async (id) => this.maps.get(id) ?? null,
    insert: async (map) => void this.maps.set(map.id, map),
    update: async (map) => void this.maps.set(map.id, map),
    delete: async (id) => {
      this.maps.delete(id);
      for (const area of [...this.areas.values()])
        if (area.mapId === id) this.areas.delete(area.id);
      for (const instance of [...this.instances.values()])
        if (instance.mapId === id) this.instances.delete(instance.id);
      if (this.active === id) this.active = null;
    },
    count: async () => this.maps.size,
    countInDungeon: async (dungeonId) =>
      [...this.maps.values()].filter((m) => m.dungeonId === dungeonId).length,
    maxPosition: async (dungeonId) =>
      Math.max(
        -1,
        ...[...this.maps.values()].filter((m) => m.dungeonId === dungeonId).map((m) => m.position),
      ),
  };

  readonly areaRepository: MapAreaRepository = {
    list: async () => [...this.areas.values()],
    listForMap: async (mapId) => [...this.areas.values()].filter((a) => a.mapId === mapId),
    findById: async (id) => this.areas.get(id) ?? null,
    insert: async (area) => void this.areas.set(area.id, area),
    update: async (area) => void this.areas.set(area.id, area),
    delete: async (id) => void this.areas.delete(id),
  };

  /** Which phone holds which character: deleting a character deletes its hold, as the campaign database's cascade does. */
  readonly holds = new InMemoryCharacterHoldRepository();

  readonly characterRepository: CharacterRepository = {
    list: async () =>
      [...this.characters.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    findById: async (id) => this.characters.get(id) ?? null,
    insert: async (character) => void this.characters.set(character.id, character),
    update: async (character) => void this.characters.set(character.id, character),
    delete: async (id) => {
      this.characters.delete(id);
      this.holds.rows.delete(id);
      for (const definition of [...this.definitions.values()])
        if (definition.characterId === id) this.deleteDefinition(definition.id);
    },
    count: async () => this.characters.size,
  };

  private deleteDefinition(id: string): void {
    this.definitions.delete(id);
    for (const instance of [...this.instances.values()])
      if (instance.definitionId === id) this.instances.delete(instance.id);
  }

  readonly definitionRepository: TokenDefinitionRepository = {
    list: async () => [...this.definitions.values()],
    findById: async (id) => this.definitions.get(id) ?? null,
    findByCharacterId: async (characterId) =>
      [...this.definitions.values()].find((d) => d.characterId === characterId) ?? null,
    insert: async (definition) => void this.definitions.set(definition.id, definition),
    update: async (definition) => void this.definitions.set(definition.id, definition),
    delete: async (id) => this.deleteDefinition(id),
  };

  readonly instanceRepository: TokenInstanceRepository = {
    list: async () => [...this.instances.values()],
    listForMap: async (mapId) => [...this.instances.values()].filter((i) => i.mapId === mapId),
    findById: async (id) => this.instances.get(id) ?? null,
    insert: async (instance) => void this.instances.set(instance.id, instance),
    update: async (instance) => void this.instances.set(instance.id, instance),
    delete: async (id) => void this.instances.delete(id),
    countOnMap: async (mapId) =>
      [...this.instances.values()].filter((i) => i.mapId === mapId).length,
    countOnMapForDefinition: async (mapId, definitionId) =>
      [...this.instances.values()].filter(
        (i) => i.mapId === mapId && i.definitionId === definitionId,
      ).length,
  };

  readonly tableState: TableStateRepository = {
    activeMapId: async () => this.active,
    setActiveMapId: async (id) => void (this.active = id),
  };
}

/** Runs the work straight away: the in-memory store has nothing to roll back. */
export const passThroughUnitOfWork: UnitOfWork = { run: (work) => work() };

/**
 * A pack with one drawing, `fake/rooms` (two rooms, `hall` and `vault`, and one overlay, `barricade`). It
 * "draws" a short text that says for whom and with what, so a test can see what a rendering was asked with.
 */
export function fakeDrawings(): DrawingSource {
  const geometry = {
    width: 1660,
    height: 880,
    columns: 40,
    rows: 20,
    squareSize: 40,
    spawn: [2, 3] as [number, number],
    rooms: [
      { id: 'hall', label: 'Entrance hall', rects: [{ x: 80, y: 80, width: 200, height: 120 }] },
      {
        id: 'vault',
        label: 'Hidden vault',
        rects: [
          { x: 80, y: 200, width: 120, height: 80 },
          { x: 200, y: 200, width: 40, height: 40 },
        ],
      },
    ],
    overlays: [{ id: 'barricade', label: 'Barricade' }],
  };
  // `fake/second` is a second drawing like the first; `fake/broken` describes fine and throws when it is drawn.
  const provided = ['fake/rooms', 'fake/second', 'fake/broken'];
  return {
    describe(ref) {
      if (!provided.includes(ref)) throw new DomainErrorClass('DRAWING_UNAVAILABLE');
      return geometry;
    },
    drawingIds: () => [...provided],
    isAvailable: (ref) => provided.includes(ref) && ref !== 'fake/broken',
    render(map, viewer) {
      if (!provided.includes(map.drawingRef) || map.drawingRef === 'fake/broken')
        throw new DomainErrorClass('DRAWING_UNAVAILABLE');
      const on = (flags: Record<string, boolean>) =>
        Object.keys(flags)
          .filter((id) => flags[id] === true)
          .join(',');
      return `<svg>${viewer} revealed=${on(map.settings.revealed)} overlays=${on(map.settings.overlays)}</svg>`;
    },
  };
}

/** A repository no unit test of this package reaches; touching it is a mistake in the test. */
const unused = <T extends object>(name: string): T =>
  new Proxy({} as T, {
    get: (_, method) => () => {
      throw new Error(`The in-memory campaign has no ${name} (called ${String(method)}).`);
    },
  });

/**
 * The open campaign over an in-memory store, as the composition root's slot gives it to the services.
 * The handout library and grants live in the server tests, so here they are not wired.
 */
export function inMemoryCampaign(
  store: InMemoryMapStore,
  parts: {
    files?: AssetStore;
    screens?: ScreenHandoutRepository;
    holds?: CharacterHoldRepository;
    drawings?: DrawingSource;
    id?: string;
  } = {},
): OpenCampaign {
  const scope: CampaignScope = {
    dungeons: store.dungeonRepository,
    maps: store.mapRepository,
    areas: store.areaRepository,
    table: store.tableState,
    characters: store.characterRepository,
    definitions: store.definitionRepository,
    instances: store.instanceRepository,
    assets: store.assetRepository,
    sessions: unused<SessionRecordRepository>('session records'),
    marks: unused<SceneMarkRepository>('scene marks'),
    handouts: unused<HandoutRepository>('handout repository'),
    grants: unused<HandoutGrantRepository>('grant repository'),
    screens: parts.screens ?? new InMemoryScreenHandoutRepository(),
    holds: parts.holds ?? store.holds,
    files: parts.files ?? new FakeAssetStore(),
    notes: unused<NoteFiles>('notes'),
    names: async () => ({ folder: 'campaign', entries: [] }),
    drawings: parts.drawings ?? noDrawings,
    uow: passThroughUnitOfWork,
  };
  return { current: () => scope, opened: () => scope, campaignId: () => parts.id ?? 'c-1' };
}
