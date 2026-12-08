import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as Fs from 'node:fs';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// `vanish` makes the next unlink find the file already gone, as when the other holder releases it in between.
const hooks = vi.hoisted(() => ({ vanish: false }));
vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof Fs>();
  return {
    ...actual,
    unlinkSync: (path: string) => {
      if (hooks.vanish) {
        hooks.vanish = false;
        actual.unlinkSync(path);
        throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
      }
      actual.unlinkSync(path);
    },
  };
});

const { CAMPAIGN_LOCK, CampaignLocks } = await import('../../src/campaign-lock.js');

/* The lock file of one campaign folder (ADR-030, API §8), against a real folder. */

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
function folderWithLock(content: object | string): string {
  const dir = mkdtempSync(join(tmpdir(), 'pr-lock-'));
  dirs.push(dir);
  writeFileSync(
    join(dir, CAMPAIGN_LOCK),
    typeof content === 'string' ? content : JSON.stringify(content),
  );
  return dir;
}
const holderOf = (folder: string) => JSON.parse(readFileSync(join(folder, CAMPAIGN_LOCK), 'utf8'));
// Our parent process is alive and is not us: a pid a reboot could have handed to something unrelated.
const LIVE_OTHER_PID = process.ppid;

describe('a campaign lock', () => {
  it('is taken over when it names our installation, even if its pid is now a live, different process', () => {
    const folder = folderWithLock({ pid: LIVE_OTHER_PID, installationId: 'mine' });
    const locks = new CampaignLocks('mine');
    expect(locks.heldByAnother(folder)).toBe(false);
    locks.acquire(folder);
    expect(holderOf(folder).pid).toBe(process.pid);
  });

  it('still refuses when another installation holds it with a live process', () => {
    const folder = folderWithLock({ pid: LIVE_OTHER_PID, installationId: 'theirs' });
    const locks = new CampaignLocks('mine');
    expect(locks.heldByAnother(folder)).toBe(true);
    expect(() => locks.acquire(folder)).toThrow();
    expect(holderOf(folder).installationId).toBe('theirs');
  });

  it('does not release a lock that a live process of the same installation holds', () => {
    const folder = folderWithLock({ pid: LIVE_OTHER_PID, installationId: 'mine' });
    new CampaignLocks('mine').release(folder);
    expect(holderOf(folder).pid).toBe(LIVE_OTHER_PID);
  });

  it('is taken over when nobody can read it', () => {
    const folder = folderWithLock('{half');
    new CampaignLocks('mine').acquire(folder);
    expect(holderOf(folder).installationId).toBe('mine');
  });

  it('retries the takeover when the file vanishes before it is removed', () => {
    const folder = folderWithLock({ pid: 2 ** 22 + 1, installationId: 'theirs' });
    hooks.vanish = true;
    new CampaignLocks('mine').acquire(folder);
    expect(holderOf(folder).installationId).toBe('mine');
    expect(existsSync(join(folder, CAMPAIGN_LOCK))).toBe(true);
  });
});
