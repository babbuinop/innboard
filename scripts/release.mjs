// `pnpm release <version>`: the only way to tag a release (ADR-027, ADR-029, ADR-035). Local only: it never pushes.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { checkFullSteps } from './check.mjs';
import { withHeavyLock } from './lib/lock.mjs';
import { repoRoot, runSteps } from './lib/quiet.mjs';

const VERSION_FILES = ['package.json', 'apps/server/package.json', 'apps/desktop/package.json'];
const VERSION = /^\d+\.\d+\.\d+(?:-beta\.\d+(?:\.\d+)?)?$/; // beta.N, or beta.N.M for a story held back (ADR-027)

/** Everything that stops a release, as readable sentences; empty means the tag may be made. */
export function releaseProblems({ version, status, head, stamp, versions, tagExists, allowSkips }) {
  const problems = [];
  if (!VERSION.test(version ?? ''))
    problems.push(`"${version}" is not a version like 0.5.0 or 1.0.0-beta.1.`);
  if (status !== '') problems.push('The working tree is not clean: commit or stash first.');
  if (!stamp)
    problems.push('No end-to-end proof: run `pnpm e2e:release` on the commit to release.');
  else if (stamp.sha !== head || stamp.clean !== true)
    problems.push(
      'The end-to-end proof is for another commit, or for a tree that was not clean: run `pnpm e2e:release` again.',
    );
  if (stamp && stamp.skipped !== 0 && !allowSkips)
    problems.push(
      `The end-to-end proof has ${stamp.skipped ?? 'an unknown number of'} skipped specs: fix the machine and run \`pnpm e2e:release\` again, or pass --allow-skips on purpose.`,
    );
  for (const [file, found] of Object.entries(versions)) {
    if (found !== version) problems.push(`${file} says ${found}, not ${version}.`);
  }
  if (tagExists) problems.push(`The tag v${version} already exists.`);
  return problems;
}

/** The check a release must pass: the full one, never the cached ticket check (ADR-035). */
export function releaseCheckSteps() {
  return checkFullSteps();
}

function git(...args) {
  return execFileSync('git', args, { cwd: repoRoot, encoding: 'utf8' }).trim();
}

function readStamp() {
  const path = join(repoRoot, '.logs', 'e2e-release.json');
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const version = process.argv[2];
  const versions = Object.fromEntries(
    VERSION_FILES.map((file) => [
      file,
      JSON.parse(readFileSync(join(repoRoot, file), 'utf8')).version,
    ]),
  );
  const problems = releaseProblems({
    version,
    status: git('status', '--porcelain'),
    head: git('rev-parse', 'HEAD'),
    stamp: readStamp(),
    versions,
    tagExists: git('tag', '--list', `v${version}`) !== '',
    allowSkips: process.argv.includes('--allow-skips'),
  });
  if (problems.length > 0) {
    console.error(`release ${version ?? ''}: refused\n- ${problems.join('\n- ')}`);
    process.exit(1);
  }
  if (!withHeavyLock('release', () => runSteps('check-full', releaseCheckSteps())).ok)
    process.exit(1);
  git('tag', '-a', `v${version}`, '-m', `Release ${version}`);
  console.log(`release: tagged v${version} (local only, nothing pushed)`);
}
