import {
  assertPortableName,
  brokenNames,
  campaignFolderName,
  cleanCampaignDescription,
  cleanCampaignName,
  cleanFolderPath,
  DomainError,
  nameKey,
  portableNameProblem,
  type CampaignId,
  type SupportedLocale,
} from '@innboard/domain';
import type { CampaignScope, OpenCampaign } from './open-campaign.js';
import type { Clock, IdGenerator, RuntimeInfo } from './ports.js';
import { dropOrphanMarks } from './scene-marks.js';
import type { StateModule, Viewer } from './snapshot.js';
import type { StateBus } from './state-bus.js';

/** What a campaign folder says about itself: its database's one `campaign` row (DOMAIN_MODEL §5.4). */
export interface CampaignRecord {
  id: CampaignId;
  name: string;
  /** Up to `CAMPAIGN_DESCRIPTION_MAX` characters, or none. */
  description: string | null;
  createdAt: string;
  updatedAt: string;
}

/** One row of the installation's campaign library. */
export interface CampaignLibraryRow {
  id: CampaignId;
  /** Absolute path of the campaign folder. */
  path: string;
  /** Copied from the folder when last read, so an entry whose folder is missing still has a name. */
  name: string;
  /** Copied from the folder the same way, so an unavailable campaign still shows its last known description. */
  description: string | null;
  /** At most one row: the campaign reopened at start-up. */
  open: boolean;
  lastOpenedAt: string | null;
  createdAt: string;
  /** The GM allowed this folder's pack code to run on this computer (ADR-032). Kept by the installation, not trusted from the folder (an importer's marker only seeds it). */
  packConfirmed: boolean;
  /** The GM put it away (release 0.8): it can only be unarchived or removed. Kept by the installation, so it works on an unavailable campaign. */
  archived: boolean;
}

/** Worked out when the library is read, never stored. */
export type CampaignAvailability = 'AVAILABLE' | 'MISSING' | 'TOO_NEW' | 'LOCKED';

export interface CampaignLibraryEntry extends CampaignLibraryRow {
  availability: CampaignAvailability;
  /** The folder holds pack code. With `packConfirmed` false it has not run, and the console asks. */
  hasPack: boolean;
}

/** The installation's library table. */
export interface CampaignLibraryRepository {
  /** Every entry, most recently opened first. */
  list(): Promise<CampaignLibraryRow[]>;
  findById(id: CampaignId): Promise<CampaignLibraryRow | null>;
  /** The entry marked open, if any. */
  findOpen(): Promise<CampaignLibraryRow | null>;
  insert(row: CampaignLibraryRow): Promise<void>;
  /** Marks this entry open (and every other closed), with its name and description as the folder says them now. */
  markOpen(id: CampaignId, at: string, name: string, description: string | null): Promise<void>;
  /** No entry open. */
  markClosed(): Promise<void>;
  /**
   * The entry's folder is now here, with the name and description the folder carries. Without `packConfirmed` the
   * entry keeps its answer about pack code.
   */
  relocate(
    id: CampaignId,
    path: string,
    name: string,
    description: string | null,
    packConfirmed?: boolean,
  ): Promise<void>;
  /** The entry's name, as the open campaign now calls itself. */
  rename(id: CampaignId, name: string): Promise<void>;
  /** The entry's description, as the open campaign now has it. */
  describe(id: CampaignId, description: string | null): Promise<void>;
  /** The GM allows this entry's pack code to run. */
  confirmPack(id: CampaignId): Promise<void>;
  /** Archives or unarchives the entry; nothing else about it changes. */
  setArchived(id: CampaignId, archived: boolean): Promise<void>;
  /** Forgets the entry. Nothing on disk is touched. */
  remove(id: CampaignId): Promise<void>;
}

/** One backup to make of the open campaign (ADR-038). */
export interface BackupRequest {
  /** `auto` follows a session and is subject to retention; `manual` is the GM's. */
  kind: 'auto' | 'manual';
  /** ISO 8601, UTC. */
  at: string;
  /** The session it followed. */
  sessionId?: string;
}

/** One backup as it is stored. */
export interface StoredBackup {
  /** Its file name, which is how it is asked for. */
  file: string;
  kind: BackupRequest['kind'];
  createdAt: string;
  sessionId: string | null;
  /** The bytes it added: its zip and the uploads no older backup holds. */
  size: number;
}

/** A backup as the GM's list shows it, with the session it followed if the campaign still has its record. */
export type ListedBackup = Omit<StoredBackup, 'sessionId'> & {
  session: { number: number; title: string | null; startedAt: string } | null;
};

/** The backups of a campaign the library no longer has. */
export interface OrphanBackups {
  id: CampaignId;
  /** As its newest backup names it. */
  name: string;
  backups: ListedBackup[];
}

/** A backup checked and built, not yet in place: until `apply`, nothing happens to the folder. */
export interface PreparedRestore {
  /** Replaces the closed campaign folder's contents. */
  apply(): Promise<void>;
  /** Removes what was built. Safe after `apply`. */
  discard(): Promise<void>;
}

/** An export checked and built beside the campaign folders, not yet one of them. */
export interface PreparedImport {
  /** The campaign it holds, already with its new id. */
  record: CampaignRecord;
  moveTo(path: string): Promise<void>;
  /** Removes what was built. Safe after `moveTo`. */
  discard(): Promise<void>;
}

/** A campaign folder opened: its scope for the services, and how to let go of it. */
export interface OpenedCampaign<Scope extends CampaignScope = CampaignScope> {
  /** The folder's own row; it follows `rename`. */
  readonly record: CampaignRecord;
  readonly scope: Scope;
  /** Writes the new name into the folder's database and returns the row as it is now. */
  rename(name: string, at: string): CampaignRecord;
  /** Writes the description (or none) into the folder's database and returns the row as it is now. */
  describe(description: string | null, at: string): CampaignRecord;
  backup(request: BackupRequest): Promise<void>;
  /** Writes the export to a temporary file and returns its path; whoever sends it removes it. */
  export(at: string): Promise<string>;
  /** Closes its database and lets go of the folder's lock. Called once, by whoever holds it. */
  close(): void;
}

/** What reading a folder finds, without changing it. */
export type FolderInspection =
  | { state: 'NOT_A_FOLDER' }
  | { state: 'NOT_A_CAMPAIGN' }
  | {
      state: 'CAMPAIGN';
      record: CampaignRecord;
      /** Against the schema this application writes: an `OLDER` campaign is upgraded on open, a `TOO_NEW` one never. */
      version: 'CURRENT' | 'OLDER' | 'TOO_NEW';
      /** Another running InnBoard holds the folder's lock. A lock this one holds does not count. */
      lockedByAnother: boolean;
      /** The folder holds pack code. */
      hasPack: boolean;
      /** The folder says this installation confirmed its pack when it was made here. */
      packConfirmedHere: boolean;
    };

/** The campaign folders on disk and the database inside each (implemented by the server). */
export interface CampaignFolders<Scope extends CampaignScope = CampaignScope> {
  /** Newest first. */
  listBackups(id: CampaignId): Promise<StoredBackup[]>;
  /** Every campaign that has backups, named as its newest readable one names it. */
  backedUp(): Promise<Array<{ id: CampaignId; name: string }>>;
  /** Removes a backup and the uploads only it held. An automatic one is `CONFLICT` unless `anyKind`. */
  deleteBackup(id: CampaignId, file: string, anyKind?: boolean): Promise<void>;
  /**
   * As `prepareRestore`, into a folder that is empty or not there yet (`CAMPAIGN_FOLDER_INVALID` otherwise).
   * `discard` before `apply` leaves the path as it was.
   */
  prepareRebuild(id: CampaignId, file: string, folder: string): Promise<PreparedRestore>;
  /** Checks and builds a backup for `folder`: `ARCHIVE_INVALID` leaves everything as it was. */
  prepareRestore(id: CampaignId, file: string, folder: string): Promise<PreparedRestore>;
  /** Checks and builds an export as a new campaign with this id: `ARCHIVE_INVALID` leaves nothing. */
  prepareImport(bytes: AsyncIterable<Uint8Array>, id: CampaignId): Promise<PreparedImport>;
  /** The shipped export of the demo campaign (ADR-038, amendment). `NOT_FOUND` where none is shipped. */
  demoExport(language: SupportedLocale): AsyncIterable<Uint8Array>;
  /** Whether this installation has made a demo copy. */
  demoTried(): Promise<boolean>;
  markDemoTried(): Promise<void>;
  /** Where a new campaign with this folder name goes: `<data>/campaigns/<folderName>`. */
  newFolderPath(folderName: string): string;
  /** Whether anything at all is at that path. */
  exists(path: string): Promise<boolean>;
  /** The absolute, tidy form of a path the GM gave (no `..`, no trailing separator). */
  normalize(path: string): string;
  /** Reads a folder: whether it is a campaign, its row, its schema version and its lock. Changes nothing. */
  inspect(path: string): Promise<FolderInspection>;
  /** Makes a new campaign folder there with its database. Fails if anything is at that path. */
  create(path: string, record: CampaignRecord): Promise<void>;
  /** Undoes `create` when the library refuses the new entry. Never used on a folder it did not create. */
  removeCreated(path: string): Promise<void>;
  /**
   * Takes the folder's lock (`CAMPAIGN_UNAVAILABLE` `LOCKED` if another running InnBoard holds it; a lock left by
   * a process that is gone is taken over), then opens the database. An older one is copied first
   * (`campaign.sqlite.bak-<version>`) and then upgraded; a newer one is refused (`TOO_NEW`) untouched. If anything
   * fails, the lock is let go. An older campaign is also backed up (dated `at`) before the upgrade, and refused
   * (`BACKUP_FAILED`) if that fails. The pack code is loaded only with `loadPack` (the GM confirmed it); without,
   * every drawing is unavailable and none of the pack runs.
   */
  open(path: string, loadPack: boolean, at: string): Promise<OpenedCampaign<Scope>>;
}

/** The one open campaign (ADR-030): what the services read, and what the library swaps. */
export interface SwappableOpenCampaign<
  Scope extends CampaignScope = CampaignScope,
> extends OpenCampaign<Scope> {
  /** The open campaign's own row, or `null` with none open. */
  record(): CampaignRecord | null;
  /** Puts this campaign in place of the one before, which is closed. `null` leaves none open. */
  swap(opened: OpenedCampaign<Scope> | null): void;
  /** Backs up the open campaign. `CAMPAIGN_NOT_OPEN` with none open. */
  backup(request: BackupRequest): Promise<void>;
  /** Exports the open campaign. `CAMPAIGN_NOT_OPEN` with none open. */
  export(at: string): Promise<string>;
  /** Renames the open campaign in its folder. `CAMPAIGN_NOT_OPEN` with none open. */
  rename(name: string, at: string): CampaignRecord;
  /** Describes the open campaign in its folder. `CAMPAIGN_NOT_OPEN` with none open. */
  describe(description: string | null, at: string): CampaignRecord;
}

export interface CampaignLibraryServiceDeps<Scope extends CampaignScope = CampaignScope> {
  library: CampaignLibraryRepository;
  folders: CampaignFolders<Scope>;
  slot: SwappableOpenCampaign<Scope>;
  /** Holds and screens of the campaign just opened that name a device the installation no longer treats the same are dropped. */
  devices: { sweepOpenCampaign(): Promise<void> };
  /** Files left by a crash between writing one and linking it, swept from a campaign when it opens. */
  assets: { sweepUnused(): Promise<number> };
  /** Whether a session runs: the library asks, and never reaches into the session controller. */
  session: RuntimeInfo;
  ids: IdGenerator;
  clock: Clock;
  bus: StateBus;
  /** Told why an automatic backup failed; the GM is shown that it did. */
  onBackupFailure?(error: unknown): void;
}

/**
 * The campaign library (ADR-030, API §8): create, list, open and close campaign folders. Every change runs
 * through here, and a refusal changes nothing: neither the library nor a folder nor the open campaign.
 */
export class CampaignLibraryService<Scope extends CampaignScope = CampaignScope> {
  /** The change under way, or the last one: the next change starts when it ends. Reads do not wait for it. */
  private changes: Promise<unknown> = Promise.resolve();

  /** The campaigns whose last automatic backup failed, until one of theirs succeeds. */
  private readonly failedBackups = new Set<CampaignId>();

  constructor(private readonly deps: CampaignLibraryServiceDeps<Scope>) {}

  /** A failure is shown to the GM, never thrown: ending an evening and opening a campaign go on without a backup. */
  private async automaticBackup(
    campaign: { backup(request: BackupRequest): Promise<void> },
    id: CampaignId,
    sessionId: string,
  ): Promise<void> {
    try {
      await campaign.backup({ kind: 'auto', at: this.now, sessionId });
      this.failedBackups.delete(id);
    } catch (error) {
      this.failedBackups.add(id);
      this.deps.onBackupFailure?.(error);
    }
    this.deps.bus.commit();
  }

  /** End session: queued like every change, so the campaign stays open until its backup is made. Nobody waits. */
  backupAfterSession(sessionId: string): void {
    // The campaign that played, read now: a switch queued before this must not get its session's backup.
    const id = this.deps.slot.record()?.id;
    if (!id) return;
    void this.serially(async () => {
      if (this.deps.slot.record()?.id === id)
        return this.automaticBackup(this.deps.slot, id, sessionId);
      this.failedBackups.add(id);
    });
  }

  /** The GM's **Back up now**, of the open campaign, a session running or not. */
  backUpNow(id: string): Promise<void> {
    return this.serially(async () => {
      await this.requireOpen(id);
      await this.deps.slot.backup({ kind: 'manual', at: this.now });
      if (this.failedBackups.delete(id)) this.deps.bus.commit();
    });
  }

  /**
   * The open campaign as one file, a session running or not: its path on disk and the name to offer. Refused while
   * the campaign holds a name another system would not take (ADR-038).
   */
  exportCampaign(id: string): Promise<{ path: string; name: string }> {
    return this.serially(async () => {
      await this.requireOpen(id);
      const { folder, entries } = await this.deps.slot.current().names();
      const broken = brokenNames(folder, entries);
      if (broken.length > 0) {
        // `.` is the campaign's own folder, which the GM knows by its name.
        const paths = broken
          .map((problem) => (problem.path === '.' ? folder : problem.path))
          .join(', ');
        throw new DomainError('CONFLICT', {
          details: [{ code: 'UNPORTABLE_NAMES', params: { paths } }],
        });
      }
      const at = this.now;
      const name = `${campaignFolderName(this.deps.slot.record()!.name)} ${at.slice(0, 10)}.zip`;
      return { path: await this.deps.slot.export(at), name };
    });
  }

  /** A **new** campaign from an export, in a folder of its own under the data folder. It is not opened. */
  importCampaign(bytes: AsyncIterable<Uint8Array>): Promise<CampaignId> {
    return this.serially(async () => {
      this.requireNoSession();
      // Someone else may have made the file: its pack code is not confirmed.
      return (await this.importNow(bytes, false)).id;
    });
  }

  demoTried(): Promise<boolean> {
    return this.deps.folders.demoTried();
  }

  /**
   * **Try the demo campaign**: the shipped export imported with its pack confirmed (it is part of the application),
   * its name numbered when taken, and opened. A failure leaves no campaign behind.
   */
  tryDemo(language: SupportedLocale): Promise<CampaignId> {
    return this.serially(async () => {
      this.requireNoSession();
      const taken = new Set((await this.deps.library.list()).map((row) => nameKey(row.name)));
      const before = this.deps.slot.record()?.id;
      const { id, name, path } = await this.importNow(this.deps.folders.demoExport(language), true);
      try {
        await this.openEntry(id);
        let numbered = name;
        for (let n = 2; taken.has(nameKey(numbered)); n += 1) numbered = `${name} ${n}`;
        if (numbered !== name) await this.renameNow(id, numbered);
        await this.deps.folders.markDemoTried();
      } catch (error) {
        if (this.deps.slot.record()?.id === id) await this.closeNow();
        await this.deps.library.remove(id);
        await this.deps.folders.removeCreated(path);
        // If the one open before cannot be reopened, the failure to report is still the first.
        if (before) await this.openEntry(before).catch(() => undefined);
        this.deps.bus.commit();
        throw error;
      }
      return id;
    });
  }

  private async importNow(bytes: AsyncIterable<Uint8Array>, packConfirmed: boolean) {
    const prepared = await this.deps.folders.prepareImport(bytes, this.deps.ids.next());
    try {
      const { id } = prepared.record;
      const description = cleanCampaignDescription(prepared.record.description);
      const name = cleanCampaignName(prepared.record.name);
      const path = await this.freeFolder(name);
      await prepared.moveTo(path);
      try {
        await this.deps.library.insert({
          id,
          path,
          name,
          description,
          open: false,
          lastOpenedAt: null,
          createdAt: this.now,
          packConfirmed,
          archived: false,
        });
      } catch (error) {
        await this.deps.folders.removeCreated(path);
        throw error;
      }
      this.deps.bus.commit();
      return { id, name, path };
    } finally {
      await prepared.discard();
    }
  }

  /** The folder for this name, numbered when it is taken. */
  private async freeFolder(name: string): Promise<string> {
    const safe = campaignFolderName(name);
    // The name comes from a file: `CON`, or one too long in bytes, is not a folder everywhere.
    const base =
      portableNameProblem(`${safe} 999`) || portableNameProblem(safe) ? 'campaign' : safe;
    for (let number = 1; ; number += 1) {
      const path = this.deps.folders.newFolderPath(number === 1 ? base : `${base} ${number}`);
      if (!(await this.deps.folders.exists(path))) return path;
    }
  }

  /** The backups of the open campaign, or of one whose folder is lost. Queued, so a backup under way is in the list. */
  backups(id: string): Promise<ListedBackup[]> {
    return this.serially(async () => {
      const open = this.deps.slot.record()?.id === id;
      if (!open) {
        const row = await this.deps.library.findById(id);
        if (!row || (await this.availability(row)) !== 'MISSING') await this.requireOpen(id);
      }
      // A lost campaign has no session records to name.
      const records = open ? await this.deps.slot.current().sessions.list() : [];
      return (await this.deps.folders.listBackups(id)).map(({ sessionId, ...backup }) => {
        const index = records.findIndex((record) => record.id === sessionId);
        const found = records[index];
        return {
          ...backup,
          session: found
            ? { number: index + 1, title: found.title, startedAt: found.startedAt }
            : null,
        };
      });
    });
  }

  /** The backups of campaigns the library no longer has. */
  orphanBackups(): Promise<OrphanBackups[]> {
    return this.serially(async () => {
      const known = new Set((await this.deps.library.list()).map((row) => row.id));
      const orphans = (await this.deps.folders.backedUp()).filter(({ id }) => !known.has(id));
      return Promise.all(
        orphans.map(async (orphan) => ({
          ...orphan,
          backups: (await this.deps.folders.listBackups(orphan.id)).map(
            ({ file, kind, createdAt, size }) => ({ file, kind, createdAt, size, session: null }),
          ),
        })),
      );
    });
  }

  /** A manual one of the open campaign, or any of a campaign the library no longer has. */
  deleteBackup(id: string, file: string): Promise<void> {
    return this.serially(async () => {
      const orphan =
        !(await this.deps.library.findById(id)) &&
        (await this.deps.folders.listBackups(id)).length > 0;
      if (!orphan) await this.requireOpen(id);
      await this.deps.folders.deleteBackup(id, file, orphan);
    });
  }

  /**
   * Builds a lost or removed campaign again from a backup, with its id, in an empty folder the GM chose. The
   * library entry then points there; a removed campaign is added back, its pack code not confirmed.
   */
  rebuild(id: string, file: string, path: unknown): Promise<void> {
    return this.serially(async () => {
      this.requireNoSession();
      const row = await this.deps.library.findById(id);
      if (row?.archived) throw new DomainError('CAMPAIGN_ARCHIVED');
      // A campaign whose folder is still there is restored in place: this must never make a second one.
      if (
        row &&
        (this.deps.slot.record()?.id === id || (await this.availability(row)) !== 'MISSING')
      )
        throw new DomainError('CONFLICT', { details: [{ code: 'CAMPAIGN_NOT_LOST' }] });
      const folder = this.deps.folders.normalize(cleanFolderPath(path));
      const twin = (await this.deps.library.list()).find(
        (other) => other.id !== id && other.path === folder,
      );
      if (twin) throw alreadyInLibrary(twin);

      const prepared = await this.deps.folders.prepareRebuild(id, file, folder);
      try {
        await prepared.apply();
      } finally {
        await prepared.discard();
      }
      const { record } = await this.readCampaignFolder(folder);
      const { name, description } = record;
      if (row) await this.deps.library.relocate(id, folder, name, description);
      else
        await this.deps.library.insert({
          id,
          path: folder,
          name,
          description,
          open: false,
          lastOpenedAt: null,
          createdAt: this.now,
          packConfirmed: false, // code out of an archive is never trusted by itself (ADR-038)
          archived: false,
        });
      this.deps.bus.commit();
    });
  }

  private async availability(row: CampaignLibraryRow): Promise<CampaignAvailability> {
    return availabilityOf(row, await this.deps.folders.inspect(row.path));
  }

  /**
   * Puts the open campaign back as a backup has it, same folder and id: check the backup, back up what it
   * replaces, close, replace, reopen. A failure up to the replacement leaves the folder as it was, and open.
   */
  restore(id: string, file: string): Promise<void> {
    return this.serially(async () => {
      this.requireNoSession();
      await this.requireOpen(id);
      const row = await this.deps.library.findById(id);
      if (!row) throw new DomainError('CAMPAIGN_NOT_FOUND');
      const prepared = await this.deps.folders.prepareRestore(id, file, row.path);
      try {
        await this.deps.slot.backup({ kind: 'manual', at: this.now });
        this.deps.slot.swap(null);
        try {
          await prepared.apply();
        } finally {
          await this.openEntry(id).catch(async (error: unknown) => {
            await this.deps.library.markClosed();
            this.deps.bus.commit();
            throw error;
          });
        }
      } finally {
        await prepared.discard();
      }
    });
  }

  backupFailed(id: CampaignId): boolean {
    return this.failedBackups.has(id);
  }

  /** Resolves once the changes and backups under way are done. */
  async settled(): Promise<void> {
    await this.changes;
  }

  /** Runs between changes, never during one: Start session must not land in the middle of a restore. */
  between<T>(work: () => Promise<T>): Promise<T> {
    return this.serially(work);
  }

  /** Changes run one at a time, in the order they came; a refused one does not stop the next. */
  private serially<T>(change: () => Promise<T>): Promise<T> {
    const result = this.changes.then(change);
    this.changes = result.catch(() => undefined);
    return result;
  }

  /** The open campaign cannot change while a session runs (ADR-030): switching, closing, adding and the rest are refused. */
  private requireNoSession(): void {
    if (this.deps.session.mode() === 'SESSION') throw new DomainError('SESSION_RUNNING');
  }

  private get now(): string {
    return this.deps.clock.now().toISOString();
  }

  async list(): Promise<CampaignLibraryEntry[]> {
    const rows = await this.deps.library.list();
    return Promise.all(
      rows.map(async (row) => entryOf(row, await this.deps.folders.inspect(row.path))),
    );
  }

  /**
   * An existing campaign folder from anywhere on disk, added to the library; it is not opened. A folder that is
   * not a campaign, one written by a newer InnBoard, and a copy of a campaign the library already has (a backup is
   * not a second campaign) are refused, and a refusal changes nothing.
   */
  addFolder(path: unknown): Promise<CampaignLibraryEntry> {
    return this.serially(() => this.addFolderNow(path));
  }

  private async addFolderNow(path: unknown): Promise<CampaignLibraryEntry> {
    this.requireNoSession();
    const found = await this.readCampaignFolder(this.deps.folders.normalize(cleanFolderPath(path)));
    if (found.version === 'TOO_NEW') {
      throw new DomainError('CAMPAIGN_UNAVAILABLE', { details: [{ code: 'TOO_NEW' }] });
    }
    const rows = await this.deps.library.list();
    const twin = rows.find((row) => row.id === found.record.id || row.path === found.path);
    if (twin) throw alreadyInLibrary(twin);
    const row: CampaignLibraryRow = {
      id: found.record.id,
      path: found.path,
      name: found.record.name,
      description: found.record.description,
      open: false,
      lastOpenedAt: null,
      createdAt: this.now,
      packConfirmed: found.inspection.packConfirmedHere,
      archived: false,
    };
    await this.deps.library.insert(row);
    this.deps.bus.commit();
    return entryOf(row, found.inspection);
  }

  /** Points an entry at the folder its campaign moved to. Only that campaign's own folder is accepted. */
  locate(id: string, path: unknown): Promise<void> {
    return this.serially(() => this.locateNow(id, path));
  }

  private async locateNow(id: string, path: unknown): Promise<void> {
    this.requireNoSession();
    const row = await this.deps.library.findById(id);
    if (!row) throw new DomainError('CAMPAIGN_NOT_FOUND');
    if (row.archived) throw new DomainError('CAMPAIGN_ARCHIVED');
    const found = await this.readCampaignFolder(this.deps.folders.normalize(cleanFolderPath(path)));
    if (found.record.id !== row.id) {
      throw new DomainError('CAMPAIGN_FOLDER_INVALID', {
        details: [{ code: 'NOT_THIS_CAMPAIGN' }],
      });
    }
    if (this.deps.slot.record()?.id === id) {
      throw new DomainError('CONFLICT', { details: [{ code: 'CAMPAIGN_IS_OPEN' }] });
    }
    // Another folder may carry other code: the yes given to the old one does not follow (threat P2).
    await this.deps.library.relocate(
      id,
      found.path,
      found.record.name,
      found.record.description,
      found.inspection.packConfirmedHere,
    );
    this.deps.bus.commit();
  }

  /** Removes an entry from the library, closing the campaign first if it is the open one. No file is deleted. */
  forget(id: string): Promise<void> {
    return this.serially(() => this.forgetNow(id));
  }

  private async forgetNow(id: string): Promise<void> {
    this.requireNoSession();
    const row = await this.deps.library.findById(id);
    if (!row) throw new DomainError('CAMPAIGN_NOT_FOUND');
    if (this.deps.slot.record()?.id === id) await this.closeNow();
    await this.deps.library.remove(id);
    this.deps.bus.commit();
  }

  /**
   * The GM allows a campaign's pack code to run here. If that campaign is open it is reopened so the pack loads
   * now; the lock on the library during a session keeps this from changing a running table.
   */
  confirmPack(id: string): Promise<void> {
    return this.serially(async () => {
      this.requireNoSession();
      const row = await this.deps.library.findById(id);
      if (!row) throw new DomainError('CAMPAIGN_NOT_FOUND');
      if (row.archived) throw new DomainError('CAMPAIGN_ARCHIVED');
      await this.deps.library.confirmPack(id);
      if (this.deps.slot.record()?.id === id) {
        await this.closeNow();
        await this.openEntry(id);
      }
    });
  }

  /** Renames the open campaign: in its folder, which is the truth, and in the library. */
  rename(id: string, name: unknown): Promise<void> {
    return this.serially(() => this.renameNow(id, name));
  }

  private async renameNow(id: string, name: unknown): Promise<void> {
    const row = await this.deps.library.findById(id);
    if (!row) throw new DomainError('CAMPAIGN_NOT_FOUND');
    if (row.archived) throw new DomainError('CAMPAIGN_ARCHIVED');
    const before = this.deps.slot.record();
    if (before?.id !== id) throw new DomainError('CAMPAIGN_NOT_OPEN');
    const clean = cleanCampaignName(name);
    this.deps.slot.rename(clean, this.now);
    try {
      await this.deps.library.rename(id, clean);
    } catch (error) {
      this.deps.slot.rename(before.name, before.updatedAt);
      throw error;
    }
    this.deps.bus.commit();
  }

  /** Describes the open campaign: in its folder, which is the truth, and in the library. Blank or `null` clears it. */
  describe(id: string, description: unknown): Promise<void> {
    return this.serially(() => this.describeNow(id, description));
  }

  private async describeNow(id: string, description: unknown): Promise<void> {
    const row = await this.deps.library.findById(id);
    if (!row) throw new DomainError('CAMPAIGN_NOT_FOUND');
    const before = this.deps.slot.record();
    if (before?.id !== id) throw new DomainError('CAMPAIGN_NOT_OPEN');
    const clean = cleanCampaignDescription(description);
    this.deps.slot.describe(clean, this.now);
    try {
      await this.deps.library.describe(id, clean);
    } catch (error) {
      this.deps.slot.describe(before.description, before.updatedAt);
      throw error;
    }
    this.deps.bus.commit();
  }

  /** Puts a campaign away. The open one must be closed first. Idempotent; works on an unavailable campaign. */
  archive(id: string): Promise<void> {
    return this.serially(() => this.setArchivedNow(id, true));
  }

  /** Brings an archived campaign back to the list exactly as it was. Idempotent. */
  unarchive(id: string): Promise<void> {
    return this.serially(() => this.setArchivedNow(id, false));
  }

  private async setArchivedNow(id: string, archived: boolean): Promise<void> {
    this.requireNoSession();
    const row = await this.deps.library.findById(id);
    if (!row) throw new DomainError('CAMPAIGN_NOT_FOUND');
    if (archived && this.deps.slot.record()?.id === id) throw new DomainError('CAMPAIGN_IS_OPEN');
    if (row.archived === archived) return;
    await this.deps.library.setArchived(id, archived);
    this.deps.bus.commit();
  }

  /** A folder the GM named, which must be a campaign: or the reason it is not. */
  private async readCampaignFolder(path: string) {
    const inspection = await this.deps.folders.inspect(path);
    if (inspection.state !== 'CAMPAIGN') {
      throw new DomainError('CAMPAIGN_FOLDER_INVALID', { details: [{ code: inspection.state }] });
    }
    return { path, inspection, record: inspection.record, version: inspection.version };
  }

  /** A new campaign folder under the data folder, added to the library. It is not opened. */
  create(name: unknown): Promise<CampaignLibraryEntry> {
    return this.serially(() => this.createNow(name));
  }

  private async createNow(name: unknown): Promise<CampaignLibraryEntry> {
    this.requireNoSession();
    const clean = cleanCampaignName(name);
    // The name becomes the folder's (ADR-038).
    assertPortableName(clean);
    const path = this.deps.folders.newFolderPath(campaignFolderName(clean));
    if (await this.deps.folders.exists(path)) {
      throw new DomainError('CAMPAIGN_FOLDER_INVALID', { details: [{ code: 'FOLDER_EXISTS' }] });
    }
    const now = this.now;
    const record: CampaignRecord = {
      id: this.deps.ids.next(),
      name: clean,
      description: null,
      createdAt: now,
      updatedAt: now,
    };
    await this.deps.folders.create(path, record);
    const row: CampaignLibraryRow = {
      id: record.id,
      path,
      name: clean,
      description: null,
      open: false,
      lastOpenedAt: null,
      createdAt: now,
      packConfirmed: true, // made here: nothing foreign to confirm
      archived: false,
    };
    try {
      await this.deps.library.insert(row);
    } catch (error) {
      await this.deps.folders.removeCreated(path);
      throw error;
    }
    this.deps.bus.commit();
    return { ...row, availability: 'AVAILABLE', hasPack: false };
  }

  /** Opens a library campaign, closing the one open before. Opening the open one changes nothing. */
  open(id: string): Promise<void> {
    return this.serially(async () => {
      this.requireNoSession();
      return this.openEntry(id);
    });
  }

  /** Every open, a switch or a start-up, sweeps the campaign's holds and screens (DOMAIN_MODEL §19.3, §21.2a). */
  private async openEntry(id: string): Promise<void> {
    const row = await this.deps.library.findById(id);
    if (!row) throw new DomainError('CAMPAIGN_NOT_FOUND');
    if (this.deps.slot.record()?.id === id) return;
    // Start-up lands here too: an archived entry is never reopened.
    if (row.archived) throw new DomainError('CAMPAIGN_ARCHIVED');
    const availability = availabilityOf(row, await this.deps.folders.inspect(row.path));
    if (availability !== 'AVAILABLE') {
      throw new DomainError('CAMPAIGN_UNAVAILABLE', { details: [{ code: availability }] });
    }
    // Opened and recorded before the swap: if the folder cannot be opened or the library cannot be written, the
    // campaign open before stays open.
    const opened = await this.deps.folders.open(row.path, row.packConfirmed, this.now);
    try {
      // An evening a crash left open ends at its last sign of life, before a session can start (DOMAIN_MODEL §6).
      const crashed = await opened.scope.sessions.closeStale();
      if (crashed) await this.automaticBackup(opened, id, crashed);
      await dropOrphanMarks(opened.scope);
      await this.deps.library.markOpen(id, this.now, opened.record.name, opened.record.description);
    } catch (error) {
      opened.close();
      throw error;
    }
    this.deps.slot.swap(opened);
    await this.deps.devices.sweepOpenCampaign();
    await this.deps.assets.sweepUnused();
    this.deps.bus.commit();
  }

  /** No campaign open. Idempotent. */
  close(): Promise<void> {
    return this.serially(() => this.closeNow());
  }

  private async closeNow(): Promise<void> {
    this.requireNoSession();
    const wasOpen = this.deps.slot.record() !== null;
    this.deps.slot.swap(null);
    await this.deps.library.markClosed();
    if (!wasOpen) return;
    this.deps.bus.commit();
  }

  /**
   * At start-up: reopens the campaign that was open when the application last quit. With none, or one that
   * cannot be opened, no campaign is open and the library forgets that it was; the error is returned for the log.
   */
  async reopenLast(): Promise<{ reopened: CampaignId | null; failure: unknown }> {
    const last = await this.deps.library.findOpen();
    if (!last) return { reopened: null, failure: null };
    try {
      await this.serially(() => this.openEntry(last.id));
      return { reopened: last.id, failure: null };
    } catch (failure) {
      // The holds named that campaign's characters: with nothing open they hold nothing.
      await this.deps.library.markClosed();
      return { reopened: null, failure };
    }
  }

  /**
   * The gate of every campaign-scoped route (API §6.5): passes only for the campaign that is open. A library
   * campaign that is not open is `CAMPAIGN_NOT_OPEN`, one the library does not know is `CAMPAIGN_NOT_FOUND`. It says
   * nothing else, so it can run before anyone's rights are looked at.
   */
  async requireOpen(id: string): Promise<void> {
    if (this.deps.slot.record()?.id === id) return;
    if (!(await this.deps.library.findById(id))) throw new DomainError('CAMPAIGN_NOT_FOUND');
    throw new DomainError('CAMPAIGN_NOT_OPEN');
  }

  /** The open campaign's own row, or `null`. */
  openCampaignRecord(): CampaignRecord | null {
    return this.deps.slot.record();
  }
}

function entryOf(row: CampaignLibraryRow, found: FolderInspection): CampaignLibraryEntry {
  return {
    ...row,
    availability: availabilityOf(row, found),
    hasPack: found.state === 'CAMPAIGN' && found.hasPack,
  };
}

/** What the library shows for an entry, from what reading its folder found. The folder must hold the entry's own id. */
function availabilityOf(row: CampaignLibraryRow, found: FolderInspection): CampaignAvailability {
  if (found.state !== 'CAMPAIGN' || found.record.id !== row.id) return 'MISSING';
  if (found.version === 'TOO_NEW') return 'TOO_NEW';
  if (found.lockedByAnother) return 'LOCKED';
  return 'AVAILABLE';
}

/** `CAMPAIGN_ALREADY_IN_LIBRARY`, naming the entry that has the campaign. */
function alreadyInLibrary(entry: CampaignLibraryRow): DomainError {
  return new DomainError('CAMPAIGN_ALREADY_IN_LIBRARY', {
    details: [{ code: 'ALREADY_IN_LIBRARY', params: { id: entry.id, name: entry.name } }],
  });
}

/** The `campaign` slice: the GM learns the open campaign's id, name and description, a table device only its id. */
export type CampaignView =
  | { id: string; name: string; description: string | null; backupFailed?: true }
  | { id: string }
  | null;

/**
 * Every snapshot carries the open campaign (API §22.6), so a page knows which campaign it shows. A table device
 * gets its id only, never the name, which can spoil like a map's. A waiting device sees nothing of the game.
 */
export function campaignModule(deps: {
  slot: { record(): CampaignRecord | null };
  backupFailed(id: CampaignId): boolean;
}): StateModule<CampaignRecord | null, CampaignView | undefined> {
  return {
    id: 'campaign',
    async load() {
      return deps.slot.record();
    },
    filter(state, viewer: Viewer) {
      switch (viewer.kind) {
        case 'GM':
          return state
            ? {
                id: state.id,
                name: state.name,
                description: state.description,
                ...(deps.backupFailed(state.id) ? { backupFailed: true as const } : {}),
              }
            : null;
        case 'DEVICE':
          return state ? { id: state.id } : null;
        case 'WAITING':
          return undefined;
      }
    },
  };
}
