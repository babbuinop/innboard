import { asc, eq, ne, sql } from 'drizzle-orm';
import type { DeviceRepository } from '@innboard/application';
import type { Device, DeviceStatus } from '@innboard/domain';
import type { AppDatabase } from './client.js';
import { devices } from './schema.js';

type Row = typeof devices.$inferSelect;

const iso = (ms: number): string => new Date(ms).toISOString();
const isoOrNull = (ms: number | null): string | null => (ms === null ? null : iso(ms));
const ms = (value: string): number => Date.parse(value);
const msOrNull = (value: string | null): number | null =>
  value === null ? null : Date.parse(value);

function toDomain(row: Row): Device {
  return {
    id: row.id,
    shortId: row.shortId,
    name: row.name,
    deviceClass: row.deviceClass,
    status: row.status,
    cookieHash: row.cookieHash,
    label: row.label,
    lastSeenAt: isoOrNull(row.lastSeenAt),
    revokedAt: isoOrNull(row.revokedAt),
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  };
}

function toRow(device: Device): Row {
  return {
    id: device.id,
    shortId: device.shortId,
    name: device.name,
    deviceClass: device.deviceClass,
    status: device.status,
    cookieHash: device.cookieHash,
    label: device.label,
    lastSeenAt: msOrNull(device.lastSeenAt),
    revokedAt: msOrNull(device.revokedAt),
    createdAt: ms(device.createdAt),
    updatedAt: ms(device.updatedAt),
  };
}

/** SQLite reports which column broke a unique index in the message; the code alone is not enough. */
export function isUniqueViolation(error: unknown, column: string): boolean {
  const failure = error as { code?: unknown; message?: unknown } | null;
  return (
    typeof failure?.code === 'string' &&
    failure.code.startsWith('SQLITE_CONSTRAINT') &&
    typeof failure.message === 'string' &&
    failure.message.includes(column)
  );
}

export class SqliteDeviceRepository implements DeviceRepository {
  constructor(private readonly db: AppDatabase) {}

  async insert(device: Device): Promise<void> {
    this.db.insert(devices).values(toRow(device)).run();
  }

  async update(device: Device): Promise<void> {
    this.db.update(devices).set(toRow(device)).where(eq(devices.id, device.id)).run();
  }

  async findById(id: string): Promise<Device | null> {
    const row = this.db.select().from(devices).where(eq(devices.id, id)).get();
    return row ? toDomain(row) : null;
  }

  async findByCookieHash(hash: string): Promise<Device | null> {
    const row = this.db.select().from(devices).where(eq(devices.cookieHash, hash)).get();
    return row ? toDomain(row) : null;
  }

  async findByShortId(shortId: string): Promise<Device | null> {
    const row = this.db.select().from(devices).where(eq(devices.shortId, shortId)).get();
    return row ? toDomain(row) : null;
  }

  /** Waiting devices first, then by when they joined. Revoked devices are not listed. */
  async list(): Promise<Device[]> {
    return this.db
      .select()
      .from(devices)
      .where(ne(devices.status, 'REVOKED'))
      .orderBy(
        sql`case when ${devices.status} = 'WAITING' then 0 else 1 end`,
        asc(devices.createdAt),
        asc(devices.id),
      )
      .all()
      .map(toDomain);
  }

  async count(status: DeviceStatus): Promise<number> {
    const row = this.db
      .select({ total: sql<number>`count(*)` })
      .from(devices)
      .where(eq(devices.status, status))
      .get();
    return row?.total ?? 0;
  }
}
