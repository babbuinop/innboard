/**
 * The secret-search assertion (ARCHITECTURE §14.4, DOMAIN_MODEL §37): a feature that adds data some
 * viewer must not see proves it by serializing everything that viewer received and searching it.
 */

/** Every string in a value, including object keys. Binary-looking and cyclic values are handled. */
export function collectStrings(value: unknown, seen = new Set<object>()): string[] {
  if (typeof value === 'string') return [value];
  if (value === null || typeof value !== 'object') return [];
  if (seen.has(value)) return [];
  seen.add(value);
  if (value instanceof Uint8Array) return [Buffer.from(value).toString('latin1')];
  if (Array.isArray(value)) return value.flatMap((item) => collectStrings(item, seen));
  return Object.entries(value).flatMap(([key, child]) => [key, ...collectStrings(child, seen)]);
}

/** `JSON.stringify` that survives cycles and BigInt, so numbers and other non-string values are searched too. */
function safeStringify(value: unknown): string {
  const seen = new WeakSet<object>();
  try {
    return (
      JSON.stringify(value, (_key, child: unknown) => {
        if (typeof child === 'bigint') return child.toString();
        if (child !== null && typeof child === 'object') {
          if (seen.has(child)) return undefined;
          seen.add(child);
        }
        return child;
      }) ?? ''
    );
  } catch {
    return '';
  }
}

/** The spellings in which a secret could leak: raw, URL-encoded, JSON-escaped and base64. */
export function secretForms(secret: string): string[] {
  if (secret.length === 0) throw new Error('secretForms: the secret must not be empty');
  const forms = new Set<string>([
    secret,
    encodeURIComponent(secret),
    JSON.stringify(secret).slice(1, -1),
    Buffer.from(secret, 'utf8').toString('base64'),
  ]);
  return [...forms];
}

export interface Received {
  /** A label for the failure message, for example `GET /api/v1/maps (PLAYER)`. */
  label: string;
  payload: unknown;
}

/** Throws, naming the first place the secret appears, if any received payload contains it. */
export function expectNoSecret(secret: string, received: readonly Received[]): void {
  const forms = secretForms(secret);
  for (const { label, payload } of received) {
    const haystacks = [
      ...collectStrings(payload),
      typeof payload === 'string' ? payload : safeStringify(payload),
    ];
    for (const haystack of haystacks) {
      const leaked = forms.find((form) => haystack.includes(form));
      if (leaked !== undefined) {
        throw new Error(`Secret leaked in "${label}": found ${JSON.stringify(leaked)}`);
      }
    }
  }
}
