import { and, asc, count, eq, sql } from 'drizzle-orm';
import type {
  CharacterRepository,
  TokenDefinitionRepository,
  TokenInstanceRepository,
} from '@innboard/application';
import type { Character, TokenDefinition, TokenInstance } from '@innboard/domain';
import type { AppDatabase } from './client.js';
import { characters, tokenDefinitions, tokenInstances } from './campaign-schema.js';

const iso = (ms: number): string => new Date(ms).toISOString();
const ms = (value: string): number => Date.parse(value);

// ---- characters -----------------------------------------------------------------------------------

const characterFromRow = (row: typeof characters.$inferSelect): Character => ({
  id: row.id,
  name: row.name,
  avatarAssetId: row.avatarAssetId,
  createdAt: iso(row.createdAt),
  updatedAt: iso(row.updatedAt),
});

const characterToRow = (character: Character): typeof characters.$inferInsert => ({
  ...character,
  createdAt: ms(character.createdAt),
  updatedAt: ms(character.updatedAt),
});

export class SqliteCharacterRepository implements CharacterRepository {
  constructor(private readonly db: AppDatabase) {}

  async list(): Promise<Character[]> {
    return this.db
      .select()
      .from(characters)
      .orderBy(asc(characters.createdAt), asc(sql`rowid`))
      .all()
      .map(characterFromRow);
  }
  async findById(id: string): Promise<Character | null> {
    const row = this.db.select().from(characters).where(eq(characters.id, id)).get();
    return row ? characterFromRow(row) : null;
  }
  async insert(character: Character): Promise<void> {
    this.db.insert(characters).values(characterToRow(character)).run();
  }
  async update(character: Character): Promise<void> {
    this.db
      .update(characters)
      .set(characterToRow(character))
      .where(eq(characters.id, character.id))
      .run();
  }
  /** The token definition and its placements go with it (foreign keys), and the holding phone is freed. */
  async delete(id: string): Promise<void> {
    this.db.delete(characters).where(eq(characters.id, id)).run();
  }
  async count(): Promise<number> {
    return this.db.select({ total: count() }).from(characters).get()?.total ?? 0;
  }
}

// ---- token definitions ----------------------------------------------------------------------------

const definitionFromRow = (row: typeof tokenDefinitions.$inferSelect): TokenDefinition => ({
  id: row.id,
  name: row.name,
  glyph: row.glyph,
  color: row.color,
  characterId: row.characterId,
  nameOnTv: row.nameOnTv,
  nextNumber: row.nextNumber,
  createdAt: iso(row.createdAt),
  updatedAt: iso(row.updatedAt),
});

const definitionToRow = (definition: TokenDefinition): typeof tokenDefinitions.$inferInsert => ({
  ...definition,
  createdAt: ms(definition.createdAt),
  updatedAt: ms(definition.updatedAt),
});

export class SqliteTokenDefinitionRepository implements TokenDefinitionRepository {
  constructor(private readonly db: AppDatabase) {}

  async list(): Promise<TokenDefinition[]> {
    return this.db
      .select()
      .from(tokenDefinitions)
      .orderBy(asc(tokenDefinitions.createdAt), asc(sql`rowid`))
      .all()
      .map(definitionFromRow);
  }
  async findById(id: string): Promise<TokenDefinition | null> {
    const row = this.db.select().from(tokenDefinitions).where(eq(tokenDefinitions.id, id)).get();
    return row ? definitionFromRow(row) : null;
  }
  async findByCharacterId(characterId: string): Promise<TokenDefinition | null> {
    const row = this.db
      .select()
      .from(tokenDefinitions)
      .where(eq(tokenDefinitions.characterId, characterId))
      .get();
    return row ? definitionFromRow(row) : null;
  }
  async insert(definition: TokenDefinition): Promise<void> {
    this.db.insert(tokenDefinitions).values(definitionToRow(definition)).run();
  }
  async update(definition: TokenDefinition): Promise<void> {
    this.db
      .update(tokenDefinitions)
      .set(definitionToRow(definition))
      .where(eq(tokenDefinitions.id, definition.id))
      .run();
  }
  /** Its instances go with it (foreign key). */
  async delete(id: string): Promise<void> {
    this.db.delete(tokenDefinitions).where(eq(tokenDefinitions.id, id)).run();
  }
}

// ---- token instances ------------------------------------------------------------------------------

const instanceFromRow = (row: typeof tokenInstances.$inferSelect): TokenInstance => ({
  id: row.id,
  definitionId: row.definitionId,
  mapId: row.mapId,
  number: row.number,
  column: row.column,
  row: row.row,
  hidden: row.hidden,
  createdAt: iso(row.createdAt),
  updatedAt: iso(row.updatedAt),
});

const instanceToRow = (instance: TokenInstance): typeof tokenInstances.$inferInsert => ({
  ...instance,
  createdAt: ms(instance.createdAt),
  updatedAt: ms(instance.updatedAt),
});

export class SqliteTokenInstanceRepository implements TokenInstanceRepository {
  constructor(private readonly db: AppDatabase) {}

  async list(): Promise<TokenInstance[]> {
    return this.db
      .select()
      .from(tokenInstances)
      .orderBy(asc(tokenInstances.createdAt), asc(sql`rowid`))
      .all()
      .map(instanceFromRow);
  }
  async listForMap(mapId: string): Promise<TokenInstance[]> {
    return this.db
      .select()
      .from(tokenInstances)
      .where(eq(tokenInstances.mapId, mapId))
      .orderBy(asc(tokenInstances.createdAt), asc(sql`rowid`))
      .all()
      .map(instanceFromRow);
  }
  async findById(id: string): Promise<TokenInstance | null> {
    const row = this.db.select().from(tokenInstances).where(eq(tokenInstances.id, id)).get();
    return row ? instanceFromRow(row) : null;
  }
  async insert(instance: TokenInstance): Promise<void> {
    this.db.insert(tokenInstances).values(instanceToRow(instance)).run();
  }
  async update(instance: TokenInstance): Promise<void> {
    this.db
      .update(tokenInstances)
      .set(instanceToRow(instance))
      .where(eq(tokenInstances.id, instance.id))
      .run();
  }
  async delete(id: string): Promise<void> {
    this.db.delete(tokenInstances).where(eq(tokenInstances.id, id)).run();
  }
  async countOnMap(mapId: string): Promise<number> {
    return (
      this.db
        .select({ total: count() })
        .from(tokenInstances)
        .where(eq(tokenInstances.mapId, mapId))
        .get()?.total ?? 0
    );
  }
  async countOnMapForDefinition(mapId: string, definitionId: string): Promise<number> {
    return (
      this.db
        .select({ total: count() })
        .from(tokenInstances)
        .where(and(eq(tokenInstances.mapId, mapId), eq(tokenInstances.definitionId, definitionId)))
        .get()?.total ?? 0
    );
  }
}
