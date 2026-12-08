import {
  gmCharactersModuleSchema,
  gmDevicesResponseSchema,
  moveTokenAckSchema,
  tableMapsModuleSchema,
  tableTokensModuleSchema,
  TOKEN_MOVE_EVENT,
} from '@innboard/contracts';
import { expectNoSecret } from '@innboard/test-utils';
import { openSocket, sleep, TestClient, until, type Listening } from './test-server.js';

/** The class the GM gives a device from the console's device list. */
export type DeviceClass = 'INTERACTIVE' | 'DISPLAY' | 'PLAYER';

/** The realtime view a device of each class asks for. */
const VIEW_OF: Record<DeviceClass, string> = {
  INTERACTIVE: 'interactive',
  DISPLAY: 'display',
  PLAYER: 'player',
};

/** A device on the LAN with its realtime connection open: what a tablet, a TV or a phone is to a test. */
export interface Device {
  label: string;
  deviceClass: DeviceClass;
  /** Everything this device received over HTTP and Socket.IO, for the secret search. */
  client: TestClient;
  listening: Listening;
  /** The last snapshot's module of this name, as the device received it. */
  latest(module: string): unknown;
  /** The map the table shows, as this device's last snapshot has it (`null` before one is chosen). */
  tableMap(): TableMap | null;
  /** The tokens this device sees on that map: hidden ones are not sent. */
  tableTokens(): TableToken[];
  /** The picture of the table's map as this device fetches it (the SVG of a drawn map). */
  picture(): Promise<string>;
  /** The titles of the handouts this device holds, and the one it shows (`null` for the map). */
  handoutTitles(): string[];
  shownTitle(): string | null;
  /** Moves a token over the realtime connection, as a phone or the tablet does. */
  moveToken(instanceId: string, column: number, row: number): Promise<TokenMoveAck>;
}

/**
 * What a device's snapshot holds is checked against the table's contract, which refuses fields it does not know. When
 * that fails, say which device got what, in words, instead of a bare schema error.
 */
function asReceived<T>(label: string, what: string, parse: () => T): T {
  try {
    return parse();
  } catch (error) {
    const issues = (error as { issues?: Array<{ path: PropertyKey[]; message: string }> }).issues;
    const detail = issues
      ? issues.map((issue) => issue.path.map(String).join('.') + ': ' + issue.message).join('; ')
      : String((error as Error).message);
    throw new Error(
      label + ' received ' + what + ' that the table contract does not allow: ' + detail,
      { cause: error },
    );
  }
}

export type TableMap = NonNullable<ReturnType<typeof tableMapsModuleSchema.parse>['map']>;
export type TableToken = ReturnType<typeof tableTokensModuleSchema.parse>['tokens'][number];
export type TokenMoveAck = ReturnType<typeof moveTokenAckSchema.parse>;

/**
 * The devices of one evening: joined from the LAN address, classified by the GM, and listening. It plays the part
 * the GM's console plays (assign a class) and the part the devices play (join, claim a character, open the realtime
 * connection), with the real server on the other end. It holds no campaign content.
 */
export class Evening {
  readonly devices: Device[] = [];

  constructor(
    private lan: string,
    /** The GM, holding the GM key. */
    public gm: TestClient,
  ) {}

  /** The GM's characters, as the console lists them. */
  async characters() {
    const reply = await this.gm.get('/api/v1/characters');
    return gmCharactersModuleSchema.parse((reply.json as { data: unknown }).data).characters;
  }

  /** A new device joins, and the GM gives it a class. Returns the device's own client (its cookie). */
  async join(label: string, deviceClass: DeviceClass): Promise<TestClient> {
    const client = new TestClient(this.lan, label);
    const shortId = await client.join();
    const devices = gmDevicesResponseSchema.parse((await this.gm.get('/api/v1/devices')).json).data;
    const device = devices.find((d) => d.shortId === shortId);
    if (!device) throw new Error(label + ' joined, but the GM does not see it in the device list.');
    const assigned = await this.gm.post('/api/v1/devices/' + device.id + '/assign', {
      body: { deviceClass },
      view: 'gm',
    });
    if (assigned.status >= 300)
      throw new Error(
        'The GM could not make ' + label + ' a ' + deviceClass + ' (' + assigned.status + ').',
      );
    return client;
  }

  /** Opens a device's realtime connection and waits for its first snapshot. */
  async connect(label: string, deviceClass: DeviceClass, client: TestClient): Promise<Device> {
    const listening = await openSocket(this.lan, VIEW_OF[deviceClass], client);
    await until(() => listening.snapshots.length > 0, label + "'s first snapshot");
    const device: Device = {
      label,
      deviceClass,
      client,
      listening,
      latest: (module) => listening.snapshots.at(-1)?.modules[module],
      tableMap: () =>
        asReceived(label, 'a map', () => tableMapsModuleSchema.parse(device.latest('maps'))).map ??
        null,
      tableTokens: () =>
        asReceived(label, 'tokens', () => tableTokensModuleSchema.parse(device.latest('tokens')))
          .tokens,
      async picture() {
        const map = device.tableMap();
        if (!map) throw new Error(label + ' has no map to draw.');
        return (await client.get(map.imageUrl, { exact: true })).text;
      },
      handoutTitles() {
        const module = device.latest('handouts') as
          { handouts?: Array<{ title: string }> } | undefined;
        return (module?.handouts ?? []).map((h) => h.title);
      },
      shownTitle() {
        const module = device.latest('handouts') as
          { shown?: { title: string } | null } | undefined;
        return module?.shown?.title ?? null;
      },
      async moveToken(instanceId, column, row) {
        const ack: unknown = await listening.socket
          .timeout(3000)
          .emitWithAck(TOKEN_MOVE_EVENT, { instanceId, column, row });
        return moveTokenAckSchema.parse(ack);
      },
    };
    this.devices.push(device);
    return device;
  }

  async tablet(label = 'tablet'): Promise<Device> {
    return this.connect(label, 'INTERACTIVE', await this.join(label, 'INTERACTIVE'));
  }

  async tv(label = 'tv'): Promise<Device> {
    return this.connect(label, 'DISPLAY', await this.join(label, 'DISPLAY'));
  }

  /** A phone that takes the character of that name. */
  async phone(label: string, characterName: string): Promise<Device> {
    const character = (await this.characters()).find((c) => c.name === characterName);
    if (!character) throw new Error('There is no character named ' + characterName + '.');
    const client = await this.join(label, 'PLAYER');
    const claimed = await client.post('/api/v1/devices/me/character', {
      body: { characterId: character.id },
      view: 'player',
    });
    if (claimed.status !== 200)
      throw new Error(label + ' could not take ' + characterName + ' (' + claimed.status + ').');
    return this.connect(label, 'PLAYER', client);
  }

  /** The id the GM's device list gives the device of a class (the first one, if there are several). */
  async deviceIdOf(deviceClass: DeviceClass): Promise<string> {
    const devices = gmDevicesResponseSchema.parse((await this.gm.get('/api/v1/devices')).json).data;
    const device = devices.find((d) => d.deviceClass === deviceClass);
    if (!device) throw new Error('No device is classified ' + deviceClass + '.');
    return device.id;
  }

  /**
   * Waits until `check` holds on every device. On a timeout it names the beat and the devices that still fail, so a
   * rehearsal that stops says where, in the words of the evening.
   */
  async everyDevice(
    what: string,
    check: (device: Device) => boolean | Promise<boolean>,
    timeoutMs = 4000,
  ): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const failing: string[] = [];
      for (const device of this.devices) if (!(await check(device))) failing.push(device.label);
      if (failing.length === 0) return;
      if (Date.now() > deadline)
        throw new Error('Beat failed: ' + what + '. Still wrong on: ' + failing.join(', '));
      await sleep(20);
    }
  }

  /**
   * Searches everything the devices received for each secret. The failure names the device, the secret and the place
   * it appeared: `tablet received "Hidden vault": Secret leaked in "display socket: state.snapshot": found …`.
   * Pass `only` to look at some devices (a letter that was one phone's, and no other's).
   */
  expectNoSecrets(secrets: readonly string[], only: readonly Device[] = this.devices): void {
    for (const device of only)
      for (const secret of secrets) {
        try {
          expectNoSecret(secret, device.client.received);
        } catch (error) {
          throw new Error(
            device.label + ' received ' + JSON.stringify(secret) + ': ' + (error as Error).message,
            { cause: error },
          );
        }
      }
  }

  /**
   * Brings the evening back after the server restarted: closes the old connections, points every device and the GM at
   * the new address, and connects each device again with the cookie it already holds. Returns the new device objects;
   * the ones from before are dead.
   */
  async reconnect(lan: string, gm: TestClient): Promise<Device[]> {
    const before = this.devices.splice(0);
    for (const device of before) device.listening.socket.close();
    this.lan = lan;
    this.gm = gm;
    for (const device of before) device.client.rebase(lan);
    return Promise.all(before.map((d) => this.connect(d.label, d.deviceClass, d.client)));
  }

  /** Closes every realtime connection. */
  closeSockets(): void {
    for (const device of this.devices.splice(0)) device.listening.socket.close();
  }
}
