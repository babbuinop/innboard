import type { CharacterHoldRepository } from './character-holds.js';
import type { DrawingSource } from './drawing-source.js';
import type { HandoutGrantRepository } from './handout-grants.js';
import type { NoteFiles } from './note-service.js';
import type {
  AssetRepository,
  AssetStore,
  CharacterRepository,
  DungeonRepository,
  HandoutRepository,
  MapAreaRepository,
  MapRepository,
  TableStateRepository,
  TokenDefinitionRepository,
  TokenInstanceRepository,
  UnitOfWork,
} from './ports.js';
import type { ScreenHandoutRepository } from './screen-handouts.js';
import type { SceneMarkRepository } from './scene-marks.js';
import type { SessionRecordRepository } from './session-records.js';

/**
 * Everything that belongs to one campaign (ADR-030): its repositories, the unit of work that guards
 * them, and the store of its uploaded files. Devices are not here: they belong to the installation (ADR-023).
 */
export interface CampaignScope {
  readonly dungeons: DungeonRepository;
  readonly maps: MapRepository;
  readonly areas: MapAreaRepository;
  /** What the table shows right now: the active map. */
  readonly table: TableStateRepository;
  readonly characters: CharacterRepository;
  readonly definitions: TokenDefinitionRepository;
  readonly instances: TokenInstanceRepository;
  readonly handouts: HandoutRepository;
  readonly grants: HandoutGrantRepository;
  readonly screens: ScreenHandoutRepository;
  /** Which phone holds which of this campaign's characters (DOMAIN_MODEL §21.2a). */
  readonly holds: CharacterHoldRepository;
  readonly assets: AssetRepository;
  /** This campaign's evenings (DOMAIN_MODEL §6). */
  readonly sessions: SessionRecordRepository;
  /** The scenes marked played, per session (release 0.9). */
  readonly marks: SceneMarkRepository;
  readonly files: AssetStore;
  /** The GM's notes: Markdown files in the campaign folder (ADR-037). */
  readonly notes: NoteFiles;
  /** The folder's own name and everything in it, for the portable-name report (ADR-038). */
  names(): Promise<{ folder: string; entries: string[] }>;
  /** The pack code loaded with this campaign (ADR-032): it draws the campaign's drawn maps. Dropped when the campaign closes. */
  readonly drawings: DrawingSource;
  readonly uow: UnitOfWork;
}

/**
 * The open campaign, held once by the composition root. Campaign-scoped services and snapshot
 * modules ask it for the scope on every call and never keep it, so swapping what it points at
 * reaches all of them at once.
 */
export interface OpenCampaign<Scope extends CampaignScope = CampaignScope> {
  /** The open campaign's scope. With none open it throws `CAMPAIGN_NOT_OPEN` (`409`), so a content route says so. */
  current(): Scope;
  /** The open campaign's scope, or `null` with none open: for what still works without one (snapshots, devices). */
  opened(): Scope | null;
  /** The open campaign's id, or `null` with none open: the address every campaign-scoped path is built from (API §6.5). */
  campaignId(): string | null;
}
