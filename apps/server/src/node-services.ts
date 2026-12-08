import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import type { Clock, IdGenerator, SecretService } from '@innboard/application';
import { SHORT_ID_ALPHABET, SHORT_ID_LENGTH } from '@innboard/domain';

/** Credentials and identifiers from the platform's secure generator (never `Math.random`). */
export class NodeSecretService implements SecretService {
  randomToken(): string {
    // 192 bits, URL- and cookie-safe.
    return randomBytes(24).toString('base64url');
  }

  shortId(): string {
    let value = '';
    for (let i = 0; i < SHORT_ID_LENGTH; i++)
      value += SHORT_ID_ALPHABET[randomInt(SHORT_ID_ALPHABET.length)];
    return value;
  }

  hash(secret: string): string {
    return createHash('sha256').update(secret).digest('hex');
  }

  checksum(bytes: Uint8Array): string {
    return createHash('sha256').update(bytes).digest('hex');
  }

  /** Compares digests, so the length of the secret does not leak and the comparison takes constant time. */
  equals(a: string, b: string): boolean {
    return timingSafeEqual(
      createHash('sha256').update(a).digest(),
      createHash('sha256').update(b).digest(),
    );
  }
}

export class UuidGenerator implements IdGenerator {
  next(): string {
    return randomUUID();
  }
}

export class SystemClock implements Clock {
  now(): Date {
    return new Date();
  }
}
