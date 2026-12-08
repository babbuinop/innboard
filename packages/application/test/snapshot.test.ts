import { describe, expect, it } from 'vitest';
import { expectNoSecret } from '@innboard/test-utils';
import { DeviceService } from '../src/device-service.js';
import { JoinTokenService } from '../src/join-token-service.js';
import { SessionController } from '../src/session-controller.js';
import {
  devicesModule,
  SnapshotService,
  type PresenceReader,
  type Viewer,
} from '../src/snapshot.js';
import { StateBus } from '../src/state-bus.js';
import {
  FakeClock,
  FakeLanListener,
  FakeSecrets,
  InMemoryDeviceRepository,
  inMemoryCampaign,
  InMemoryMapStore,
  noRecord,
  noSignals,
  SequentialIds,
} from './support/fakes.js';

async function setup() {
  const clock = new FakeClock();
  const secrets = new FakeSecrets();
  const bus = new StateBus();
  const tokens = new JoinTokenService({ clock, secrets });
  const devices = new DeviceService({
    devices: new InMemoryDeviceRepository(),
    campaign: inMemoryCampaign(new InMemoryMapStore()),
    secrets,
    ids: new SequentialIds(),
    clock,
    bus,
    tokens,
  });
  const session = new SessionController({
    listener: new FakeLanListener(),
    signals: noSignals,
    bus,
    campaignOpen: () => true,
    recorder: noRecord,
  });
  const online = new Set<string>();
  const roundTrips = new Map<string, number>();
  const presence: PresenceReader = { online: () => online, roundTrips: () => roundTrips };
  const snapshots = new SnapshotService(
    [devicesModule({ devices, session, tokens, presence })],
    bus,
  );

  const tv = await devices.join(null);
  await devices.assign(tv.device.id, 'DISPLAY');
  const phone = await devices.join(null);
  await devices.assign(phone.device.id, 'PLAYER');
  const waiting = await devices.join(null);
  await session.start();
  const tablet = tokens.createTabletToken();
  online.add(tv.device.id);

  const viewers: Record<string, Viewer> = {
    gm: { kind: 'GM' },
    tv: { kind: 'DEVICE', deviceClass: 'DISPLAY', deviceId: tv.device.id },
    phone: { kind: 'DEVICE', deviceClass: 'PLAYER', deviceId: phone.device.id },
    waiting: { kind: 'WAITING', shortId: waiting.device.shortId },
  };
  return { snapshots, viewers, tv, phone, waiting, tablet, bus };
}

describe('the devices module, per viewer', () => {
  it('shows the GM every device, who is online, and the session', async () => {
    const { snapshots, viewers, tv, waiting } = await setup();
    const snapshot = snapshots.project(await snapshots.load(), viewers.gm!, 'gm');
    const view = snapshot.modules.devices as {
      mode: string;
      lan: unknown[];
      devices: Array<Record<string, unknown>>;
    };
    expect(snapshot.view).toBe('gm');
    expect(view.mode).toBe('SESSION');
    expect(view.lan).toHaveLength(1);
    expect(view.devices.map((d) => d.shortId)).toContain(waiting.device.shortId);
    expect(view.devices.find((d) => d.id === tv.device.id)).toMatchObject({
      online: true,
      deviceClass: 'DISPLAY',
    });
  });

  it('shows an assigned device only its own class', async () => {
    const { snapshots, viewers } = await setup();
    expect(snapshots.project(await snapshots.load(), viewers.tv!, 'display').modules).toEqual({
      devices: { deviceClass: 'DISPLAY' },
    });
    expect(snapshots.project(await snapshots.load(), viewers.phone!, 'player').modules).toEqual({
      devices: { deviceClass: 'PLAYER' },
    });
  });

  it('shows a waiting device only its short id: nothing of the game', async () => {
    const { snapshots, viewers, waiting } = await setup();
    expect(snapshots.project(await snapshots.load(), viewers.waiting!, 'join').modules).toEqual({
      devices: { shortId: waiting.device.shortId },
    });
  });

  it('carries the revision of the moment it was loaded', async () => {
    const { snapshots, viewers, bus } = await setup();
    const loaded = await snapshots.load();
    bus.commit();
    expect(snapshots.project(loaded, viewers.tv!, 'display').revision).toBe(loaded.revision);
    expect((await snapshots.load()).revision).toBe(loaded.revision + 1);
  });
});

describe('secrets never reach a snapshot (secret search)', () => {
  it('no viewer, the GM included, receives a cookie, a cookie hash or the tablet token', async () => {
    const { snapshots, viewers, tv, phone, waiting, tablet } = await setup();
    const loaded = await snapshots.load();
    const received = Object.entries(viewers).map(([label, viewer]) => ({
      label: `snapshot for ${label}`,
      payload: snapshots.project(loaded, viewer, 'gm'),
    }));
    for (const secret of [
      tablet.token,
      tv.cookieToken!,
      phone.cookieToken!,
      waiting.cookieToken!,
      tv.device.cookieHash,
    ]) {
      expectNoSecret(secret, received);
    }
  });
});
