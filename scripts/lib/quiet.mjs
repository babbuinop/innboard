// Runs commands with their whole output in a log file and prints only the verdict (ADR-029).
// Zero dependencies on purpose (ADR-022).
import { spawnSync } from 'node:child_process';
import { closeSync, mkdirSync, openSync, readFileSync, writeFileSync, writeSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

export const repoRoot = fileURLToPath(new URL('../../', import.meta.url));

const MAX_LINES = 40;
const FAILURE = /(\bFAIL\b|\bERROR\b|error TS\d+|✗|×|✖|\bError:|AssertionError|ELIFECYCLE)/;

/** Workflow output is plain text (ADR-040): the test tools' marks become words, other pictographs go. */
export function plain(text) {
  // A mark counts only where a tool puts it, at the start of a line (after turbo's prefix): "a × b" is a test name.
  return text
    .replace(/\x1b\[[0-9;]*m/g, '') // colours would hide a mark from the start of its line
    .replace(/^((?:\S+:\S+:)?\s*)[✓✔](?=\s)/gm, '$1ok')
    .replace(/^((?:\S+:\S+:)?\s*)[×✗✘✖](?=\s)/gm, '$1FAIL')
    .replace(/\p{Extended_Pictographic}\uFE0F?/gu, '');
}

/** The lines worth reading after a failure: the ones that look like failures, else the end of the log. */
export function failureExcerpt(text, max = MAX_LINES) {
  const lines = text.split('\n').filter((line) => line.trim() !== '');
  const hits = lines.filter((line) => FAILURE.test(line));
  return hits.length > 0 ? hits.slice(0, max) : lines.slice(-max);
}

/** A pnpm command that works whether `pnpm` is on the PATH or only reachable through corepack. */
export function pnpm(...args) {
  const execPath = process.env.npm_execpath;
  if (execPath && /pnpm/.test(execPath))
    return { cmd: process.execPath, args: [execPath, ...args] };
  return { cmd: 'pnpm', args };
}

/**
 * Runs the steps in order, stopping at the first failure. The whole output goes to `.logs/<name>.log`
 * inside `cwd` (one log per worktree, so parallel worktrees never overwrite each other).
 * Prints one line on success; on failure prints the failing lines and the log path.
 */
export function runSteps(name, steps, { cwd = repoRoot } = {}) {
  const dir = join(cwd, '.logs');
  mkdirSync(dir, { recursive: true });
  const logPath = join(dir, `${name}.log`);
  const fd = openSync(logPath, 'w');
  const started = Date.now();
  let failed = null;
  try {
    for (const step of steps) {
      writeSync(fd, `\n$ ${[step.cmd, ...step.args].join(' ')}\n`);
      const result = spawnSync(step.cmd, step.args, {
        cwd,
        stdio: ['ignore', fd, fd],
        env: { ...process.env, ...step.env },
      });
      if (result.status !== 0) {
        failed = step;
        break;
      }
    }
  } finally {
    closeSync(fd);
  }
  writeFileSync(logPath, plain(readFileSync(logPath, 'utf8')));
  const seconds = Math.round((Date.now() - started) / 1000);
  if (failed === null) {
    console.log(`${name}: PASS (${seconds}s)`);
    return { ok: true, seconds };
  }
  console.log(`${name}: FAIL at "${failed.label}" (${seconds}s)`);
  for (const line of failureExcerpt(readFileSync(logPath, 'utf8'))) console.log(line);
  console.log(`full log: ${relative(cwd, logPath)}`);
  return { ok: false, seconds };
}
