import { and, eq, sql } from 'drizzle-orm';
import type {
  HandoutGrant,
  HandoutGrantRepository,
  ScreenHandout,
  ScreenHandoutRepository,
} from '@innboard/application';
import type { AppDatabase } from './client.js';
import { handoutGrants, screenHandouts } from './campaign-schema.js';

export class SqliteHandoutGrantRepository implements HandoutGrantRepository {
  constructor(private readonly db: AppDatabase) {}

  async list(): Promise<HandoutGrant[]> {
    return this.db
      .select({ handoutId: handoutGrants.handoutId, characterId: handoutGrants.characterId })
      .from(handoutGrants)
      .orderBy(sql`rowid`)
      .all();
  }
  async add({ handoutId, characterId }: HandoutGrant): Promise<void> {
    this.db.insert(handoutGrants).values({ handoutId, characterId }).onConflictDoNothing().run();
  }
  async remove({ handoutId, characterId }: HandoutGrant): Promise<void> {
    this.db
      .delete(handoutGrants)
      .where(
        and(eq(handoutGrants.handoutId, handoutId), eq(handoutGrants.characterId, characterId)),
      )
      .run();
  }
}

export class SqliteScreenHandoutRepository implements ScreenHandoutRepository {
  constructor(private readonly db: AppDatabase) {}

  async list(): Promise<ScreenHandout[]> {
    return this.db
      .select()
      .from(screenHandouts)
      .orderBy(sql`rowid`)
      .all();
  }
  async set({ target, handoutId }: ScreenHandout): Promise<void> {
    this.db
      .insert(screenHandouts)
      .values({ target, handoutId })
      .onConflictDoUpdate({ target: screenHandouts.target, set: { handoutId } })
      .run();
  }
  async clear(target: string): Promise<void> {
    this.db.delete(screenHandouts).where(eq(screenHandouts.target, target)).run();
  }
  async clearHandout(handoutId: string): Promise<void> {
    this.db.delete(screenHandouts).where(eq(screenHandouts.handoutId, handoutId)).run();
  }
}
