import { eq } from 'drizzle-orm';
import type { CharacterHold, CharacterHoldRepository } from '@innboard/application';
import { DomainError } from '@innboard/domain';
import type { AppDatabase } from './client.js';
import { characterHolds } from './campaign-schema.js';
import { isUniqueViolation } from './device-repository.js';

export class SqliteCharacterHoldRepository implements CharacterHoldRepository {
  constructor(private readonly db: AppDatabase) {}

  async list(): Promise<CharacterHold[]> {
    return this.db.select().from(characterHolds).orderBy(characterHolds.characterId).all();
  }

  async findByDevice(deviceId: string): Promise<CharacterHold | null> {
    return (
      this.db.select().from(characterHolds).where(eq(characterHolds.deviceId, deviceId)).get() ??
      null
    );
  }

  async findByCharacter(characterId: string): Promise<CharacterHold | null> {
    return (
      this.db
        .select()
        .from(characterHolds)
        .where(eq(characterHolds.characterId, characterId))
        .get() ?? null
    );
  }

  /** Not atomic by itself: the service runs it in the campaign's unit of work, so a refusal changes nothing. */
  async set(hold: CharacterHold): Promise<void> {
    this.db.delete(characterHolds).where(eq(characterHolds.deviceId, hold.deviceId)).run();
    try {
      this.db.insert(characterHolds).values(hold).run();
    } catch (error) {
      // Two phones asking for one character at the same moment: the key lets only one through.
      if (isUniqueViolation(error, 'character_holds.character_id'))
        throw new DomainError('CHARACTER_TAKEN');
      throw error;
    }
  }

  async clearDevice(deviceId: string): Promise<void> {
    this.db.delete(characterHolds).where(eq(characterHolds.deviceId, deviceId)).run();
  }
}
