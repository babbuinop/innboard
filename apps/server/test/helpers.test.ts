import { describe, expect, it } from 'vitest';
import type { NetworkInterfaceInfo } from 'node:os';
import { SHORT_ID_ALPHABET, SHORT_ID_LENGTH, isShortId } from '@innboard/domain';
import { FakeClockForTests } from '../src/harness/test-server.js';
import { parseCookies, serializeCookie } from '../src/cookies.js';
import { rankAddresses } from '../src/network.js';
import { NodeSecretService } from '../src/node-services.js';
import { qr, qrMatrix, QUIET_ZONE } from '../src/qr.js';
import { RateLimiter } from '../src/rate-limit.js';

describe('NodeSecretService', () => {
  const secrets = new NodeSecretService();

  it('makes long, unique, URL-safe tokens', () => {
    const tokens = new Set(Array.from({ length: 500 }, () => secrets.randomToken()));
    expect(tokens.size).toBe(500);
    for (const token of tokens) {
      expect(token).toMatch(/^[A-Za-z0-9_-]{32}$/); // 24 bytes = 192 bits
    }
  });

  it('makes short ids from the unambiguous alphabet only', () => {
    for (let i = 0; i < 300; i++) {
      const id = secrets.shortId();
      expect(id).toHaveLength(SHORT_ID_LENGTH);
      expect(isShortId(id)).toBe(true);
      for (const character of id) expect(SHORT_ID_ALPHABET).toContain(character);
    }
  });

  it('hashes one way and deterministically, and never returns its input', () => {
    expect(secrets.hash('abc')).toBe(secrets.hash('abc'));
    expect(secrets.hash('abc')).not.toBe(secrets.hash('abd'));
    expect(secrets.hash('abc')).toMatch(/^[0-9a-f]{64}$/);
    expect(secrets.hash('abc')).not.toContain('abc');
  });

  it('compares in a way that handles different lengths and equal values', () => {
    expect(secrets.equals('same', 'same')).toBe(true);
    expect(secrets.equals('same', 'sam')).toBe(false);
    expect(secrets.equals('', 'x')).toBe(false);
    expect(secrets.equals('é', 'é')).toBe(true);
  });
});

describe('cookies', () => {
  it('parses a header, ignoring malformed pairs and keeping the first of a repeated name', () => {
    expect(parseCookies('a=1; b=2;  c = 3 ;broken; d=4=5; a=9')).toEqual({
      a: '1',
      b: '2',
      c: '3',
      d: '4=5',
    });
    expect(parseCookies(undefined)).toEqual({});
    expect(parseCookies('')).toEqual({});
  });

  it('serializes HttpOnly and SameSite=Lax and never Secure (plain HTTP on the LAN)', () => {
    const cookie = serializeCookie('pr_device', 'tok', { maxAgeSeconds: 60 });
    expect(cookie).toBe('pr_device=tok; Path=/; HttpOnly; SameSite=Lax; Max-Age=60');
    expect(cookie).not.toMatch(/Secure/i);
    expect(serializeCookie('pr_gm', 'x')).not.toContain('Max-Age');
  });
});

describe('RateLimiter', () => {
  it('allows up to the maximum inside the window, then refuses, then recovers', () => {
    const clock = new FakeClockForTests();
    const limiter = new RateLimiter({ max: 3, windowMs: 60_000, clock });
    expect([1, 2, 3, 4].map(() => limiter.allow('a'))).toEqual([true, true, true, false]);
    clock.advance(59_999);
    expect(limiter.allow('a')).toBe(false);
    clock.advance(2);
    expect(limiter.allow('a')).toBe(true);
  });

  it('counts each key on its own', () => {
    const limiter = new RateLimiter({ max: 1, windowMs: 1000, clock: new FakeClockForTests() });
    expect(limiter.allow('a')).toBe(true);
    expect(limiter.allow('b')).toBe(true);
    expect(limiter.allow('a')).toBe(false);
  });

  it('does not count a refused attempt against the window (no lock-out by hammering)', () => {
    const clock = new FakeClockForTests();
    const limiter = new RateLimiter({ max: 1, windowMs: 1000, clock });
    limiter.allow('a');
    for (let i = 0; i < 50; i++) {
      clock.advance(10);
      limiter.allow('a');
    }
    clock.advance(1000);
    expect(limiter.allow('a')).toBe(true);
  });
});

describe('rankAddresses (ported from the legacy engine)', () => {
  const entry = (address: string, internal = false, family: string | number = 'IPv4') =>
    ({
      address,
      internal,
      family,
      netmask: '',
      mac: '',
      cidr: null,
    }) as unknown as NetworkInterfaceInfo;

  it('puts the default-route interface first and drops virtual, internal and link-local addresses', () => {
    const interfaces = {
      lo0: [entry('127.0.0.1', true)],
      utun3: [entry('100.64.0.2')],
      docker0: [entry('172.17.0.1')],
      en1: [entry('10.0.0.7')],
      en0: [entry('192.168.1.50'), entry('fe80::1', false, 'IPv6'), entry('169.254.3.4')],
      bridge100: [entry('192.168.64.1')],
    };
    expect(rankAddresses(interfaces, 'en1')).toEqual([
      { name: 'en1', address: '10.0.0.7' },
      { name: 'en0', address: '192.168.1.50' },
    ]);
    // Without a known default route the physical-looking names tie and keep their order.
    expect(rankAddresses(interfaces, null).map((a) => a.name)).toEqual(['en1', 'en0']);
  });

  it('accepts the numeric family of older Node versions and an empty input', () => {
    expect(rankAddresses({ eth0: [entry('10.1.1.1', false, 4)] })).toEqual([
      { name: 'eth0', address: '10.1.1.1' },
    ]);
    expect(rankAddresses({})).toEqual([]);
  });
});

describe('QR codes (ported from the legacy engine)', () => {
  it('is a square with the three finder patterns of the smallest version that fits', () => {
    const matrix = qrMatrix('http://192.168.1.50:47821/join');
    expect(matrix.length).toBe(matrix[0]!.length);
    expect(matrix.length).toBe(29); // version 3
    const corner = (row: number, column: number) =>
      [0, 1, 2, 3, 4, 5, 6].every(
        (i) =>
          matrix[row]![column + i] &&
          matrix[row + 6]![column + i] &&
          matrix[row + i]![column] &&
          matrix[row + i]![column + 6],
      );
    expect(corner(0, 0) && corner(0, matrix.length - 7) && corner(matrix.length - 7, 0)).toBe(true);
  });

  it('draws exactly the matrix: the path of dark runs rebuilds it', () => {
    const text = 'http://192.168.1.50:47821/join?t=abc';
    const matrix = qrMatrix(text);
    const rebuilt = matrix.map((row) => row.map(() => false));
    const runs = Array.from(qr(text).path.matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g), (m) => ({
      column: Number(m[1]),
      row: Number(m[2]),
      width: Number(m[3]),
    }));
    for (const { column, row, width } of runs) {
      for (let i = 0; i < width; i++) rebuilt[row]![column + i] = true;
    }
    expect(rebuilt).toEqual(matrix);
    expect(qr(text).size).toBe(matrix.length);
  });

  it('is deterministic, differs between texts, and handles non-ASCII as UTF-8', () => {
    expect(qr('abc').path).toBe(qr('abc').path);
    expect(qr('abc').path).not.toBe(qr('abd').path);
    expect(qr('àèì').path).not.toBe(qr('àèì'.normalize('NFD')).path);
  });

  it('refuses empty input, and a higher error correction level makes a bigger code', () => {
    expect(() => qr('')).toThrow(TypeError);
    expect(qr('x'.repeat(60), 'H').size).toBeGreaterThan(qr('x'.repeat(60), 'L').size);
  });

  it('documents the quiet zone the client must draw', () => {
    expect(QUIET_ZONE).toBe(4);
  });
});
