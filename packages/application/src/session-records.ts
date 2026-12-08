import { cleanSessionNotes, cleanSessionTitle, DomainError } from '@innboard/domain';
import type { OpenCampaign } from './open-campaign.js';
import type { Clock, IdGenerator } from './ports.js';

/** One stored evening (DOMAIN_MODEL §6). Times are ISO 8601. */
export interface SessionRecord {
  id: string;
  title: string | null;
  notes: string;
  status: 'ACTIVE' | 'COMPLETED';
  startedAt: string;
  endedAt: string | null;
  lastAliveAt: string;
}

/** A record with its place among the campaign's evenings, and no notes. */
export type SessionSummary = Omit<SessionRecord, 'notes'> & { number: number };
export type SessionDetail = SessionSummary & { notes: string };

/**
 * The open campaign's session records (DOMAIN_MODEL §6). Times are ISO 8601. A campaign has at most one `ACTIVE`
 * record, and each method that finds none to change writes nothing.
 */
export interface SessionRecordRepository {
  /** Writes an `ACTIVE` record, started and last alive at `at`. */
  start(record: { id: string; at: string }): Promise<void>;
  /** The `ACTIVE` record was alive at `at`. */
  touch(at: string): Promise<void>;
  /** The `ACTIVE` record is `COMPLETED`, ended at `at`; resolves its id, or `null` with none. */
  complete(at: string): Promise<string | null>;
  /** A record a crash left `ACTIVE` is `COMPLETED`, ended at its last-alive time; resolves its id, or `null`. */
  closeStale(): Promise<string | null>;
  /** Every record, oldest start first. */
  list(): Promise<SessionRecord[]>;
  /** Sets what is given; resolves `false` when there is no such record. */
  update(
    id: string,
    change: { title?: string | null; notes?: string; at: string },
  ): Promise<boolean>;
  /** Resolves `false` when there is no such record. */
  remove(id: string): Promise<boolean>;
}

/** What the session controller tells the record: the table opened, it is still there, it closed. */
export interface SessionRecorder {
  started(): Promise<void>;
  alive(): Promise<void>;
  /** Resolves the id of the record it closed, or `null`. */
  ended(): Promise<string | null>;
}

/** Writes the open campaign's records through the application's clock. */
export class CampaignSessionRecorder implements SessionRecorder {
  constructor(private readonly deps: { campaign: OpenCampaign; ids: IdGenerator; clock: Clock }) {}

  private get now(): string {
    return this.deps.clock.now().toISOString();
  }

  async started(): Promise<void> {
    await this.deps.campaign.current().sessions.start({ id: this.deps.ids.next(), at: this.now });
  }

  async alive(): Promise<void> {
    await this.deps.campaign.current().sessions.touch(this.now);
  }

  async ended(): Promise<string | null> {
    return this.deps.campaign.current().sessions.complete(this.now);
  }
}

export interface SessionServiceDeps {
  campaign: OpenCampaign;
  clock: Clock;
}

const notFound = () => new DomainError('NOT_FOUND');

/**
 * Browsing and editing the open campaign's sessions (release 0.9). N is the record's position by start time,
 * computed on every read, so a delete renumbers the later ones. Nothing here reaches a snapshot.
 */
export class SessionService {
  constructor(private readonly deps: SessionServiceDeps) {}

  private async numbered(): Promise<Array<SessionRecord & { number: number }>> {
    const records = await this.deps.campaign.current().sessions.list();
    return records.map((record, index) => ({ ...record, number: index + 1 }));
  }

  /** Newest first. */
  async list(): Promise<SessionSummary[]> {
    return (await this.numbered()).reverse().map(({ notes: _notes, ...summary }) => summary);
  }

  async read(id: string): Promise<SessionDetail> {
    const found = (await this.numbered()).find((record) => record.id === id);
    if (!found) throw notFound();
    return found;
  }

  /** Each field given is checked, then all are written together: a refusal changes nothing. */
  async update(id: string, change: { title?: unknown; notes?: unknown }): Promise<void> {
    const clean: { title?: string | null; notes?: string } = {};
    if (change.title !== undefined) clean.title = cleanSessionTitle(change.title);
    if (change.notes !== undefined) clean.notes = cleanSessionNotes(change.notes);
    const at = this.deps.clock.now().toISOString();
    if (!(await this.deps.campaign.current().sessions.update(id, { ...clean, at })))
      throw notFound();
  }

  /** The running session is refused: the evening cannot vanish under the table. */
  async delete(id: string): Promise<void> {
    const found = await this.read(id);
    if (found.status === 'ACTIVE') throw new DomainError('SESSION_ACTIVE');
    await this.deps.campaign.current().sessions.remove(id);
  }
}
