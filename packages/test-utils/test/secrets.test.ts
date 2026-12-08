import { describe, expect, it } from 'vitest';
import { collectStrings, expectNoSecret, secretForms } from '../src/secrets.js';

describe('expectNoSecret', () => {
  it('passes when the secret is absent', () => {
    expect(() =>
      expectNoSecret('hidden-door-7', [
        { label: 'snapshot', payload: { areas: [{ name: 'Hall' }], tokens: [] } },
      ]),
    ).not.toThrow();
  });

  it('finds a secret in a nested value, in a key, in a string body and in an error message', () => {
    const secret = 'Sh4d0w-Key';
    for (const payload of [
      { a: { b: [{ c: `prefix ${secret} suffix` }] } },
      { [secret]: true },
      `{"x":"${secret}"}`,
      { error: { message: `no such token ${secret}` } },
    ]) {
      expect(() => expectNoSecret(secret, [{ label: 'case', payload }])).toThrow(
        /Secret leaked in "case"/,
      );
    }
  });

  it('finds URL-encoded, JSON-escaped and base64 spellings', () => {
    const secret = 'a b/c"d';
    for (const form of secretForms(secret)) {
      expect(() =>
        expectNoSecret(secret, [{ label: 'enc', payload: { url: `/x?t=${form}` } }]),
      ).toThrow();
    }
  });

  it('names the payload that leaked', () => {
    expect(() =>
      expectNoSecret('tok-1', [
        { label: 'TV snapshot', payload: { ok: true } },
        { label: 'phone snapshot', payload: { leak: 'tok-1' } },
      ]),
    ).toThrow('phone snapshot');
  });

  it('handles cycles and binary data without hanging', () => {
    const loop: Record<string, unknown> = { name: 'x' };
    loop.self = loop;
    expect(() => expectNoSecret('nope', [{ label: 'loop', payload: loop }])).not.toThrow();
    expect(() =>
      expectNoSecret('png-secret', [
        { label: 'bin', payload: new TextEncoder().encode('xx png-secret yy') },
      ]),
    ).toThrow();
  });

  it('refuses an empty secret, which would match everything', () => {
    expect(() => expectNoSecret('', [{ label: 'x', payload: {} }])).toThrow(/must not be empty/);
  });
});

describe('collectStrings', () => {
  it('collects keys and values', () => {
    expect(collectStrings({ a: 'x', b: [{ c: 'y' }] }).sort()).toEqual(['a', 'b', 'c', 'x', 'y']);
  });
});

describe('non-string secrets', () => {
  it('finds a numeric secret that only exists as a number', () => {
    expect(() => expectNoSecret('918273', [{ label: 'num', payload: { pin: 918273 } }])).toThrow();
  });
});
