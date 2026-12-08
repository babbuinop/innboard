import { describe, expect, it } from 'vitest';
import type { IncomingMessage } from 'node:http';
import type { Device } from '@innboard/domain';
import { DomainError } from '@innboard/domain';
import { authorizeView, declaredView, GM_STAND_IN_ID, isLoopbackRequest } from '../src/auth.js';

const request = (remoteAddress: string | undefined, headers: Record<string, string> = {}) =>
  ({ socket: { remoteAddress }, headers }) as unknown as IncomingMessage;

const device = (status: Device['status'], deviceClass: Device['deviceClass']): Device => ({
  id: 'd-1',
  shortId: 'K7P2',
  name: 'iPad',
  deviceClass,
  status,
  cookieHash: 'x',
  label: null,
  lastSeenAt: null,
  revokedAt: null,
  createdAt: '2026-11-23T15:00:00.000Z',
  updatedAt: '2026-11-23T15:00:00.000Z',
});

function denied(run: () => unknown): DomainError {
  try {
    run();
  } catch (error) {
    if (error instanceof DomainError) return error;
    throw error;
  }
  throw new Error('expected the view to be denied');
}

describe('isLoopbackRequest (localhost is decided only from the socket address)', () => {
  it('accepts the three loopback spellings', () => {
    for (const address of ['127.0.0.1', '::1', '::ffff:127.0.0.1'])
      expect(isLoopbackRequest(request(address))).toBe(true);
  });

  it('refuses a LAN address and a missing one', () => {
    for (const address of ['192.168.1.50', '10.0.0.7', '::ffff:192.168.1.50', undefined]) {
      expect(isLoopbackRequest(request(address))).toBe(false);
    }
  });

  it('is not fooled by Host, X-Forwarded-For, Forwarded or X-Real-IP', () => {
    const forged = {
      host: 'localhost',
      'x-forwarded-for': '127.0.0.1',
      forwarded: 'for=127.0.0.1',
      'x-real-ip': '127.0.0.1',
    };
    expect(isLoopbackRequest(request('192.168.1.50', forged))).toBe(false);
    expect(isLoopbackRequest(request('127.0.0.1', { 'x-forwarded-for': '8.8.8.8' }))).toBe(true);
  });
});

describe('declaredView', () => {
  it('knows the five views and nothing else', () => {
    for (const view of ['gm', 'interactive', 'display', 'player', 'join'])
      expect(declaredView(view)).toBe(view);
    for (const other of ['admin', 'GM', '', undefined, null, 5])
      expect(declaredView(other)).toBeUndefined();
  });
});

describe('authorizeView compares the declared view with the session', () => {
  const tv = { isGm: false, device: device('ASSIGNED', 'DISPLAY') };

  it('lets an assigned device open only the view of its class', () => {
    expect(authorizeView(tv, 'display')).toEqual({
      kind: 'DEVICE',
      deviceClass: 'DISPLAY',
      deviceId: 'd-1',
    });
    for (const view of ['interactive', 'player', 'gm'] as const)
      expect(() => authorizeView(tv, view), view).toThrow(DomainError);
  });

  it('sends an unassigned device to /join, and an unknown one to join too', () => {
    const waiting = { isGm: false, device: device('WAITING', null) };
    for (const view of ['interactive', 'display', 'player'] as const) {
      const error = denied(() => authorizeView(waiting, view));
      expect(error).toMatchObject({ code: 'DEVICE_NOT_ASSIGNED', details: [{ code: 'join' }] });
    }
    expect(denied(() => authorizeView({ isGm: false, device: null }, 'display')).details).toEqual([
      { code: 'join' },
    ]);
  });

  it('refuses the GM view without the GM key, and says to ask for it', () => {
    expect(denied(() => authorizeView(tv, 'gm'))).toMatchObject({
      code: 'FORBIDDEN',
      details: [{ code: 'gm-key' }],
    });
  });

  it('lets a GM-capable session open the table views unassigned (the TV on the GM computer)', () => {
    const gm = { isGm: true, device: null };
    expect(authorizeView(gm, 'gm')).toEqual({ kind: 'GM' });
    expect(authorizeView(gm, 'display')).toEqual({
      kind: 'DEVICE',
      deviceClass: 'DISPLAY',
      deviceId: GM_STAND_IN_ID,
    });
  });

  it('shows a waiting device on /join only its short id, and an assigned one its class', () => {
    expect(authorizeView({ isGm: false, device: device('WAITING', null) }, 'join')).toEqual({
      kind: 'WAITING',
      shortId: 'K7P2',
    });
    expect(authorizeView(tv, 'join')).toMatchObject({ kind: 'DEVICE', deviceClass: 'DISPLAY' });
  });

  it('refuses /join to a request with no device at all', () => {
    expect(denied(() => authorizeView({ isGm: false, device: null }, 'join')).code).toBe(
      'UNAUTHORIZED',
    );
  });
});
