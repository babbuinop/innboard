// `pnpm e2e:ticket <spec…|--grep text> [--project name]…`: a narrow end-to-end run (ADR-029).
// `pnpm e2e:ticket --all`: the whole suite once, on every project, stopping at the first failure (ADR-035).
// The three-in-a-row with the release proof is `pnpm e2e:release`, for the release ticket only.
import { pathToFileURL } from 'node:url';
import { TURBO_CONCURRENCY } from '../packages/config/test-cpu.mjs';
import { withHeavyLock } from './lib/lock.mjs';
import { pnpm, runSteps } from './lib/quiet.mjs';

const DEFAULT_PROJECT = 'iPhone (WebKit)';

/** Reads the arguments; `problem` is set when the run is not one this script makes. */
export function parseArgs(argv) {
  const specs = [];
  const projects = [];
  let grep = null;
  let all = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--all') all = true;
    else if (arg === '--project' || arg === '-p') projects.push(argv[(i += 1)]);
    else if (arg === '--grep' || arg === '-g') grep = argv[(i += 1)];
    else specs.push(arg);
  }
  let problem = null;
  if (all && (specs.length > 0 || grep !== null || projects.length > 0))
    problem =
      '`--all` runs the whole suite on every project: give it no spec, --grep or --project.';
  else if (!all && specs.length === 0 && !grep)
    problem =
      'e2e:ticket needs a spec file (as Playwright takes it), --grep <text>, or --all for the whole suite once. The three-in-a-row is `pnpm e2e:release`, at release time.';
  else if (projects.some((project) => !project) || grep === undefined)
    problem = 'A flag is missing its value.';
  return {
    all,
    specs,
    grep,
    projects: all ? [] : projects.length > 0 ? projects : [DEFAULT_PROJECT],
    problem,
  };
}

/** The `pnpm` arguments that run Playwright for a parsed command line. */
export function playwrightArgs({ all, specs, grep, projects }) {
  const args = ['--filter', '@innboard/e2e', 'exec', 'playwright', 'test'];
  if (all) return [...args, '--max-failures=1'];
  args.push(...specs);
  if (grep) args.push('--grep', grep);
  for (const project of projects) args.push('--project', project);
  return args;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const parsed = parseArgs(process.argv.slice(2));
  if (parsed.problem) {
    console.error(parsed.problem);
    process.exit(2);
  }
  const what = parsed.all
    ? 'the whole suite'
    : [...parsed.specs, parsed.grep].filter(Boolean).join(' ');
  process.exitCode = withHeavyLock('e2e:ticket', () =>
    runSteps('e2e-ticket', [
      {
        label: 'build',
        ...pnpm('exec', 'turbo', 'run', 'build', `--concurrency=${TURBO_CONCURRENCY}`),
      },
      { label: `playwright ${what}`, ...pnpm(...playwrightArgs(parsed)) },
    ]),
  ).ok
    ? 0
    : 1;
}
