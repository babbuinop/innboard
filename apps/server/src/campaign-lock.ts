import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DomainError } from '@innboard/domain';

/** The lock file an open campaign holds in its folder (ADR-030). */
export const CAMPAIGN_LOCK = 'campaign.lock';

/** Who holds a lock: the process, and the installation that process runs. */
interface LockHolder {
  pid: number;
  installationId: string;
}

/** This installation's id, kept in its data folder so that a lock says whose it is across restarts. */
export function readOrCreateInstallationId(dataDir: string): string {
  const file = join(dataDir, 'installation-id');
  try {
    const existing = readFileSync(file, 'utf8').trim();
    if (existing.length > 0) return existing;
  } catch {
    /* not there yet */
  }
  const created = randomUUID();
  writeFileSync(file, `${created}\n`);
  return created;
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // The process exists but is not ours to signal: it is alive.
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

function readHolder(folder: string): LockHolder | null {
  try {
    const parsed = JSON.parse(
      readFileSync(join(folder, CAMPAIGN_LOCK), 'utf8'),
    ) as Partial<LockHolder>;
    if (
      Number.isInteger(parsed.pid) &&
      (parsed.pid as number) > 0 &&
      typeof parsed.installationId === 'string'
    ) {
      return { pid: parsed.pid as number, installationId: parsed.installationId };
    }
  } catch {
    /* missing or half written */
  }
  return null;
}

/**
 * The campaign locks of one running InnBoard (API §8). A folder is held by a lock file with the holder's process id
 * and installation id: a second running InnBoard is refused; a lock whose process is gone, or that nobody can
 * read (a crash while writing it), is taken over; and the lock is let go on close, on opening another campaign and
 * on quit.
 */
export class CampaignLocks {
  constructor(
    private readonly installationId: string,
    private readonly pid = process.pid,
  ) {}

  private isOurs(holder: LockHolder): boolean {
    // Same installation, any pid: a pid is reused after a crash or reboot, so it cannot tell a live InnBoard from a stale lock.
    return holder.installationId === this.installationId;
  }

  /** Whether another running InnBoard holds this folder. A lock of ours, a stale one or none does not count. */
  heldByAnother(folder: string): boolean {
    const holder = readHolder(folder);
    return holder !== null && !this.isOurs(holder) && isAlive(holder.pid);
  }

  /** Takes the lock, or throws `CAMPAIGN_UNAVAILABLE` `LOCKED` and changes nothing. */
  acquire(folder: string): void {
    const file = join(folder, CAMPAIGN_LOCK);
    const mine = JSON.stringify({ pid: this.pid, installationId: this.installationId });
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        // `wx`: only if nobody holds it, so two InnBoard never both believe they took it.
        writeFileSync(file, mine, { flag: 'wx' });
        return;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
        if (this.heldByAnother(folder)) {
          throw new DomainError('CAMPAIGN_UNAVAILABLE', { details: [{ code: 'LOCKED' }] });
        }
        try {
          unlinkSync(file);
        } catch (unlinkError) {
          // Gone in between (the other holder released it): try the `wx` again.
          if ((unlinkError as NodeJS.ErrnoException).code !== 'ENOENT') throw unlinkError;
        }
      }
    }
    throw new DomainError('CAMPAIGN_UNAVAILABLE', { details: [{ code: 'LOCKED' }] });
  }

  /** Lets go of a lock this installation holds. A lock that is someone else's is left alone. */
  release(folder: string): void {
    const holder = readHolder(folder);
    // Not our process: a lock another live instance holds must stay; a stale one is taken over by acquire anyway.
    if (holder && !(this.isOurs(holder) && holder.pid === this.pid)) return;
    if (!existsSync(join(folder, CAMPAIGN_LOCK))) return;
    try {
      unlinkSync(join(folder, CAMPAIGN_LOCK));
    } catch {
      /* already gone */
    }
  }
}
