import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { describe, expect, it } from 'vitest';
import { readCampaignDatabaseHeader } from '../src/campaign-repositories.js';

describe('readCampaignDatabaseHeader', () => {
  it('reads a campaign written before a column was added to its row', () => {
    const folder = mkdtempSync(join(tmpdir(), 'header-'));
    const file = join(folder, 'campaign.sqlite');
    const sqlite = new Database(file);
    sqlite.exec(`
      CREATE TABLE campaign (slot integer PRIMARY KEY, id text, name text, created_at integer, updated_at integer);
      INSERT INTO campaign VALUES (1, 'id-1', 'Old', 0, 0);
      PRAGMA user_version = 3;
    `);
    sqlite.close();

    expect(readCampaignDatabaseHeader(file)).toMatchObject({
      schemaVersion: 3,
      record: { id: 'id-1', name: 'Old', description: null },
    });
    rmSync(folder, { recursive: true });
  });
});
