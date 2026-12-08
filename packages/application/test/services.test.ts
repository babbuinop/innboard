import { beforeEach, describe, expect, it } from 'vitest';
import { DomainError } from '@innboard/domain';
import { DeviceService } from '../src/device-service.js';
import { GmAccessService } from '../src/gm-access-service.js';
import { JoinTokenService, TABLET_TOKEN_TTL_MS } from '../src/join-token-service.js';
import { SessionController } from '../src/session-controller.js';
import { StateBus } from '../src/state-bus.js';
import { deviceHint } from '../src/device-hint.js';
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

async function failure(run: () => Promise<unknown> | unknown): Promise<DomainError> {
  try {
    await run();
  } catch (error) {
    if (error instanceof DomainError) return error;
    throw error;
  }
  throw new Error('expected a DomainError');
}

function build(cap?: number) {
  const clock = new FakeClock();
  const secrets = new FakeSecrets();
  const bus = new StateBus();
  const repository = new InMemoryDeviceRepository();
  const tokens = new JoinTokenService({ clock, secrets });
  const devices = new DeviceService({
    devices: repository,
    campaign: inMemoryCampaign(new InMemoryMapStore()),
    secrets,
    ids: new SequentialIds(),
    clock,
    bus,
    tokens,
    waitingListCap: cap,
  });
  return { clock, secrets, bus, repository, tokens, devices };
}

describe('DeviceService.join', () => {
  it('creates a waiting device and hands back its cookie once', async () => {
    const { devices, repository } = build();
    const result = await devices.join(null, 'Mozilla/5.0 (iPad; CPU OS 17) AppleWebKit Safari/605');
    expect(result.cookieToken).toMatch(/^tok-1-/);
    expect(result.device).toMatchObject({
      status: 'WAITING',
      deviceClass: null,
      name: 'iPad · Safari',
    });
    expect(repository.rows.size).toBe(1);
  });

  it('never stores the cookie itself, only its hash', async () => {
    const { devices, repository, secrets } = build();
    const { cookieToken, device } = await devices.join(null);
    expect(device.cookieHash).toBe(secrets.hash(cookieToken!));
    expect(device.cookieHash).not.toBe(cookieToken);
    expect(JSON.stringify([...repository.rows.values()])).not.toContain(cookieToken!);
  });

  it('is idempotent: the same cookie is the same device, with no second row and no new cookie', async () => {
    const { devices, repository, bus } = build();
    const first = await devices.join(null);
    const revisionAfterFirst = bus.revision;
    const second = await devices.join(first.cookieToken);
    expect(second.device.id).toBe(first.device.id);
    expect(second.cookieToken).toBeNull();
    expect(repository.rows.size).toBe(1);
    expect(bus.revision).toBe(revisionAfterFirst);
  });

  it('treats an unknown cookie as a new device', async () => {
    const { devices, repository } = build();
    await devices.join('tok-forged-0000000000000000');
    expect(repository.rows.size).toBe(1);
  });

  it('commits a change so the GM console hears about the new device', async () => {
    const { devices, bus } = build();
    const heard: number[] = [];
    bus.subscribe((revision) => heard.push(revision));
    await devices.join(null);
    expect(heard).toEqual([1]);
  });

  it('caps the waiting list and says so with a stable code', async () => {
    const { devices } = build(2);
    await devices.join(null);
    await devices.join(null);
    expect((await failure(() => devices.join(null))).code).toBe('WAITING_LIST_FULL');
  });

  it('frees a place when a waiting device is assigned', async () => {
    const { devices } = build(1);
    const { device } = await devices.join(null);
    await devices.assign(device.id, 'DISPLAY');
    await expect(devices.join(null)).resolves.toBeDefined();
  });

  it('draws another short id when the first collides', async () => {
    const { devices, secrets } = build();
    secrets.queueShortIds('K7P2');
    await devices.join(null);
    secrets.queueShortIds('K7P2', 'K7P3');
    const second = await devices.join(null);
    expect(second.device.shortId).toBe('K7P3');
  });

  it('gives a revoked device a brand new identity at its next join', async () => {
    const { devices } = build();
    const first = await devices.join(null);
    await devices.revoke(first.device.id);
    const again = await devices.join(first.cookieToken);
    expect(again.device.id).not.toBe(first.device.id);
    expect(again.device.status).toBe('WAITING');
    expect(again.cookieToken).not.toBeNull();
  });
});

describe('DeviceService.authenticate, assign, revoke', () => {
  let ctx: ReturnType<typeof build>;
  beforeEach(() => {
    ctx = build();
  });

  it('finds the device behind a cookie, and nobody for a missing or unknown one', async () => {
    const { device, cookieToken } = await ctx.devices.join(null);
    expect((await ctx.devices.authenticate(cookieToken))?.id).toBe(device.id);
    expect(await ctx.devices.authenticate(undefined)).toBeNull();
    expect(await ctx.devices.authenticate('')).toBeNull();
    expect(await ctx.devices.authenticate('tok-nope')).toBeNull();
  });

  it('assigns a class, commits, and keeps it across calls', async () => {
    const { device, cookieToken } = await ctx.devices.join(null);
    const before = ctx.bus.revision;
    const assigned = await ctx.devices.assign(device.id, 'INTERACTIVE');
    expect(assigned).toMatchObject({ status: 'ASSIGNED', deviceClass: 'INTERACTIVE' });
    expect(ctx.bus.revision).toBe(before + 1);
    expect((await ctx.devices.authenticate(cookieToken))?.deviceClass).toBe('INTERACTIVE');
  });

  it('refuses to make a device GM and says what was wrong', async () => {
    const { device } = await ctx.devices.join(null);
    const error = await failure(() => ctx.devices.assign(device.id, 'GM'));
    expect(error).toMatchObject({
      code: 'VALIDATION_ERROR',
      details: [{ field: 'deviceClass', code: 'INVALID' }],
    });
  });

  it('answers NOT_FOUND for an unknown device', async () => {
    expect((await failure(() => ctx.devices.assign('nope', 'DISPLAY'))).code).toBe('NOT_FOUND');
    expect((await failure(() => ctx.devices.revoke('nope'))).code).toBe('NOT_FOUND');
  });

  it('revokes: the cookie stops working and the device leaves the list', async () => {
    const { device, cookieToken } = await ctx.devices.join(null);
    await ctx.devices.assign(device.id, 'PLAYER');
    await ctx.devices.revoke(device.id);
    expect(await ctx.devices.authenticate(cookieToken)).toBeNull();
    expect(await ctx.devices.list()).toHaveLength(0);
    expect((await failure(() => ctx.devices.assign(device.id, 'PLAYER'))).code).toBe(
      'DEVICE_REVOKED',
    );
  });

  it('lists waiting devices first', async () => {
    const a = await ctx.devices.join(null);
    await ctx.devices.assign(a.device.id, 'DISPLAY');
    ctx.clock.advance(1000);
    const b = await ctx.devices.join(null);
    expect((await ctx.devices.list()).map((d) => d.id)).toEqual([b.device.id, a.device.id]);
  });

  it('does not rewrite lastSeenAt on every request, only after a minute', async () => {
    const { cookieToken, device } = await ctx.devices.join(null);
    ctx.clock.advance(10_000);
    expect((await ctx.devices.authenticate(cookieToken))?.lastSeenAt).toBe(device.lastSeenAt);
    ctx.clock.advance(60_000);
    expect((await ctx.devices.authenticate(cookieToken))?.lastSeenAt).not.toBe(device.lastSeenAt);
  });
});

describe('the tablet token', () => {
  it('turns the device that redeems it into the interactive tablet, once', async () => {
    const { devices, tokens } = build();
    const first = await devices.join(null);
    const { token } = tokens.createTabletToken();
    const tablet = await devices.redeemJoinToken(first.device, token);
    expect(tablet).toMatchObject({ deviceClass: 'INTERACTIVE', status: 'ASSIGNED' });

    const second = await devices.join(null);
    expect((await failure(() => devices.redeemJoinToken(second.device, token))).code).toBe(
      'JOIN_TOKEN_INVALID',
    );
  });

  it('a failed assignment does not burn the code', async () => {
    const { devices, tokens, repository } = build();
    const { device } = await devices.join(null);
    const { token } = tokens.createTabletToken();
    const update = repository.update.bind(repository);
    repository.update = async () => {
      throw new Error('disk full');
    };
    await expect(devices.redeemJoinToken(device, token)).rejects.toThrow('disk full');
    repository.update = update;
    expect(await devices.redeemJoinToken(device, token)).toMatchObject({
      deviceClass: 'INTERACTIVE',
    });
  });

  it('a wrong or empty guess does nothing and does not burn the real token', async () => {
    const { devices, tokens } = build();
    const { device } = await devices.join(null);
    const { token } = tokens.createTabletToken();
    for (const guess of ['wrong', '']) {
      expect((await failure(() => devices.redeemJoinToken(device, guess))).code).toBe(
        'JOIN_TOKEN_INVALID',
      );
    }
    expect(tokens.tabletExpiry()).not.toBeNull();
    await expect(devices.redeemJoinToken(device, token)).resolves.toBeDefined();
  });

  it('expires on its own, after five minutes', () => {
    const { tokens, clock } = build();
    const { token } = tokens.createTabletToken();
    clock.advance(TABLET_TOKEN_TTL_MS - 1);
    expect(tokens.tabletExpiry()).not.toBeNull();
    clock.advance(1);
    expect(tokens.tabletExpiry()).toBeNull();
    expect(tokens.redeem(token)).toBe(false);
  });

  it('a new token replaces the old one', () => {
    const { tokens } = build();
    const old = tokens.createTabletToken();
    const fresh = tokens.createTabletToken();
    expect(tokens.redeem(old.token)).toBe(false);
    expect(tokens.redeem(fresh.token)).toBe(true);
  });

  it('only the expiry is ever exposed to the snapshot, never the token', () => {
    const { tokens } = build();
    const { token } = tokens.createTabletToken();
    expect(JSON.stringify(tokens.tabletExpiry())).not.toContain(token);
  });
});

describe('GmAccessService', () => {
  it('recognises its key and nothing else', () => {
    const gm = new GmAccessService(new FakeSecrets(), new FakeClock(), 'the-key');
    expect(gm.keyIsRight('the-key')).toBe(true);
    for (const wrong of ['', 'the-ke', 'the-key ', undefined, null, 42])
      expect(gm.keyIsRight(wrong)).toBe(false);
  });

  it('generates a key at every start', () => {
    expect(new GmAccessService(new FakeSecrets(), new FakeClock()).key).toMatch(/^tok-/);
  });

  it('issues sessions that are recognised, and only those', () => {
    const gm = new GmAccessService(new FakeSecrets(), new FakeClock(), 'k');
    const session = gm.createSession();
    expect(gm.isSession(session)).toBe(true);
    for (const other of ['tok-forged', '', null, undefined])
      expect(gm.isSession(other)).toBe(false);
  });

  it('a new instance (a restart) recognises no earlier session', () => {
    const before = new GmAccessService(new FakeSecrets(), new FakeClock(), 'k');
    const session = before.createSession();
    expect(new GmAccessService(new FakeSecrets(), new FakeClock(), 'k').isSession(session)).toBe(
      false,
    );
  });

  it('keeps a bounded number of sessions, dropping the oldest', () => {
    const gm = new GmAccessService(new FakeSecrets(), new FakeClock(), 'k');
    const first = gm.createSession();
    for (let i = 0; i < 60; i++) gm.createSession();
    expect(gm.isSession(first)).toBe(false);
  });
});

describe('SessionController', () => {
  it('starts in planning, opens the listener on start, closes it on stop', async () => {
    const listener = new FakeLanListener();
    const bus = new StateBus();
    const session = new SessionController({
      listener,
      bus,
      signals: noSignals,
      campaignOpen: () => true,
      recorder: noRecord,
    });
    expect(session.mode()).toBe('PLANNING');

    const addresses = await session.start();
    expect(session.mode()).toBe('SESSION');
    expect(addresses[0]?.url).toBe('http://192.168.1.50:47821');

    await session.stop();
    expect(session.mode()).toBe('PLANNING');
    expect(session.addresses()).toEqual([]);
    expect(listener).toMatchObject({ opened: 1, closed: 1 });
  });

  it('is idempotent in both directions and commits once per real change', async () => {
    const listener = new FakeLanListener();
    const bus = new StateBus();
    const session = new SessionController({
      listener,
      bus,
      signals: noSignals,
      campaignOpen: () => true,
      recorder: noRecord,
    });
    await session.stop();
    await session.start();
    await session.start();
    await session.stop();
    await session.stop();
    expect(listener).toMatchObject({ opened: 1, closed: 1 });
    expect(bus.revision).toBe(2);
  });

  it('two starts together, or two stops together, open and close the listener once', async () => {
    const listener = new FakeLanListener();
    const session = new SessionController({
      listener,
      bus: new StateBus(),
      signals: noSignals,
      campaignOpen: () => true,
      recorder: noRecord,
    });
    const [first, second] = await Promise.all([session.start(), session.start()]);
    expect(second).toEqual(first);
    expect(listener.opened).toBe(1);

    await Promise.all([session.stop(), session.stop()]);
    expect(listener.closed).toBe(1);
    expect(session.mode()).toBe('PLANNING');
  });

  it('stays in planning when the listener cannot open', async () => {
    const listener = new FakeLanListener();
    listener.failWith = new DomainError('SERVICE_UNAVAILABLE');
    const session = new SessionController({
      listener,
      signals: noSignals,
      bus: new StateBus(),
      campaignOpen: () => true,
      recorder: noRecord,
    });
    expect((await failure(() => session.start())).code).toBe('SERVICE_UNAVAILABLE');
    expect(session.mode()).toBe('PLANNING');
  });

  it('says a session began once the table is open, and that it is ending before closing it', async () => {
    const listener = new FakeLanListener();
    const said: string[] = [];
    const session = new SessionController({
      listener,
      signals: {
        started: () => said.push(`started, opened ${listener.opened} times`),
        ending: () => said.push(`ending, closed ${listener.closed} times`),
      },
      bus: new StateBus(),
      campaignOpen: () => true,
      recorder: noRecord,
    });
    await session.stop();
    await session.start();
    await session.start();
    await session.stop();
    await session.stop();
    // Each said once, and "ending" while the connections that must hear it are still there.
    expect(said).toEqual(['started, opened 1 times', 'ending, closed 0 times']);

    listener.failWith = new DomainError('SERVICE_UNAVAILABLE');
    await failure(() => session.start());
    expect(said).toHaveLength(2);
  });
});

describe('StateBus', () => {
  it('increases the revision and tells every subscriber, until they unsubscribe', () => {
    const bus = new StateBus();
    const heard: number[] = [];
    const off = bus.subscribe((r) => heard.push(r));
    bus.commit();
    bus.commit();
    off();
    bus.commit();
    expect(heard).toEqual([1, 2]);
    expect(bus.revision).toBe(3);
  });
});

describe('deviceHint', () => {
  it('names the device and the browser, and never throws', () => {
    expect(
      deviceHint(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) AppleWebKit/605 Version/17 Mobile Safari/604',
      ),
    ).toBe('iPhone · Safari');
    expect(deviceHint('Mozilla/5.0 (Macintosh; Intel Mac OS X 14) Chrome/120 Safari/537')).toBe(
      'Mac · Chrome',
    );
    expect(deviceHint('Mozilla/5.0 (SMART-TV; Linux; Tizen 6.0) AppleWebKit')).toBe('TV');
    for (const odd of [undefined, null, 42, '', 'x'.repeat(5000)])
      expect(typeof deviceHint(odd)).toBe('string');
    expect(deviceHint(undefined)).toBe('?');
  });
});
