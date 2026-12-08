import { DomainError } from '@innboard/domain';
import type { LanAddress, LanListener, RuntimeInfo, ServerMode, SessionSignals } from './ports.js';
import type { SessionRecorder } from './session-records.js';
import type { StateBus } from './state-bus.js';

/** How often a running session writes that the server is alive, so a crash leaves its end to within this. */
export const SESSION_HEARTBEAT_MS = 60_000;

/** Start and End session (ARCHITECTURE §9.1): planning is private, the table opens on demand. */
export class SessionController implements RuntimeInfo {
  private current: ServerMode = 'PLANNING';
  private lan: LanAddress[] = [];
  /** A start or stop under way: a second request made meanwhile waits for it instead of repeating it. */
  private starting: Promise<readonly LanAddress[]> | null = null;
  private stopping: Promise<void> | null = null;
  private heartbeat: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly deps: {
      listener: LanListener;
      signals: SessionSignals;
      bus: StateBus;
      /** A session plays the open campaign (ADR-030): with none open, Start session is refused. */
      campaignOpen: () => boolean;
      /** The evening's record in the open campaign (DOMAIN_MODEL §6). */
      recorder: SessionRecorder;
      /** How often the record is told the server is alive (default a minute); a test shortens it. */
      heartbeatMs?: number;
      /** A session ended and its record is closed. Not awaited: End session never waits on it. */
      ended?: (sessionId: string) => void;
    },
  ) {}

  mode(): ServerMode {
    return this.current;
  }

  addresses(): readonly LanAddress[] {
    return this.lan;
  }

  /**
   * Idempotent. Throws `CAMPAIGN_NOT_OPEN` with no campaign open, and `SERVICE_UNAVAILABLE` when there is no
   * usable LAN address.
   */
  start(): Promise<readonly LanAddress[]> {
    return (this.starting ??= this.begin().finally(() => (this.starting = null)));
  }

  private async begin(): Promise<readonly LanAddress[]> {
    if (this.current === 'SESSION') return this.lan;
    if (!this.deps.campaignOpen()) throw new DomainError('CAMPAIGN_NOT_OPEN');
    this.lan = await this.deps.listener.open();
    // Only once the table is open, so a refused start leaves no record; if the record fails, the table closes again.
    try {
      await this.deps.recorder.started();
    } catch (error) {
      this.lan = [];
      await this.deps.listener.close().catch(() => undefined);
      throw error;
    }
    this.current = 'SESSION';
    this.heartbeat = setInterval(() => {
      // A failed beat only costs precision of the end a crash would get, so it never stops the evening.
      void this.deps.recorder.alive().catch(() => undefined);
    }, this.deps.heartbeatMs ?? SESSION_HEARTBEAT_MS);
    this.heartbeat.unref();
    this.deps.signals.started();
    this.deps.bus.commit();
    return this.lan;
  }

  /** Idempotent. Assignments are untouched. */
  stop(): Promise<void> {
    return (this.stopping ??= this.end().finally(() => (this.stopping = null)));
  }

  private async end(): Promise<void> {
    if (this.current === 'PLANNING') return;
    // Before the listener closes: a screen that only lost its connection never hears this, and so can tell.
    this.deps.signals.ending();
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.heartbeat = null;
    await this.deps.listener.close();
    this.current = 'PLANNING';
    this.lan = [];
    this.deps.bus.commit();
    // Last, so a failing write never keeps the table open: the record then stays ACTIVE and is closed at its last
    // heartbeat when the campaign next opens.
    const id = await this.deps.recorder.ended();
    if (id) this.deps.ended?.(id);
  }
}
