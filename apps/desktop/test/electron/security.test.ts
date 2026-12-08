import { describe, expect, it } from 'vitest';
import { isSameOrigin, isTrustedSender, originOf } from '../../electron/security.js';

const base = 'http://127.0.0.1:47820';

describe('isSameOrigin', () => {
  it('accepts the same scheme, host and port', () => {
    expect(isSameOrigin('http://127.0.0.1:47820/campaigns/1?x=1', base)).toBe(true);
  });

  it('rejects another host, port or scheme', () => {
    for (const url of [
      'http://evil.example/',
      'http://127.0.0.1:9999/',
      'https://127.0.0.1:47820/',
      'http://127.0.0.1.evil.example:47820/',
      'http://127.0.0.1:47820@evil.example/',
      'http://127.0.0.1:47820%40evil.example/',
    ]) {
      expect(isSameOrigin(url, base), url).toBe(false);
    }
  });

  it('rejects things that are not web origins', () => {
    for (const url of [
      'file:///etc/passwd',
      'javascript:alert(1)',
      'data:text/html,hi',
      'not a url',
      '',
    ]) {
      expect(isSameOrigin(url, base), url).toBe(false);
    }
  });
});

describe('isTrustedSender', () => {
  const allowed = ['http://127.0.0.1:47820', 'http://localhost:5173'];

  it('trusts the app pages only', () => {
    expect(isTrustedSender('http://127.0.0.1:47820/', allowed)).toBe(true);
    expect(isTrustedSender('http://localhost:5173/some/route', allowed)).toBe(true);
  });

  it('rejects a missing, foreign or opaque sender', () => {
    expect(isTrustedSender(undefined, allowed)).toBe(false);
    expect(isTrustedSender('', allowed)).toBe(false);
    expect(isTrustedSender('http://evil.example/', allowed)).toBe(false);
    expect(isTrustedSender('file:///tmp/x.html', allowed)).toBe(false);
    expect(isTrustedSender('about:blank', allowed)).toBe(false);
  });

  it('reads the origin of a url', () => {
    expect(originOf('http://127.0.0.1:47820/a/b')).toBe('http://127.0.0.1:47820');
    expect(originOf('garbage')).toBeNull();
  });
});
