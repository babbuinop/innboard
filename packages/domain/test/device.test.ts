import { describe, expect, it } from 'vitest';
import {
  assignDevice,
  createDevice,
  assertCanHold,
  labelDevice,
  DEVICE_LABEL_MAX,
  DEVICE_NAME_MAX,
  isShortId,
  markSeen,
  revokeDevice,
  SHORT_ID_ALPHABET,
  type Device,
} from '../src/device.js';
import { DomainError } from '../src/errors.js';

const now = new Date('2026-11-23T15:30:00.000Z');
const later = new Date('2026-11-23T16:00:00.000Z');
const input = { id: 'd-1', shortId: 'K7P2', name: 'iPad · Safari', cookieHash: 'hash-1' };

function failure(run: () => unknown): DomainError {
  try {
    run();
  } catch (error) {
    if (error instanceof DomainError) return error;
    throw error;
  }
  throw new Error('expected a DomainError');
}

describe('createDevice', () => {
  it('starts WAITING with no class, and records when it was seen', () => {
    expect(createDevice(input, now)).toEqual({
      id: 'd-1',
      shortId: 'K7P2',
      name: 'iPad · Safari',
      deviceClass: null,
      status: 'WAITING',
      cookieHash: 'hash-1',
      label: null,
      lastSeenAt: '2026-11-23T15:30:00.000Z',
      revokedAt: null,
      createdAt: '2026-11-23T15:30:00.000Z',
      updatedAt: '2026-11-23T15:30:00.000Z',
    });
  });

  it('cleans the hint: control characters, runs of spaces, length', () => {
    expect(createDevice({ ...input, name: '  iPad\n\t·\u0000  Safari  ' }, now).name).toBe(
      'iPad · Safari',
    );
    expect(createDevice({ ...input, name: 'x'.repeat(500) }, now).name).toHaveLength(
      DEVICE_NAME_MAX,
    );
    expect(createDevice({ ...input, name: '   ' }, now).name).toBe('?');
  });

  it('refuses a malformed short id', () => {
    for (const shortId of ['', 'abcd', 'K7P', 'K7P22', 'K7PO', 'K7P1']) {
      expect(failure(() => createDevice({ ...input, shortId }, now)).code, shortId).toBe(
        'VALIDATION_ERROR',
      );
    }
  });
});

describe('short ids', () => {
  it('leave out the look-alike characters I, O, 0 and 1', () => {
    for (const character of ['I', 'O', '0', '1'])
      expect(SHORT_ID_ALPHABET).not.toContain(character);
  });

  it('are exactly four characters of the alphabet', () => {
    expect(isShortId('K7P2')).toBe(true);
    expect(isShortId('k7p2')).toBe(false);
    expect(isShortId(undefined)).toBe(false);
  });
});

describe('assignDevice', () => {
  const waiting = createDevice(input, now);

  it('moves a waiting device to ASSIGNED with the class, without changing the original', () => {
    const assigned = assignDevice(waiting, 'DISPLAY', later);
    expect(assigned).toMatchObject({
      status: 'ASSIGNED',
      deviceClass: 'DISPLAY',
      updatedAt: later.toISOString(),
    });
    expect(waiting.status).toBe('WAITING');
  });

  it('lets the GM change the class of an assigned device', () => {
    const tablet = assignDevice(waiting, 'INTERACTIVE', now);
    expect(assignDevice(tablet, 'PLAYER', later).deviceClass).toBe('PLAYER');
  });

  it('never accepts GM, or anything that is not a browser class', () => {
    for (const value of ['GM', 'gm', 'ADMIN', '', 'display']) {
      const error = failure(() => assignDevice(waiting, value, now));
      expect(error.code, value).toBe('VALIDATION_ERROR');
      expect(error.details).toEqual([{ field: 'deviceClass', code: 'INVALID' }]);
    }
  });

  it('cannot bring back a revoked device', () => {
    const revoked = revokeDevice(assignDevice(waiting, 'DISPLAY', now), later);
    expect(failure(() => assignDevice(revoked, 'DISPLAY', later)).code).toBe('DEVICE_REVOKED');
  });
});

describe('revokeDevice', () => {
  it('drops the class and records when', () => {
    const assigned = assignDevice(createDevice(input, now), 'PLAYER', now);
    const revoked: Device = revokeDevice(assigned, later);
    expect(revoked).toMatchObject({
      status: 'REVOKED',
      deviceClass: null,
      revokedAt: later.toISOString(),
    });
  });
});

describe('markSeen', () => {
  it('updates only lastSeenAt', () => {
    const seen = markSeen(createDevice(input, now), later);
    expect(seen.lastSeenAt).toBe(later.toISOString());
    expect(seen.updatedAt).toBe(now.toISOString());
  });
});

describe('holding a character (ADR-026, ADR-030)', () => {
  const phone = () => assignDevice(createDevice(input, now), 'PLAYER', now);

  it('is possible for an assigned phone', () => {
    expect(() => assertCanHold(phone())).not.toThrow();
  });

  it('is refused for a waiting device, a tablet, a TV and a disconnected phone', () => {
    expect(failure(() => assertCanHold(createDevice(input, now))).details[0]?.code).toBe(
      'NOT_A_PLAYER_DEVICE',
    );
    for (const deviceClass of ['INTERACTIVE', 'DISPLAY']) {
      const other = assignDevice(createDevice(input, now), deviceClass, now);
      expect(failure(() => assertCanHold(other)).code).toBe('BUSINESS_RULE_VIOLATION');
    }
    expect(failure(() => assertCanHold(revokeDevice(phone(), later))).code).toBe(
      'BUSINESS_RULE_VIOLATION',
    );
  });

  it('is not a field of the device: the campaign keeps who holds what', () => {
    expect(Object.keys(phone())).not.toContain('characterId');
  });
});

describe('labelling a device', () => {
  const device = (): Device => createDevice(input, now);

  it('starts with no label, sets one trimmed, changes it and clears it with null', () => {
    expect(device().label).toBeNull();
    const named = labelDevice(device(), '  Living room TV ', later);
    expect(named).toMatchObject({ label: 'Living room TV', updatedAt: later.toISOString() });
    expect(labelDevice(named, 'Kitchen TV', later).label).toBe('Kitchen TV');
    expect(labelDevice(named, null, later).label).toBeNull();
  });

  it('accepts 1 to 40 characters and refuses anything else, changing nothing', () => {
    expect(labelDevice(device(), 'x'.repeat(DEVICE_LABEL_MAX), later).label).toHaveLength(40);
    for (const bad of ['', '   ', 'x'.repeat(DEVICE_LABEL_MAX + 1)]) {
      const error = failure(() => labelDevice(device(), bad, later));
      expect(error.code).toBe('VALIDATION_ERROR');
    }
  });

  it('is dropped when the device is disconnected, and survives being assigned', () => {
    const named = labelDevice(device(), 'TV', now);
    expect(assignDevice(named, 'DISPLAY', later).label).toBe('TV');
    expect(revokeDevice(named, later).label).toBeNull();
  });
});
