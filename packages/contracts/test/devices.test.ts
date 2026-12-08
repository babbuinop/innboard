import { describe, expect, it } from 'vitest';
import { DEVICE_CLASSES } from '@innboard/domain';
import {
  assignRequestSchema,
  deviceDevicesModuleSchema,
  gmDevicesModuleSchema,
  waitingDevicesModuleSchema,
  deviceSelfResponseSchema,
  gmDeviceSchema,
  qrResponseSchema,
  redeemRequestSchema,
  sessionStateResponseSchema,
  snapshotMessageSchema,
  viewForClass,
  viewNameSchema,
} from '../src/devices.js';

describe('device contracts', () => {
  it('describes what a waiting device learns about itself', () => {
    const example = {
      data: { shortId: 'K7P2', status: 'WAITING', deviceClass: null, view: 'join' },
    };
    expect(deviceSelfResponseSchema.parse(example)).toEqual(example);
  });

  it('knows exactly the five views, and never lets a device declare anything else', () => {
    expect(viewNameSchema.options).toEqual(['gm', 'interactive', 'display', 'player', 'join']);
    expect(viewNameSchema.safeParse('admin').success).toBe(false);
  });

  it('maps every assignable class to a view, and none of them to the GM view', () => {
    expect(DEVICE_CLASSES.map(viewForClass)).toEqual(['interactive', 'player', 'display']);
    for (const deviceClass of DEVICE_CLASSES) expect(viewForClass(deviceClass)).not.toBe('gm');
  });

  it('a GM device row carries no credential field at all', () => {
    expect(Object.keys(gmDeviceSchema.shape)).not.toContain('cookieHash');
    expect(Object.keys(gmDeviceSchema.shape)).not.toContain('cookie');
  });

  it('bounds the request bodies', () => {
    expect(assignRequestSchema.safeParse({ deviceClass: 'DISPLAY' }).success).toBe(true);
    expect(assignRequestSchema.safeParse({}).success).toBe(false);
    expect(redeemRequestSchema.safeParse({ token: '' }).success).toBe(false);
    expect(redeemRequestSchema.safeParse({ token: 'x'.repeat(201) }).success).toBe(false);
  });

  it('validates the QR and session responses', () => {
    expect(
      qrResponseSchema.safeParse({
        data: { url: 'http://192.168.1.50:47821/join', qr: { size: 29, path: 'M0 0h1v1h-1z' } },
      }).success,
    ).toBe(true);
    expect(
      sessionStateResponseSchema.safeParse({
        data: {
          mode: 'SESSION',
          addresses: [{ address: '192.168.1.50', port: 47821, url: 'http://192.168.1.50:47821' }],
        },
      }).success,
    ).toBe(true);
  });

  it('validates a snapshot message', () => {
    expect(
      snapshotMessageSchema.safeParse({ revision: 3, view: 'display', modules: { devices: {} } })
        .success,
    ).toBe(true);
    expect(
      snapshotMessageSchema.safeParse({ revision: -1, view: 'display', modules: {} }).success,
    ).toBe(false);
  });

  it('the snapshot slices are exact: a TV or a waiting device gets no extra field', () => {
    expect(deviceDevicesModuleSchema.safeParse({ deviceClass: 'DISPLAY' }).success).toBe(true);
    expect(
      deviceDevicesModuleSchema.safeParse({ deviceClass: 'DISPLAY', shortId: 'K7P2' }).success,
    ).toBe(false);
    expect(waitingDevicesModuleSchema.safeParse({ shortId: 'K7P2' }).success).toBe(true);
    expect(waitingDevicesModuleSchema.safeParse({ shortId: 'K7P2', devices: [] }).success).toBe(
      false,
    );
  });

  it('the GM slice carries the session and the devices', () => {
    const slice = { mode: 'PLANNING', lan: [], tabletTokenExpiresAt: null, devices: [] };
    expect(gmDevicesModuleSchema.parse(slice)).toEqual(slice);
  });
});
