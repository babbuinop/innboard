/** Pure helpers for the window's security rules (ARCHITECTURE §9), kept apart so they can be tested. */

export function originOf(url: string): string | null {
  try {
    const { origin } = new URL(url);
    return origin === 'null' ? null : origin;
  } catch {
    return null;
  }
}

/** True only when `candidate` has exactly the origin of `base` (scheme, host and port). */
export function isSameOrigin(candidate: string, base: string): boolean {
  const a = originOf(candidate);
  const b = originOf(base);
  return a !== null && a === b;
}

/** An IPC message is trusted only when it comes from a page of an allowed origin. */
export function isTrustedSender(
  senderUrl: string | undefined,
  allowedOrigins: readonly string[],
): boolean {
  if (!senderUrl) return false;
  const origin = originOf(senderUrl);
  return origin !== null && allowedOrigins.includes(origin);
}
