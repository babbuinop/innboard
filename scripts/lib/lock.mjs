// One heavy test run at a time on the machine (ADR-035): `check`, `check:full`, `e2e:ticket`, `e2e:release` and
// `release` take this lock; single-file vitest and `pnpm --filter … test` never do. Every worktree shares it,
// because it lives in the main checkout's `.logs/` (found through git's common dir). Zero dependencies (ADR-022).
import { execFileSync } from 'node:child_process';
import {
  closeSync,
  linkSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  writeSync,
} from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { repoRoot } from './quiet.mjs';

const POLL_MS = 2000;
const NOTICE_MS = 30_000;
/** A lock still unreadable after this long was left half-written by a run that died while creating it. */
const STALE_UNREADABLE_MS = 10_000;

/** `<main checkout>/.logs/heavy-run.lock`, the same file from every worktree. */
export function defaultLockPath(cwd = repoRoot) {
  const common = execFileSync('git', ['rev-parse', '--git-common-dir'], {
    cwd,
    encoding: 'utf8',
  }).trim();
  const gitDir = isAbsolute(common) ? common : resolve(cwd, common);
  return join(dirname(gitDir), '.logs', 'heavy-run.lock');
}

function sleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/** Whether a process with this PID exists (EPERM: it exists but belongs to someone else). */
function alive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}

function readHolder(lockPath) {
  try {
    const text = readFileSync(lockPath, 'utf8');
    return { text, holder: JSON.parse(text) };
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    return { text: null, holder: null }; // being written by its creator, or left half-written
  }
}

function readable(text) {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

function ageMs(lockPath) {
  try {
    return Date.now() - statSync(lockPath).mtimeMs;
  } catch {
    return 0;
  }
}

/**
 * Removes a stale lock without ever removing a fresh one: the file is first renamed aside (atomic), and if
 * what was moved is not the lock judged stale (another run took it over meanwhile), it is put back.
 */
function takeOver(lockPath, staleText) {
  const aside = `${lockPath}.${process.pid}.stale`;
  try {
    renameSync(lockPath, aside);
  } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }
  let moved = null;
  try {
    moved = readFileSync(aside, 'utf8');
  } catch {
    // gone or unreadable: nothing worth putting back
  }
  // `staleText` is null when the stale lock was unreadable: then anything readable that was moved is fresh.
  const fresh = staleText === null ? moved !== null && readable(moved) : moved !== staleText;
  if (moved !== null && fresh) {
    try {
      linkSync(aside, lockPath); // fails if yet another run already created a lock: then that one stands
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
  }
  unlinkSync(aside);
}

function tryCreate(lockPath, record) {
  let fd;
  try {
    fd = openSync(lockPath, 'wx');
  } catch (error) {
    if (error.code === 'EEXIST') return false;
    throw error;
  }
  try {
    writeSync(fd, `${JSON.stringify(record)}\n`);
  } finally {
    closeSync(fd);
  }
  return true;
}

const clock = (iso) => new Date(iso).toTimeString().slice(0, 8);

/**
 * Takes the lock, waiting while a live process holds it and printing who it waits for every `noticeMs`.
 * A lock whose PID is dead is taken over. Synchronous, like the scripts that use it.
 */
export function acquireLock(
  script,
  {
    lockPath = defaultLockPath(),
    worktree = repoRoot.replace(/\/$/, ''),
    pollMs = POLL_MS,
    noticeMs = NOTICE_MS,
    timeoutMs = Infinity,
    staleUnreadableMs = STALE_UNREADABLE_MS,
    log = (line) => console.log(line),
  } = {},
) {
  mkdirSync(dirname(lockPath), { recursive: true });
  const started = Date.now();
  let lastNotice = -Infinity;
  for (;;) {
    const record = { pid: process.pid, script, worktree, startedAt: new Date().toISOString() };
    if (tryCreate(lockPath, record)) return lockPath;
    const found = readHolder(lockPath);
    if (found === null) continue; // released between the two calls
    const stale = found.holder ? !alive(found.holder.pid) : ageMs(lockPath) >= staleUnreadableMs;
    if (stale) {
      takeOver(lockPath, found.text);
      continue;
    }
    if (Date.now() - started >= timeoutMs) {
      const who = found.holder;
      throw new Error(
        `lock: gave up after ${timeoutMs} ms; ${lockPath} is held by ${
          who ? `PID ${who.pid} (${who.script} in ${who.worktree})` : 'an unreadable lock'
        }`,
      );
    }
    if (Date.now() - lastNotice >= noticeMs) {
      if (found.holder) {
        const { script: theirs, worktree: where, startedAt } = found.holder;
        log(`waiting for ${theirs} in ${where} (since ${clock(startedAt)})`);
      } else log(`waiting for an unreadable lock at ${lockPath} (taken over once it is old)`);
      lastNotice = Date.now();
    }
    sleep(pollMs);
  }
}

/** Removes the lock if this process holds it; someone else's lock is left alone. */
export function releaseLock(lockPath) {
  if (readHolder(lockPath)?.holder?.pid !== process.pid) return;
  try {
    unlinkSync(lockPath);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

const SIGNALS = { SIGINT: 130, SIGTERM: 143, SIGHUP: 129 };

/**
 * Runs `fn` under the lock, releasing it on success, on failure, and on Ctrl-C. Call it once per process.
 * Ctrl-C reaches the whole terminal group: it kills the running step, `runSteps` stops there as a failure,
 * and `finally` releases the lock. The scripts are synchronous, so the signal listeners run only once `fn`
 * has returned; they exist so that Node does not die on the spot (leaving the lock), and exit with the
 * signal's code. A signal sent to Node alone (not its group) is acted on only when the run ends.
 */
export function withHeavyLock(script, fn, options = {}) {
  const lockPath = acquireLock(script, options);
  for (const [signal, code] of Object.entries(SIGNALS))
    process.on(signal, () => {
      releaseLock(lockPath);
      process.exit(code);
    });
  process.on('exit', () => releaseLock(lockPath));
  try {
    return fn();
  } finally {
    releaseLock(lockPath);
  }
}
