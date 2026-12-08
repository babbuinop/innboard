import { asc, eq, sql } from 'drizzle-orm';
import type { SessionRecord, SessionRecordRepository } from '@innboard/application';
import type { AppDatabase } from './client.js';
import { sessions } from './campaign-schema.js';

const ms = (value: string): number => Date.parse(value);
const iso = (value: number): string => new Date(value).toISOString();

export class SqliteSessionRecordRepository implements SessionRecordRepository {
  constructor(private readonly db: AppDatabase) {}

  async start({ id, at }: { id: string; at: string }): Promise<void> {
    const time = ms(at);
    this.db
      .insert(sessions)
      .values({
        id,
        status: 'ACTIVE',
        startedAt: time,
        lastAliveAt: time,
        createdAt: time,
        updatedAt: time,
      })
      .run();
  }

  async touch(at: string): Promise<void> {
    const time = ms(at);
    this.db
      .update(sessions)
      .set({ lastAliveAt: time, updatedAt: time })
      .where(eq(sessions.status, 'ACTIVE'))
      .run();
  }

  async complete(at: string): Promise<string | null> {
    const time = ms(at);
    const closed = this.db
      .update(sessions)
      .set({ status: 'COMPLETED', endedAt: time, lastAliveAt: time, updatedAt: time })
      .where(eq(sessions.status, 'ACTIVE'))
      .returning({ id: sessions.id })
      .all();
    return closed[0]?.id ?? null;
  }

  async closeStale(): Promise<string | null> {
    const closed = this.db
      .update(sessions)
      .set({
        status: 'COMPLETED',
        endedAt: sql`${sessions.lastAliveAt}`,
        updatedAt: sql`${sessions.lastAliveAt}`,
      })
      .where(eq(sessions.status, 'ACTIVE'))
      .returning({ id: sessions.id })
      .all();
    return closed[0]?.id ?? null;
  }

  async list(): Promise<SessionRecord[]> {
    // Start time orders them (N); the row order breaks a tie between two started in the same millisecond.
    return this.db
      .select()
      .from(sessions)
      .orderBy(asc(sessions.startedAt), asc(sql`rowid`))
      .all()
      .map((row) => ({
        id: row.id,
        title: row.title,
        notes: row.notes,
        status: row.status,
        startedAt: iso(row.startedAt),
        endedAt: row.endedAt === null ? null : iso(row.endedAt),
        lastAliveAt: iso(row.lastAliveAt),
      }));
  }

  async update(
    id: string,
    change: { title?: string | null; notes?: string; at: string },
  ): Promise<boolean> {
    const { at, ...fields } = change;
    const result = this.db
      .update(sessions)
      .set({ ...fields, updatedAt: ms(at) })
      .where(eq(sessions.id, id))
      .run();
    return result.changes > 0;
  }

  async remove(id: string): Promise<boolean> {
    return this.db.delete(sessions).where(eq(sessions.id, id)).run().changes > 0;
  }
}
