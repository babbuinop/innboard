import type { CampaignScope } from '@innboard/application';
import type { DatabaseHandle } from './client.js';
import { SqliteCharacterHoldRepository } from './character-hold-repository.js';
import {
  SqliteHandoutGrantRepository,
  SqliteScreenHandoutRepository,
} from './handout-grant-repository.js';
import { SqliteHandoutRepository } from './handout-repository.js';
import {
  SqliteAssetRepository,
  SqliteDungeonRepository,
  SqliteMapAreaRepository,
  SqliteMapRepository,
  SqliteTableStateRepository,
  SqliteUnitOfWork,
} from './map-repositories.js';
import { SqliteSceneMarkRepository } from './scene-mark-repository.js';
import { SqliteSessionRecordRepository } from './session-record-repository.js';
import {
  SqliteCharacterRepository,
  SqliteTokenDefinitionRepository,
  SqliteTokenInstanceRepository,
} from './token-repositories.js';

/**
 * Every campaign-scoped repository over one connection, with the one unit of work that guards them
 * (ADR-030). The file store is not here: it is a folder, chosen by whoever holds the campaign.
 */
export function sqliteCampaignRepositories(
  handle: DatabaseHandle,
): Omit<CampaignScope, 'files' | 'notes' | 'drawings' | 'names'> {
  const { db } = handle;
  return {
    dungeons: new SqliteDungeonRepository(db),
    maps: new SqliteMapRepository(db),
    areas: new SqliteMapAreaRepository(db),
    table: new SqliteTableStateRepository(db),
    characters: new SqliteCharacterRepository(db),
    definitions: new SqliteTokenDefinitionRepository(db),
    instances: new SqliteTokenInstanceRepository(db),
    handouts: new SqliteHandoutRepository(db),
    grants: new SqliteHandoutGrantRepository(db),
    screens: new SqliteScreenHandoutRepository(db),
    holds: new SqliteCharacterHoldRepository(db),
    assets: new SqliteAssetRepository(db),
    sessions: new SqliteSessionRecordRepository(db),
    marks: new SqliteSceneMarkRepository(db),
    uow: new SqliteUnitOfWork(handle.sqlite),
  };
}
