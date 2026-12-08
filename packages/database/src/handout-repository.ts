import { asc, eq, sql } from 'drizzle-orm';
import type { HandoutRepository } from '@innboard/application';
import type { Handout } from '@innboard/domain';
import type { AppDatabase } from './client.js';
import { handouts } from './campaign-schema.js';

const iso = (ms: number): string => new Date(ms).toISOString();
const ms = (value: string): number => Date.parse(value);

const fromRow = (row: typeof handouts.$inferSelect): Handout => ({
  id: row.id,
  title: row.title,
  description: row.description,
  gmNotes: row.gmNotes,
  contentType: row.contentType,
  status: row.status,
  document: row.documentJson ?? null,
  assetId: row.assetId,
  createdAt: iso(row.createdAt),
  updatedAt: iso(row.updatedAt),
});

const toRow = ({ document, ...handout }: Handout): typeof handouts.$inferInsert => ({
  ...handout,
  documentJson: document,
  createdAt: ms(handout.createdAt),
  updatedAt: ms(handout.updatedAt),
});

export class SqliteHandoutRepository implements HandoutRepository {
  constructor(private readonly db: AppDatabase) {}

  async list(): Promise<Handout[]> {
    return this.db
      .select()
      .from(handouts)
      .orderBy(asc(handouts.createdAt), asc(sql`rowid`))
      .all()
      .map(fromRow);
  }
  async findById(id: string): Promise<Handout | null> {
    const row = this.db.select().from(handouts).where(eq(handouts.id, id)).get();
    return row ? fromRow(row) : null;
  }
  async insert(handout: Handout): Promise<void> {
    this.db.insert(handouts).values(toRow(handout)).run();
  }
  async update(handout: Handout): Promise<void> {
    this.db.update(handouts).set(toRow(handout)).where(eq(handouts.id, handout.id)).run();
  }
  async delete(id: string): Promise<void> {
    this.db.delete(handouts).where(eq(handouts.id, id)).run();
  }
}
