import type { Clock, SecretService } from './ports.js';

const MAX_SESSIONS = 50;
/** A session left unused this long ends: longer than an evening of play, shorter than a day. */
export const GM_SESSION_IDLE_MS = 12 * 60 * 60 * 1000;

/**
 * Who may act as the GM from another browser (ADR-024). The key is generated at every start and
 * exchanged for a session token that lives in memory only, so a restart signs everyone out, and so does leaving it unused.
 * Whether a request comes from the GM's own computer is decided elsewhere, from the socket address.
 */
export class GmAccessService {
  readonly key: string;
  private readonly sessions: { hash: string; expiresAt: number }[] = [];

  constructor(
    private readonly secrets: SecretService,
    private readonly clock: Clock,
    key?: string,
  ) {
    this.key = key ?? secrets.randomToken();
  }

  keyIsRight(candidate: unknown): boolean {
    return (
      typeof candidate === 'string' &&
      candidate.length > 0 &&
      this.secrets.equals(candidate, this.key)
    );
  }

  /** A new session token for the cookie. Only its hash is kept. */
  createSession(): string {
    const token = this.secrets.randomToken();
    this.sessions.push({ hash: this.secrets.hash(token), expiresAt: this.expiry() });
    if (this.sessions.length > MAX_SESSIONS) this.sessions.shift();
    return token;
  }

  /**
   * Whether the token is a live session. `use` (something the GM did) extends it; what the server does by itself,
   * such as pushing a snapshot or a page reconnecting, must not, or a forgotten tab would never expire.
   */
  isSession(token: string | null | undefined, use = true): boolean {
    if (!token) return false;
    const hash = this.secrets.hash(token);
    const session = this.sessions.find((stored) => this.secrets.equals(stored.hash, hash));
    if (!session || session.expiresAt <= this.clock.now().getTime()) return false;
    if (use) session.expiresAt = this.expiry();
    return true;
  }

  private expiry(): number {
    return this.clock.now().getTime() + GM_SESSION_IDLE_MS;
  }
}
