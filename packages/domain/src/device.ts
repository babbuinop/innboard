import type { BaseEntity } from './entities.js';
import { DEVICE_CLASSES, type DeviceClass, type DeviceStatus } from './enums.js';
import { DomainError } from './errors.js';
import type { DeviceId } from './ids.js';

/** No I, O, 0 or 1: a short ID is read aloud and typed from a screen, so look-alikes are left out. */
export const SHORT_ID_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const SHORT_ID_LENGTH = 4;
export const DEVICE_NAME_MAX = 60;
export const DEVICE_LABEL_MAX = 40;

/**
 * A browser device (DOMAIN_MODEL §21). Devices belong to the installation, not to a campaign
 * (ADR-023). A device never chooses its own class: it joins as WAITING and the GM assigns one.
 */
export interface Device extends BaseEntity {
  id: DeviceId;
  /** Shown on the device and in the GM's waiting list. It is what identifies the device. */
  shortId: string;
  /** A hint such as "iPad · Safari". Never an identifier: two iPads read the same. */
  name: string;
  deviceClass: DeviceClass | null;
  status: DeviceStatus;
  /** SHA-256 of the opaque cookie. The cookie itself is never stored. */
  cookieHash: string;
  /**
   * What the GM calls this device ("Living room TV"), 1–40 characters, not unique. GM only: it never
   * reaches another device. Disconnecting the device drops it.
   */
  label: string | null;
  lastSeenAt: string | null;
  revokedAt: string | null;
}

export function isShortId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length === SHORT_ID_LENGTH &&
    [...value].every((character) => SHORT_ID_ALPHABET.includes(character))
  );
}

/** Control characters become spaces, runs of whitespace collapse, and the length is capped. */
function cleanName(name: string): string {
  const printable = [...name].map((character) => {
    const code = character.codePointAt(0) ?? 0;
    return code < 0x20 || code === 0x7f ? ' ' : character;
  });
  return printable.join('').replace(/\s+/g, ' ').trim().slice(0, DEVICE_NAME_MAX);
}

export function createDevice(
  input: { id: DeviceId; shortId: string; name: string; cookieHash: string },
  now: Date,
): Device {
  if (!isShortId(input.shortId)) {
    throw new DomainError('VALIDATION_ERROR', { details: [{ field: 'shortId', code: 'INVALID' }] });
  }
  const timestamp = now.toISOString();
  return {
    id: input.id,
    shortId: input.shortId,
    name: cleanName(input.name) || '?',
    deviceClass: null,
    status: 'WAITING',
    cookieHash: input.cookieHash,
    label: null,
    lastSeenAt: timestamp,
    revokedAt: null,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

/**
 * Gives the device a class. Only the three browser classes exist: `GM` (and anything else) is
 * rejected, so a request can never make a browser device a GM (ADR-017).
 */
export function assignDevice(device: Device, deviceClass: string, now: Date): Device {
  if (!(DEVICE_CLASSES as readonly string[]).includes(deviceClass)) {
    throw new DomainError('VALIDATION_ERROR', {
      details: [{ field: 'deviceClass', code: 'INVALID' }],
    });
  }
  if (device.status === 'REVOKED') throw new DomainError('DEVICE_REVOKED');
  return {
    ...device,
    deviceClass: deviceClass as DeviceClass,
    status: 'ASSIGNED',
    updatedAt: now.toISOString(),
  };
}

/** The GM's "Disconnect": the device becomes unknown again and loses its class. */
export function revokeDevice(device: Device, now: Date): Device {
  const timestamp = now.toISOString();
  return {
    ...device,
    deviceClass: null,
    status: 'REVOKED',
    label: null,
    revokedAt: timestamp,
    updatedAt: timestamp,
  };
}

/** A TV the GM has set up: the only kind of device a handout can be shown on, besides the tablet class (ADR-028). */
export function isDisplayDevice(device: Device): boolean {
  return device.status === 'ASSIGNED' && device.deviceClass === 'DISPLAY';
}

export function markSeen(device: Device, now: Date): Device {
  return { ...device, lastSeenAt: now.toISOString() };
}

/**
 * Only an assigned `PLAYER` device may hold a character. Who holds what is not on the device: each campaign keeps its own
 * holds (DOMAIN_MODEL §21.2a), so one phone can hold a character in each of two campaigns.
 */
export function assertCanHold(device: Device): void {
  if (device.status !== 'ASSIGNED' || device.deviceClass !== 'PLAYER') {
    throw new DomainError('BUSINESS_RULE_VIOLATION', {
      details: [{ field: 'characterId', code: 'NOT_A_PLAYER_DEVICE' }],
    });
  }
}

/** Gives the device a label, or clears it with `null`. The label is kept exactly as typed, only trimmed. */
export function labelDevice(device: Device, label: string | null, now: Date): Device {
  const clean = label === null ? null : label.trim();
  if (clean !== null && (clean.length < 1 || [...clean].length > DEVICE_LABEL_MAX)) {
    throw new DomainError('VALIDATION_ERROR', { details: [{ field: 'label', code: 'INVALID' }] });
  }
  return { ...device, label: clean, updatedAt: now.toISOString() };
}
