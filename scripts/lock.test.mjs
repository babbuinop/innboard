import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { acquireLock, releaseLock } from './lib/lock.mjs';

const LOCK_MODULE = new URL('./lib/lock.mjs', import.meta.url).href; // an import needs a URL: Windows rejects D:\ paths
const dir = mkdtempSync(join(tmpdir(), 'innboard-lock-'));
after(() => rmSync(dir, { recursive: true, force: true }));
let n = 0;
const freshLock = () => join(dir, `heavy-${(n += 1)}.lock`);

/** A separate Node process that takes the lock, runs `body` (JS source) under it, and prints events with times. */
function holder(lockPath, script, body, { detached = false } = {}) {
  const source = `
    import { withHeavyLock } from ${JSON.stringify(LOCK_MODULE)};
    import { spawnSync } from 'node:child_process';
    withHeavyLock(${JSON.stringify(script)}, () => {
      console.log('acquired ' + Date.now());
      ${body}
      console.log('done ' + Date.now());
      return { ok: true };
    }, { lockPath: ${JSON.stringify(lockPath)}, worktree: ${JSON.stringify(script + '-wt')}, pollMs: 50, noticeMs: 100 });
  `;
  const child = spawn(process.execPath, ['--input-type=module', '-e', source], {
    stdio: ['ignore', 'pipe', 'pipe'],
    detached,
  });
  let out = '';
  child.stdout.on('data', (chunk) => (out += chunk));
  child.stderr.on('data', (chunk) => (out += chunk));
  const exited = new Promise((resolve) =>
    child.on('exit', (code, signal) => resolve({ code, signal, out })),
  );
  return { child, exited, output: () => out };
}

const waitFor = async (predicate, what, ms = 5000) => {
  const end = Date.now() + ms;
  while (!predicate()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
};
const time = (out, event) => Number(new RegExp(`${event} (\\d+)`).exec(out)?.[1]);

test('a second run waits while the holder lives, says who it waits for, then runs', async () => {
  const lockPath = freshLock();
  const first = holder(
    lockPath,
    'check',
    "spawnSync(process.execPath, ['-e', 'setTimeout(() => {}, 1000)']);",
  );
  await waitFor(() => first.output().includes('acquired'), 'the first run to take the lock');
  const second = holder(lockPath, 'e2e:ticket', '');
  const [a, b] = await Promise.all([first.exited, second.exited]);
  assert.equal(a.code, 0, a.out);
  assert.equal(b.code, 0, b.out);
  assert.ok(
    time(a.out, 'done') - time(a.out, 'acquired') >= 900,
    `the holder did not hold: ${a.out}`,
  );
  assert.match(b.out, /waiting for check in check-wt \(since \d\d:\d\d:\d\d\)/);
  assert.ok(
    time(b.out, 'acquired') >= time(a.out, 'done'),
    'the second run started before the first ended',
  );
});

test('a stale lock (its PID is dead) is taken over', () => {
  const lockPath = freshLock();
  const dead = spawnSync(process.execPath, ['-e', '']).pid; // exited and reaped: nobody has this PID
  writeFileSync(
    lockPath,
    JSON.stringify({
      pid: dead,
      script: 'check',
      worktree: 'gone',
      startedAt: new Date().toISOString(),
    }),
  );
  acquireLock('check', {
    lockPath,
    worktree: 'here',
    pollMs: 20,
    noticeMs: 1000,
    timeoutMs: 1500,
    log: () => {},
  });
  const held = JSON.parse(readFileSync(lockPath, 'utf8'));
  assert.equal(held.pid, process.pid, 'the lock should now be ours');
  assert.equal(held.worktree, 'here');
  releaseLock(lockPath);
  assert.ok(!existsSync(lockPath));
});

test('the lock records the PID, the script, the worktree and the start time', () => {
  const lockPath = freshLock();
  acquireLock('check:full', { lockPath, worktree: '/wt/t01', log: () => {} });
  const held = JSON.parse(readFileSync(lockPath, 'utf8'));
  assert.deepEqual(Object.keys(held).sort(), ['pid', 'script', 'startedAt', 'worktree']);
  assert.equal(held.script, 'check:full');
  assert.ok(!Number.isNaN(Date.parse(held.startedAt)));
  releaseLock(lockPath);
});

test('releaseLock never removes a lock someone else holds', () => {
  const lockPath = freshLock();
  writeFileSync(
    lockPath,
    JSON.stringify({ pid: process.ppid, script: 'x', worktree: 'y', startedAt: '' }),
  );
  releaseLock(lockPath);
  assert.ok(existsSync(lockPath));
});

test('the lock is released when the run succeeds', async () => {
  const lockPath = freshLock();
  const { code, out } = await holder(lockPath, 'check', '').exited;
  assert.equal(code, 0, out);
  assert.ok(!existsSync(lockPath), 'the lock file is still there');
});

test('the lock is released when the run fails', async () => {
  const lockPath = freshLock();
  const { code } = await holder(lockPath, 'check', "throw new Error('red');").exited;
  assert.notEqual(code, 0);
  assert.ok(!existsSync(lockPath), 'the lock file is still there');
});

test(
  'the lock is released on Ctrl-C',
  { skip: process.platform === 'win32' && 'no process groups' },
  async () => {
    const lockPath = freshLock();
    const run = holder(
      lockPath,
      'check',
      "spawnSync(process.execPath, ['-e', \"console.log('stepping'); setTimeout(() => {}, 5000)\"], { stdio: 'inherit' });",
      { detached: true },
    );
    // Not at "acquired": the signal could arrive before the step exists, and nothing would be interrupted.
    await waitFor(() => run.output().includes('stepping'), 'the step to start');
    process.kill(-run.child.pid, 'SIGINT'); // the whole process group, as the terminal does
    const { out } = await run.exited;
    assert.ok(
      time(out, 'done') - time(out, 'acquired') < 4000,
      `the step was not interrupted: ${out}`,
    );
    assert.ok(!existsSync(lockPath), 'the lock file is still there');
  },
);

test('the start time is when the lock was taken, not when the wait began', async () => {
  const lockPath = freshLock();
  const first = holder(
    lockPath,
    'check',
    "spawnSync(process.execPath, ['-e', 'setTimeout(() => {}, 1000)']);",
  );
  await waitFor(() => first.output().includes('acquired'), 'the first run to take the lock');
  const second = holder(
    lockPath,
    'e2e:ticket',
    `
      const { readFileSync } = process.getBuiltinModule('node:fs');
      console.log('startedAt ' + Date.parse(JSON.parse(readFileSync(${JSON.stringify(lockPath)}, 'utf8')).startedAt));`,
  );
  const [a, b] = await Promise.all([first.exited, second.exited]);
  assert.equal(a.code, 0, a.out);
  assert.equal(b.code, 0, b.out);
  assert.ok(
    time(b.out, 'startedAt') >= time(a.out, 'done') - 5,
    `startedAt is the wait's start: ${b.out}`,
  );
});

test('an unreadable lock is taken over once it is old, and waited for (with a line) while it is new', () => {
  const lockPath = freshLock();
  writeFileSync(lockPath, ''); // its creator died between creating and writing it
  const lines = [];
  assert.throws(
    () =>
      acquireLock('check', {
        lockPath,
        pollMs: 20,
        noticeMs: 0,
        timeoutMs: 200,
        staleUnreadableMs: 60_000,
        log: (l) => lines.push(l),
      }),
    /unreadable/,
  );
  assert.match(lines.join('\n'), /waiting for an unreadable lock/);
  acquireLock('check', {
    lockPath,
    pollMs: 20,
    timeoutMs: 1500,
    staleUnreadableMs: 0,
    log: () => {},
  });
  assert.equal(JSON.parse(readFileSync(lockPath, 'utf8')).pid, process.pid);
  releaseLock(lockPath);
});
