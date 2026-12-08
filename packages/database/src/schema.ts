import { check, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';
import { DEVICE_CLASSES, DEVICE_STATUSES } from '@innboard/domain';

/**
 * The installation database (`innboard.sqlite` in the data folder, ADR-030): only what serves every campaign,
 * the devices and the campaign library. Everything a campaign holds lives in its own folder
 * (`campaign-schema.ts`).
 *
 * Timestamps are stored as integer Unix milliseconds and converted to ISO 8601 strings at the
 * repository boundary (DOMAIN_MODEL §2.3).
 */

/**
 * The campaign folders the console knows (DOMAIN_MODEL §5.4). The id is the one stored inside the folder; the
 * name is copied from it, so an entry whose folder is missing still has one. At most one row is open: the
 * campaign reopened at start-up.
 */
export const campaignLibrary = sqliteTable(
  'campaign_library',
  {
    id: text('id').primaryKey(),
    path: text('path').notNull().unique(),
    name: text('name').notNull(),
    /** Copied from the folder like the name; up to 500 characters (`CAMPAIGN_DESCRIPTION_MAX`). */
    description: text('description'),
    isOpen: integer('is_open', { mode: 'boolean' }).notNull().default(false),
    lastOpenedAt: integer('last_opened_at'),
    createdAt: integer('created_at').notNull(),
    packConfirmed: integer('pack_confirmed', { mode: 'boolean' }).notNull().default(false),
    /** The GM tidied this campaign out of the everyday list (release 0.8). Installation data: never in the folder. */
    archived: integer('archived', { mode: 'boolean' }).notNull().default(false),
  },
  (table) => [
    check('campaign_library_name_check', sql`length(${table.name}) between 1 and 120`),
    uniqueIndex('campaign_library_one_open_unique')
      .on(table.isOpen)
      .where(sql`${table.isOpen} = 1`),
  ],
);

/**
 * Browser devices (DOMAIN_MODEL §21). They belong to the installation, not to a campaign
 * (ADR-023), so there is no foreign key. Only the hash of the cookie is stored.
 */
export const devices = sqliteTable(
  'devices',
  {
    id: text('id').primaryKey(),
    shortId: text('short_id').notNull().unique(),
    name: text('name').notNull(),
    deviceClass: text('device_class', { enum: DEVICE_CLASSES }),
    status: text('status', { enum: DEVICE_STATUSES }).notNull(),
    cookieHash: text('cookie_hash').notNull().unique(),
    /** The GM's own name for the device (GM only). Dropped when the device is disconnected. */
    label: text('label'),
    lastSeenAt: integer('last_seen_at'),
    revokedAt: integer('revoked_at'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    check('devices_status_check', sql`${table.status} in ('WAITING', 'ASSIGNED', 'REVOKED')`),
    check(
      'devices_class_check',
      sql`${table.deviceClass} is null or ${table.deviceClass} in ('INTERACTIVE', 'PLAYER', 'DISPLAY')`,
    ),
    // A waiting device has no class and an assigned one has one.
    check(
      'devices_class_matches_status_check',
      sql`(${table.status} = 'WAITING' and ${table.deviceClass} is null)
        or (${table.status} = 'ASSIGNED' and ${table.deviceClass} is not null)
        or ${table.status} = 'REVOKED'`,
    ),
    check(
      'devices_label_check',
      sql`${table.label} is null or length(${table.label}) between 1 and 40`,
    ),
  ],
);
