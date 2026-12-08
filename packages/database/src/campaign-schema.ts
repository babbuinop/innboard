import {
  check,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
  type AnySQLiteColumn,
} from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';
import {
  ASSET_TYPES,
  HANDOUT_CONTENT_TYPES,
  HANDOUT_STATUSES,
  MAP_SOURCES,
  type HandoutDocument,
} from '@innboard/domain';

/**
 * The campaign database (ADR-030): `campaign.sqlite` inside a campaign folder. It holds the campaign's one row
 * and every content table. The folder is the scope, so no table carries a `campaign_id`. Its migrations are a
 * set of their own (`campaign-migrations/`), run when the campaign is opened.
 *
 * Timestamps are stored as integer Unix milliseconds and converted to ISO 8601 strings at the
 * repository boundary (DOMAIN_MODEL §2.3).
 */

/** The campaign itself: exactly one row, whose id is the campaign's identity wherever the folder goes. */
export const campaign = sqliteTable(
  'campaign',
  {
    /** Always 1: one row per campaign database. */
    slot: integer('slot').primaryKey(),
    id: text('id').notNull().unique(),
    name: text('name').notNull(),
    /** Up to 500 characters (`CAMPAIGN_DESCRIPTION_MAX`); none is `null`, never an empty string. */
    description: text('description'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    check('campaign_single_row_check', sql`${table.slot} = 1`),
    check('campaign_name_check', sql`length(${table.name}) between 1 and 120`),
  ],
);

/** Files live in the asset folder; only their description is here (DOMAIN_MODEL §20). */
export const assets = sqliteTable(
  'assets',
  {
    id: text('id').primaryKey(),
    fileName: text('file_name').notNull(),
    mimeType: text('mime_type').notNull(),
    type: text('type', { enum: ASSET_TYPES }).notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    storageKey: text('storage_key').notNull().unique(),
    /** Unique: the same bytes are one asset, however many maps use them. */
    checksum: text('checksum').notNull().unique(),
    width: integer('width'),
    height: integer('height'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [check('assets_size_check', sql`${table.sizeBytes} >= 0`)],
);

export const dungeons = sqliteTable('dungeons', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  position: integer('position').notNull(),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

export const maps = sqliteTable(
  'maps',
  {
    id: text('id').primaryKey(),
    dungeonId: text('dungeon_id')
      .notNull()
      .references((): AnySQLiteColumn => dungeons.id, { onDelete: 'restrict' }),
    position: integer('position').notNull(),
    name: text('name').notNull(),
    caption: text('caption').notNull().default(''),
    source: text('source', { enum: MAP_SOURCES }).notNull(),
    backgroundAssetId: text('background_asset_id').references((): AnySQLiteColumn => assets.id, {
      onDelete: 'restrict',
    }),
    playerAssetId: text('player_asset_id').references((): AnySQLiteColumn => assets.id, {
      onDelete: 'restrict',
    }),
    drawingRef: text('drawing_ref'),
    /** A drawn map's settings as JSON (DOMAIN_MODEL §15); null on an image map. */
    drawnSettings: text('drawn_settings'),
    width: integer('width').notNull(),
    height: integer('height').notNull(),
    gridEnabled: integer('grid_enabled', { mode: 'boolean' }).notNull(),
    gridCellSize: integer('grid_cell_size').notNull(),
    gridOffsetX: integer('grid_offset_x').notNull(),
    gridOffsetY: integer('grid_offset_y').notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    check('maps_source_check', sql`${table.source} in ('IMAGE', 'DRAWING')`),
    check('maps_name_check', sql`length(${table.name}) between 1 and 80`),
    check('maps_caption_check', sql`length(${table.caption}) <= 80`),
    check('maps_size_check', sql`${table.width} > 0 and ${table.height} > 0`),
    check(
      'maps_grid_check',
      sql`${table.gridCellSize} >= 8 and ${table.gridOffsetX} >= 0 and ${table.gridOffsetY} >= 0`,
    ),
    // An image map has its original; a drawn map names its drawing.
    check(
      'maps_source_fields_check',
      sql`(${table.source} = 'IMAGE' and ${table.backgroundAssetId} is not null)
        or (${table.source} = 'DRAWING' and ${table.drawingRef} is not null)`,
    ),
  ],
);

export const mapAreas = sqliteTable(
  'map_areas',
  {
    id: text('id').primaryKey(),
    mapId: text('map_id')
      .notNull()
      .references((): AnySQLiteColumn => maps.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    column: integer('column').notNull(),
    row: integer('row').notNull(),
    width: integer('width').notNull(),
    height: integer('height').notNull(),
    hidden: integer('hidden', { mode: 'boolean' }).notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    check(
      'map_areas_size_check',
      sql`${table.width} >= 1 and ${table.height} >= 1 and ${table.column} >= 0 and ${table.row} >= 0`,
    ),
    check('map_areas_name_check', sql`length(${table.name}) between 1 and 60`),
  ],
);

/** One row: what the table shows right now. Deleting the map empties it (the service refuses to delete the active one). */
export const tableState = sqliteTable(
  'table_state',
  {
    id: integer('id').primaryKey(),
    activeMapId: text('active_map_id').references((): AnySQLiteColumn => maps.id, {
      onDelete: 'set null',
    }),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [check('table_state_single_row_check', sql`${table.id} = 1`)],
);

/**
 * One row per evening (DOMAIN_MODEL §6). `last_alive_at` is what a crash leaves as the end. Title and description are
 * for release 0.9. The partial index lets a campaign have at most one `ACTIVE` record.
 */
export const sessions = sqliteTable(
  'sessions',
  {
    id: text('id').primaryKey(),
    title: text('title'),
    notes: text('notes').notNull().default(''),
    status: text('status', { enum: ['ACTIVE', 'COMPLETED'] }).notNull(),
    startedAt: integer('started_at').notNull(),
    endedAt: integer('ended_at'),
    lastAliveAt: integer('last_alive_at').notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    check('sessions_status_check', sql`${table.status} in ('ACTIVE', 'COMPLETED')`),
    check('sessions_end_check', sql`(${table.status} = 'ACTIVE') = (${table.endedAt} is null)`),
    uniqueIndex('sessions_one_active_idx')
      .on(table.status)
      .where(sql`${table.status} = 'ACTIVE'`),
  ],
);

/**
 * Scenes the GM marked played (release 0.9): a session script's name and a scene's heading, the session it was marked
 * in, and when. They go with their session. A mark whose scene is gone is dropped when the campaign opens.
 */
export const sceneMarks = sqliteTable(
  'scene_marks',
  {
    script: text('script').notNull(),
    scene: text('scene').notNull(),
    sessionId: text('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    markedAt: integer('marked_at').notNull(),
  },
  (table) => [primaryKey({ columns: [table.script, table.scene] })],
);

/** Player characters (ADR-026). */
export const characters = sqliteTable(
  'characters',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    /** The portrait's picture. The asset stays while a character points at it (restrict); the service releases it. */
    avatarAssetId: text('avatar_asset_id').references((): AnySQLiteColumn => assets.id, {
      onDelete: 'restrict',
    }),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [check('characters_name_check', sql`length(${table.name}) between 1 and 60`)],
);

/** What identical tokens share (ADR-018). `next_number` only grows, so numbers are never reused. */
export const tokenDefinitions = sqliteTable(
  'token_definitions',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    glyph: text('glyph').notNull(),
    color: text('color').notNull(),
    /** A character has exactly one token; deleting the character deletes it and its placements. */
    characterId: text('character_id')
      .unique()
      .references((): AnySQLiteColumn => characters.id, { onDelete: 'cascade' }),
    /** The TV writes the definition's name under every visible instance. */
    nameOnTv: integer('name_on_tv', { mode: 'boolean' }).notNull().default(false),
    nextNumber: integer('next_number').notNull().default(1),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    check('token_definitions_name_check', sql`length(${table.name}) between 1 and 60`),
    check('token_definitions_glyph_check', sql`length(${table.glyph}) between 1 and 12`),
    check('token_definitions_color_check', sql`length(${table.color}) = 7`),
    check('token_definitions_next_number_check', sql`${table.nextNumber} >= 1`),
  ],
);

/** One placement of a definition on a map, at a grid square. */
export const tokenInstances = sqliteTable(
  'token_instances',
  {
    id: text('id').primaryKey(),
    definitionId: text('definition_id')
      .notNull()
      .references((): AnySQLiteColumn => tokenDefinitions.id, { onDelete: 'cascade' }),
    mapId: text('map_id')
      .notNull()
      .references((): AnySQLiteColumn => maps.id, { onDelete: 'cascade' }),
    number: integer('number').notNull(),
    column: integer('column').notNull(),
    row: integer('row').notNull(),
    hidden: integer('hidden', { mode: 'boolean' }).notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('token_instances_definition_number_unique').on(table.definitionId, table.number),
    index('token_instances_map_idx').on(table.mapId),
    check(
      'token_instances_position_check',
      sql`${table.column} >= 0 and ${table.row} >= 0 and ${table.number} >= 1`,
    ),
  ],
);

/**
 * Handouts (ADR-028). A document's content is one JSON column:
 * it is always read and written whole, and never searched.
 */
export const handouts = sqliteTable(
  'handouts',
  {
    id: text('id').primaryKey(),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    gmNotes: text('gm_notes').notNull().default(''),
    contentType: text('content_type', { enum: HANDOUT_CONTENT_TYPES }).notNull(),
    status: text('status', { enum: HANDOUT_STATUSES }).notNull(),
    documentJson: text('document_json', { mode: 'json' }).$type<HandoutDocument>(),
    /** A picture handout's file. Restrict: an asset a handout still uses cannot be deleted. */
    assetId: text('asset_id').references((): AnySQLiteColumn => assets.id, {
      onDelete: 'restrict',
    }),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    check('handouts_title_check', sql`length(${table.title}) between 1 and 80`),
    check('handouts_description_check', sql`length(${table.description}) <= 1000`),
    check('handouts_gm_notes_check', sql`length(${table.gmNotes}) <= 1000`),
    check('handouts_content_type_check', sql`${table.contentType} in ('IMAGE', 'DOCUMENT')`),
    check('handouts_status_check', sql`${table.status} in ('DRAFT', 'PUBLISHED', 'ARCHIVED')`),
    // A document handout has its content.
    check(
      'handouts_document_check',
      sql`${table.contentType} <> 'DOCUMENT' or ${table.documentJson} is not null`,
    ),
  ],
);

/**
 * Who may read a handout (ADR-028): the unique pair (handout, character). It has no timestamps and no history.
 * It reaches whichever phone holds the character, and is deleted with either side.
 */
export const handoutGrants = sqliteTable(
  'handout_grants',
  {
    handoutId: text('handout_id')
      .notNull()
      .references((): AnySQLiteColumn => handouts.id, { onDelete: 'cascade' }),
    characterId: text('character_id')
      .notNull()
      .references((): AnySQLiteColumn => characters.id, { onDelete: 'cascade' }),
  },
  (table) => [
    primaryKey({ columns: [table.handoutId, table.characterId] }),
    index('handout_grants_character_idx').on(table.characterId),
  ],
);

/**
 * Which phone holds which of this campaign's characters (DOMAIN_MODEL §21.2a, ADR-030). The character is the key, so a
 * character has at most one holder, and the device is unique, so a phone holds one character here. It is the same phone
 * in two campaigns that holds one in each. `device_id` names a device of the installation database: no foreign key
 * across two databases, so opening the campaign sweeps the rows naming a device that is gone or no longer a phone.
 */
export const characterHolds = sqliteTable('character_holds', {
  characterId: text('character_id')
    .primaryKey()
    .references((): AnySQLiteColumn => characters.id, { onDelete: 'cascade' }),
  deviceId: text('device_id').notNull().unique(),
});

/**
 * What a screen shows instead of the map (ADR-028). `target` is `interactive` (every tablet shares one) or a display
 * device's id, so it is no foreign key; the handout's is, so deleting a handout sends every screen showing it back to
 * the map. One row per target: a screen shows at most one handout.
 */
export const screenHandouts = sqliteTable('screen_handouts', {
  target: text('target').primaryKey(),
  handoutId: text('handout_id')
    .notNull()
    .references((): AnySQLiteColumn => handouts.id, { onDelete: 'cascade' }),
});
