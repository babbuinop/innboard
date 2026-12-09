import {
  copyFileSync,
  createReadStream,
  existsSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { mkdir, readdir, rm } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import type {
  CampaignFolders,
  CampaignRecord,
  FolderInspection,
  OpenedCampaign,
  PreparedImport,
  PreparedRestore,
  StoredBackup,
} from '@innboard/application';
import {
  campaignSchemaVersion,
  migrationSetVersion,
  openDatabase,
  readCampaignDatabaseHeader,
  runCampaignMigrations,
  SqliteCampaignRecordRepository,
  sqliteCampaignRepositories,
} from '@innboard/database';
import { DomainError, nameKey, type SupportedLocale } from '@innboard/domain';
import { CAMPAIGN_LOCK, CampaignLocks, readOrCreateInstallationId } from './campaign-lock.js';
import { loadPack, type LoadedPack } from '@innboard/drawing';
import { PackDrawings } from './campaign-drawings.js';
import {
  backedUp,
  deleteBackup,
  listBackups,
  makeBackup,
  makeExport,
  prepareRebuild,
  prepareRestore,
  type BackupSource,
} from './campaign-backups.js';
import { prepareImport } from './campaign-import.js';
import { isLink } from './is-link.js';
import { APPLICATION_VERSION } from './version.js';
import { FileAssetStore } from './file-asset-store.js';
import { FileNoteFiles } from './file-note-files.js';
import type { ServerCampaignScope } from './open-campaign-slot.js';

/** The files a campaign folder holds (DOMAIN_MODEL §5.4). */
export const CAMPAIGN_DATABASE = 'campaign.sqlite';
export const CAMPAIGN_ASSETS = 'assets';
/** The GM's notes, one Markdown file each (ADR-037). Made on first use, not with the campaign. */
export const CAMPAIGN_NOTES = 'notes';
/** The campaign's pack code (ADR-032): a folder whose `index.js` exports `drawings({ draw })`. */
export const CAMPAIGN_PACK = 'pack';
/**
 * Written when a folder is made here: the id of the installation that made the folder and so confirmed its pack. A
 * folder copied to another computer carries an id that is not that computer's, and asks again (ticket audit-fixes/06).
 */
const PACK_CONFIRMED_BY = '.pack-confirmed';
/** In the data folder once a demo copy has been made. */
const DEMO_TRIED = 'demo-tried';

/** What a backup leaves out: the live database (a snapshot goes in), its copies, and what is this computer's own. */
function leftOutOfBackups(path: string): boolean {
  return path.startsWith(CAMPAIGN_DATABASE) || path === CAMPAIGN_LOCK || path === PACK_CONFIRMED_BY;
}

function backupSource(
  folder: string,
  database: ReturnType<typeof openDatabase>,
  record: CampaignRecord,
): BackupSource {
  return {
    folder,
    record,
    database: {
      name: CAMPAIGN_DATABASE,
      snapshot: (target) => void database.sqlite.prepare('VACUUM INTO ?').run(target),
    },
    uploads: CAMPAIGN_ASSETS,
    leftOut: leftOutOfBackups,
    schemaVersion: campaignSchemaVersion(database),
    appVersion: APPLICATION_VERSION,
  };
}

/** Marks a campaign folder as one this installation made, so its pack code is already confirmed. */
export function markPackConfirmedHere(path: string, dataDir: string): void {
  writeFileSync(join(path, PACK_CONFIRMED_BY), readOrCreateInstallationId(resolve(dataDir)));
}

/** Whether the database, or a file SQLite keeps beside it, is a link: it would read or write elsewhere (threat C3). */
function linkedDatabase(folder: string): boolean {
  return ['', '-wal', '-shm', '-journal'].some((suffix) =>
    isLink(join(folder, CAMPAIGN_DATABASE + suffix)),
  );
}

/** Every file, folder and link below `root`, relative to it with `/`. Links are named, never followed. */
async function entriesBelow(root: string, prefix = ''): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await readdir(join(root, prefix), { withFileTypes: true })) {
    const path = prefix + entry.name;
    found.push(path);
    if (entry.isDirectory()) found.push(...(await entriesBelow(root, `${path}/`)));
  }
  return found.sort();
}

/**
 * Campaign folders on disk (ADR-030): new ones go under `<data>/campaigns/`, and each holds its own database and
 * uploaded files. Opening one takes its lock, copies and upgrades an older database, and refuses a newer one.
 */
export class FileCampaignFolders implements CampaignFolders<ServerCampaignScope> {
  private readonly root: string;
  private readonly dataDir: string;
  private readonly backups: string;
  private readonly locks: CampaignLocks;
  private readonly installationId: string;

  constructor(
    dataDir: string,
    private readonly migrationsFolder: string,
    /** Told why a campaign's pack could not be used; the campaign still opens (ADR-032). */
    private readonly onPackFailure: (error: unknown) => void = () => undefined,
    private readonly onBackupFailure: (error: unknown) => void = () => undefined,
    /** Where the shipped demo exports are. */
    private readonly demoDir: string | null = null,
  ) {
    this.dataDir = resolve(dataDir);
    this.root = resolve(dataDir, 'campaigns');
    this.backups = resolve(dataDir, 'backups');
    this.installationId = readOrCreateInstallationId(resolve(dataDir));
    this.locks = new CampaignLocks(this.installationId);
  }

  listBackups(id: string): Promise<StoredBackup[]> {
    return listBackups(this.backups, id);
  }

  backedUp(): Promise<Array<{ id: string; name: string }>> {
    return backedUp(this.backups);
  }

  deleteBackup(id: string, file: string, anyKind?: boolean): Promise<void> {
    return deleteBackup(this.backups, id, file, anyKind);
  }

  prepareRebuild(id: string, file: string, folder: string): Promise<PreparedRestore> {
    return prepareRebuild(this.backups, id, file, this.restoreOptions(id, folder));
  }

  prepareRestore(id: string, file: string, folder: string): Promise<PreparedRestore> {
    return prepareRestore(this.backups, id, file, this.restoreOptions(id, folder));
  }

  private restoreOptions(id: string, folder: string) {
    return {
      folder,
      isCampaign: (staging: string) => {
        const database = join(staging, CAMPAIGN_DATABASE);
        return existsSync(database) && readCampaignDatabaseHeader(database)?.record.id === id;
      },
      schemaVersion: migrationSetVersion(this.migrationsFolder),
      // The database's copies from before an upgrade, and what is this computer's own, stay (ADR-038).
      kept: (name: string) =>
        name.startsWith(`${CAMPAIGN_DATABASE}.bak-`) ||
        name === CAMPAIGN_LOCK ||
        name === PACK_CONFIRMED_BY,
    };
  }

  prepareImport(bytes: AsyncIterable<Uint8Array>, id: string): Promise<PreparedImport> {
    return prepareImport(bytes, {
      root: this.root,
      dataDir: this.dataDir,
      id,
      schemaVersion: migrationSetVersion(this.migrationsFolder),
      database: CAMPAIGN_DATABASE,
      ours: [PACK_CONFIRMED_BY, CAMPAIGN_LOCK],
    });
  }

  demoExport(language: SupportedLocale): AsyncIterable<Uint8Array> {
    const file = this.demoDir && join(this.demoDir, `demo-${language}.zip`);
    if (!file || !existsSync(file)) throw new DomainError('NOT_FOUND');
    return createReadStream(file);
  }

  async demoTried(): Promise<boolean> {
    return statSync(join(this.dataDir, DEMO_TRIED), { throwIfNoEntry: false })?.isFile() ?? false;
  }

  async markDemoTried(): Promise<void> {
    writeFileSync(join(this.dataDir, DEMO_TRIED), '');
  }

  newFolderPath(folderName: string): string {
    return join(this.root, folderName);
  }

  /** Whether anything there has this name, in any case or Unicode form, whatever the disk tells apart. */
  async exists(path: string): Promise<boolean> {
    if (!existsSync(dirname(path))) return false;
    const key = nameKey(basename(path));
    return readdirSync(dirname(path)).some((name) => nameKey(name) === key);
  }

  normalize(path: string): string {
    return resolve(path);
  }

  async inspect(path: string): Promise<FolderInspection> {
    try {
      if (!statSync(path).isDirectory()) return { state: 'NOT_A_FOLDER' };
    } catch {
      return { state: 'NOT_A_FOLDER' };
    }
    const file = join(path, CAMPAIGN_DATABASE);
    const header =
      existsSync(file) && !linkedDatabase(path) ? readCampaignDatabaseHeader(file) : null;
    if (!header) return { state: 'NOT_A_CAMPAIGN' };
    const target = migrationSetVersion(this.migrationsFolder);
    return {
      state: 'CAMPAIGN',
      record: header.record,
      version:
        header.schemaVersion > target
          ? 'TOO_NEW'
          : header.schemaVersion < target
            ? 'OLDER'
            : 'CURRENT',
      lockedByAnother: this.locks.heldByAnother(path),
      hasPack: existsSync(join(path, CAMPAIGN_PACK)),
      packConfirmedHere: this.readPackMarker(path) === this.installationId,
    };
  }

  private readPackMarker(path: string): string | null {
    const marker = join(path, PACK_CONFIRMED_BY);
    // A link could point at this computer's own id and confirm a stranger's code.
    if (isLink(marker)) return null;
    try {
      return readFileSync(marker, 'utf8').trim();
    } catch {
      return null;
    }
  }

  async create(path: string, record: CampaignRecord): Promise<void> {
    await mkdir(this.root, { recursive: true });
    // Not recursive: if anything appeared at that path since it was checked, this fails and touches nothing.
    await mkdir(path);
    try {
      await mkdir(join(path, CAMPAIGN_ASSETS));
      const database = openDatabase(join(path, CAMPAIGN_DATABASE));
      try {
        runCampaignMigrations(database, this.migrationsFolder);
        new SqliteCampaignRecordRepository(database.db).insert(record);
      } finally {
        database.close();
      }
    } catch (error) {
      await this.removeCreated(path);
      throw error;
    }
  }

  async removeCreated(path: string): Promise<void> {
    await rm(path, { recursive: true, force: true });
  }

  async open(
    path: string,
    loadPack: boolean,
    at: string,
  ): Promise<OpenedCampaign<ServerCampaignScope>> {
    this.locks.acquire(path);
    try {
      return await this.openLocked(path, loadPack, at);
    } catch (error) {
      this.locks.release(path);
      throw error;
    }
  }

  /** The folder's pack, or `null` when it has none or it cannot be loaded: a drawn map is then broken, the campaign is not. */
  private async loadPackOf(path: string): Promise<LoadedPack | null> {
    const folder = join(path, CAMPAIGN_PACK);
    if (!existsSync(folder)) return null;
    try {
      return await loadPack(folder);
    } catch (error) {
      this.onPackFailure(error);
      return null;
    }
  }

  private async openLocked(
    path: string,
    loadPack: boolean,
    at: string,
  ): Promise<OpenedCampaign<ServerCampaignScope>> {
    const file = join(path, CAMPAIGN_DATABASE);
    const database = openDatabase(file);
    try {
      const current = migrationSetVersion(this.migrationsFolder);
      const written = campaignSchemaVersion(database);
      if (written > current) {
        throw new DomainError('CAMPAIGN_UNAVAILABLE', { details: [{ code: 'TOO_NEW' }] });
      }
      if (written > 0 && written < current) {
        // The GM's way back from a migration (ADR-040): no backup, no migration.
        try {
          // The header reads an older schema's row; the repository below expects the upgraded one.
          const { record } = readCampaignDatabaseHeader(file)!;
          await makeBackup(this.backups, backupSource(path, database, record), {
            kind: 'auto',
            at,
          });
        } catch (error) {
          this.onBackupFailure(error);
          throw new DomainError('CAMPAIGN_UNAVAILABLE', { details: [{ code: 'BACKUP_FAILED' }] });
        }
        // A way back if the upgrade goes wrong (ADR-030): the database as it was, folded into one file first.
        database.sqlite.pragma('wal_checkpoint(TRUNCATE)');
        // Removed first: copying over a link would write to what it points at.
        rmSync(`${file}.bak-${written}`, { force: true });
        copyFileSync(file, `${file}.bak-${written}`);
      }
      runCampaignMigrations(database, this.migrationsFolder);
      const records = new SqliteCampaignRecordRepository(database.db);
      let record = records.get();
      if (!record) {
        throw new DomainError('CAMPAIGN_FOLDER_INVALID', { details: [{ code: 'NOT_A_CAMPAIGN' }] });
      }
      // The pack is loaded here and nowhere else: never again until the campaign is opened again (ADR-032).
      const drawings = new PackDrawings(
        loadPack ? await this.loadPackOf(path) : null,
        this.onPackFailure,
      );
      const source = () => backupSource(path, database, record!);
      return {
        get record(): CampaignRecord {
          return record!;
        },
        scope: {
          ...sqliteCampaignRepositories(database),
          files: new FileAssetStore(join(path, CAMPAIGN_ASSETS)),
          notes: new FileNoteFiles(join(path, CAMPAIGN_NOTES)),
          drawings,
          names: async () => ({ folder: basename(path), entries: await entriesBelow(path) }),
        },
        rename: (name, at) => {
          records.rename(name, at);
          record = records.get() ?? record;
          return record!;
        },
        describe: (description, at) => {
          records.describe(description, at);
          record = records.get() ?? record;
          return record!;
        },
        backup: (request) => makeBackup(this.backups, source(), request),
        export: (at) => makeExport(this.dataDir, source(), at),
        close: () => {
          database.close();
          this.locks.release(path);
        },
      };
    } catch (error) {
      database.close();
      throw error;
    }
  }
}
