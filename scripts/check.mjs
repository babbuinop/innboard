// `pnpm check` and `pnpm check:full`: the full check, quiet (ADR-029, ADR-035).
// `check` uses turbo's cache, for tickets; `check:full` (`--full`) rebuilds everything, for the release.
// Both take the machine-wide heavy-run lock, so two worktrees never run their checks at the same time.
import { pathToFileURL } from 'node:url';
import { TURBO_CONCURRENCY } from '../packages/config/test-cpu.mjs';
import { withHeavyLock } from './lib/lock.mjs';
import { pnpm, runSteps } from './lib/quiet.mjs';

/** The turbo run of both checks, capped (ADR-035), then the script tests. */
function turboCheckSteps(...extraFlags) {
  const turbo = ['turbo', 'run', 'build', 'typecheck', 'lint', 'test'];
  const flags = [`--concurrency=${TURBO_CONCURRENCY}`, ...extraFlags];
  return [
    { label: [...turbo, ...flags].join(' '), ...pnpm('exec', ...turbo, ...flags) },
    { label: 'script tests', ...pnpm('run', 'test:scripts') },
  ];
}

/** The ticket check: turbo replays what has not changed. */
export function checkSteps() {
  return turboCheckSteps();
}

/** The release check: nothing from the cache. */
export function checkFullSteps() {
  return turboCheckSteps('--force');
}

const MODES = {
  check: { script: 'check', log: 'check', steps: checkSteps },
  full: { script: 'check:full', log: 'check-full', steps: checkFullSteps },
};

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const mode = MODES[process.argv.includes('--full') ? 'full' : 'check'];
  process.exitCode = withHeavyLock(mode.script, () => runSteps(mode.log, mode.steps())).ok ? 0 : 1;
}
