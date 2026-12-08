import type { Clock, SecretService } from './ports.js';

export const TABLET_TOKEN_TTL_MS = 5 * 60_000;
/** The local code only has to travel from the console to the window the app opens a moment later (ADR-033). */
export const LOCAL_CODE_TTL_MS = 60_000;

export interface TabletToken {
  token: string;
  expiresAt: Date;
}

/**
 * The single-use token behind the tablet QR code. At most one is outstanding; a new one replaces
 * the old; it expires on its own; a wrong guess does not burn the real one. It lives in memory only,
 * so it is invalid after a restart.
 */
export class JoinTokenService {
  private tablet: TabletToken | null = null;
  /** The single-use code behind Open TV window; its own slot, so it never opens a tablet (ADR-033). */
  private local: TabletToken | null = null;
  /** One outstanding code per character: a new one replaces the previous (ADR-026). */
  private readonly characters = new Map<string, TabletToken>();

  constructor(private readonly deps: { clock: Clock; secrets: SecretService; ttlMs?: number }) {}

  createTabletToken(): TabletToken {
    const ttl = this.deps.ttlMs ?? TABLET_TOKEN_TTL_MS;
    this.tablet = {
      token: this.deps.secrets.randomToken(),
      expiresAt: new Date(this.deps.clock.now().getTime() + ttl),
    };
    return this.tablet;
  }

  /** When the outstanding token stops working, or `null` when there is none. Never the token itself. */
  tabletExpiry(): Date | null {
    const current = this.active();
    return current ? current.expiresAt : null;
  }

  /** True for the right token before it expires, without spending it. */
  matchesTablet(candidate: unknown): boolean {
    const current = this.active();
    if (!current || typeof candidate !== 'string' || candidate.length === 0) return false;
    return this.deps.secrets.equals(candidate, current.token);
  }

  /** Spends the outstanding token, once its owner has become the tablet. */
  consumeTablet(): void {
    this.tablet = null;
  }

  /** True once, for the right token before it expires. Anything else changes nothing. */
  redeem(candidate: unknown): boolean {
    if (!this.matchesTablet(candidate)) return false;
    this.consumeTablet();
    return true;
  }

  /** The outstanding token, for the GM's QR code. */
  current(): TabletToken | null {
    return this.active();
  }

  createCharacterToken(characterId: string): TabletToken {
    const ttl = this.deps.ttlMs ?? TABLET_TOKEN_TTL_MS;
    const created = {
      token: this.deps.secrets.randomToken(),
      expiresAt: new Date(this.deps.clock.now().getTime() + ttl),
    };
    this.characters.set(characterId, created);
    return created;
  }

  /** Which character a code opens, without spending it. `null` for anything else, so a guess changes nothing. */
  matchCharacter(candidate: unknown): string | null {
    if (typeof candidate !== 'string' || candidate.length === 0) return null;
    const now = this.deps.clock.now().getTime();
    let found: string | null = null;
    for (const [characterId, entry] of [...this.characters]) {
      if (entry.expiresAt.getTime() <= now) {
        this.characters.delete(characterId);
      } else if (this.deps.secrets.equals(candidate, entry.token)) {
        found = characterId;
      }
    }
    return found;
  }

  /** Spends a character's code, once its owner has taken the character. */
  consumeCharacter(characterId: string): void {
    this.characters.delete(characterId);
  }

  /** Forgets a character's code, because the character is gone. */
  forgetCharacter(characterId: string): void {
    this.characters.delete(characterId);
  }

  /** A new local code, replacing any earlier one. It never appears in a snapshot or a QR code. */
  createLocalCode(): TabletToken {
    this.local = {
      token: this.deps.secrets.randomToken(),
      expiresAt: new Date(this.deps.clock.now().getTime() + LOCAL_CODE_TTL_MS),
    };
    return this.local;
  }

  /** True once, for the right local code before it expires. Anything else changes nothing. */
  redeemLocal(candidate: unknown): boolean {
    if (this.local && this.local.expiresAt.getTime() <= this.deps.clock.now().getTime())
      this.local = null;
    if (!this.local || typeof candidate !== 'string' || candidate.length === 0) return false;
    if (!this.deps.secrets.equals(candidate, this.local.token)) return false;
    this.local = null;
    return true;
  }

  private active(): TabletToken | null {
    if (this.tablet && this.tablet.expiresAt.getTime() <= this.deps.clock.now().getTime())
      this.tablet = null;
    return this.tablet;
  }
}
