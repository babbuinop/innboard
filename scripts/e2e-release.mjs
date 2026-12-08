// `pnpm e2e:release`: the whole end-to-end suite, three times in a row, stopping at the first red run (ADR-029).
// Only the release ticket runs it (ADR-035); it waits for the machine-wide heavy-run lock like the checks.
// On success it leaves `.logs/e2e-release.json` for `pnpm release`: the commit it proved and whether the tree was clean.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { TURBO_CONCURRENCY } from '../packages/config/test-cpu.mjs';
import { withHeavyLock } from './lib/lock.mjs';
import { pnpm, repoRoot, runSteps } from './lib/quiet.mjs';

const RUNS = 3;

/** The machine-skips reporter ends each run with "machine-skipped: N" (specs skipped for want of a LAN address); the sum over every run in the log. */
export function countSkipped(log) {
  return [...log.matchAll(/^machine-skipped: (\d+)$/gm)].reduce((sum, m) => sum + Number(m[1]), 0);
}

function git(...args) {
  return execFileSync('git', args, { cwd: repoRoot, encoding: 'utf8' }).trim();
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const stamp = join(repoRoot, '.logs', 'e2e-release.json');
  mkdirSync(join(repoRoot, '.logs'), { recursive: true });
  rmSync(stamp, { force: true }); // a failed run must never leave an older proof behind
  const steps = [
    {
      label: 'build',
      ...pnpm('exec', 'turbo', 'run', 'build', `--concurrency=${TURBO_CONCURRENCY}`),
    },
  ];
  for (let run = 1; run <= RUNS; run += 1)
    steps.push({ label: `e2e run ${run}/${RUNS}`, ...pnpm('run', 'e2e') });
  const { ok } = withHeavyLock('e2e:release', () => runSteps('e2e-release', steps));
  if (ok) {
    const proof = {
      sha: git('rev-parse', 'HEAD'),
      clean: git('status', '--porcelain') === '',
      runs: RUNS,
      skipped: countSkipped(readFileSync(join(repoRoot, '.logs', 'e2e-release.log'), 'utf8')),
      at: new Date().toISOString(),
    };
    writeFileSync(stamp, `${JSON.stringify(proof, null, 2)}\n`);
    if (proof.skipped > 0)
      console.log(
        `note: ${proof.skipped} spec(s) were skipped, so \`pnpm release\` will refuse this proof.`,
      );
    if (!proof.clean)
      console.log(
        'note: the tree has uncommitted changes, so this proof will not satisfy `pnpm release`.',
      );
  }
  process.exitCode = ok ? 0 : 1;
}
