import { asc, and, eq, sql } from 'drizzle-orm';
import type { SceneMark, SceneMarkRepository } from '@innboard/application';
import type { AppDatabase } from './client.js';
import { sceneMarks } from './campaign-schema.js';

export class SqliteSceneMarkRepository implements SceneMarkRepository {
  constructor(private readonly db: AppDatabase) {}

  async list(): Promise<SceneMark[]> {
    // Oldest first; the row order breaks a tie between two marks set in the same millisecond.
    return this.db
      .select()
      .from(sceneMarks)
      .orderBy(asc(sceneMarks.markedAt), asc(sql`rowid`))
      .all()
      .map((row) => ({
        script: row.script,
        scene: row.scene,
        sessionId: row.sessionId,
        at: new Date(row.markedAt).toISOString(),
      }));
  }

  async set(mark: SceneMark): Promise<void> {
    const values = {
      script: mark.script,
      scene: mark.scene,
      sessionId: mark.sessionId,
      markedAt: Date.parse(mark.at),
    };
    this.db
      .insert(sceneMarks)
      .values(values)
      .onConflictDoUpdate({
        target: [sceneMarks.script, sceneMarks.scene],
        set: { sessionId: values.sessionId, markedAt: values.markedAt },
      })
      .run();
  }

  async remove(script: string, scene: string): Promise<void> {
    this.db
      .delete(sceneMarks)
      .where(and(eq(sceneMarks.script, script), eq(sceneMarks.scene, scene)))
      .run();
  }

  async renameScript(from: string, to: string): Promise<void> {
    this.db.delete(sceneMarks).where(eq(sceneMarks.script, to)).run();
    this.db.update(sceneMarks).set({ script: to }).where(eq(sceneMarks.script, from)).run();
  }
}
