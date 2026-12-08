export const DEVICE_COOKIE = 'pr_device';
export const GM_COOKIE = 'pr_gm';

/** `a=1; b=2` becomes `{ a: '1', b: '2' }`. Malformed pairs are ignored. */
export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (header ?? '').split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    const name = part.slice(0, index).trim();
    if (name && !(name in out)) out[name] = part.slice(index + 1).trim();
  }
  return out;
}

export interface CookieOptions {
  maxAgeSeconds?: number;
}

/**
 * HttpOnly and SameSite=Lax. There is deliberately no `Secure` flag: LAN devices speak plain HTTP,
 * where a Secure cookie would never be sent (ADR-015).
 */
export function serializeCookie(name: string, value: string, options: CookieOptions = {}): string {
  const parts = [`${name}=${value}`, 'Path=/', 'HttpOnly', 'SameSite=Lax'];
  if (options.maxAgeSeconds !== undefined) parts.push(`Max-Age=${options.maxAgeSeconds}`);
  return parts.join('; ');
}

export const ONE_YEAR_SECONDS = 365 * 24 * 60 * 60;
