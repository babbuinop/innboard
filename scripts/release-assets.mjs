// The release job's two checks (ADR-040, amendment "delivery"): the draft's notes, and the updater feed.
// `node scripts/release-assets.mjs notes <version>` prints the notes; `feed <dir> <version>` fails on a broken feed.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

/** The updater files of the systems that install updates by themselves (macOS only shows a banner). */
const REQUIRED_FEEDS = ['latest.yml', 'latest-linux.yml'];

/** The CHANGELOG section of `version`, without its heading. Throws when there is none. */
export function releaseNotes(changelog, version) {
  const lines = changelog.split('\n');
  const start = lines.findIndex((line) => line.startsWith(`## v${version} `));
  if (start === -1) throw new Error(`CHANGELOG.md has no section for v${version}`);
  const end = lines.findIndex((line, index) => index > start && line.startsWith('## '));
  return lines
    .slice(start + 1, end === -1 ? undefined : end)
    .join('\n')
    .trim();
}

/** What is wrong with the updater files in `dir`: each must carry `version` and name files present there, with their size and sha512. */
export function feedProblems(dir, version) {
  const names = readdirSync(dir).sort();
  const problems = REQUIRED_FEEDS.filter((feed) => !names.includes(feed)).map(
    (feed) => `${feed} is missing`,
  );
  for (const feed of names.filter((name) => /^latest.*\.yml$/.test(name))) {
    const text = readFileSync(join(dir, feed), 'utf8');
    const found = text.match(/^version: '?([^'\n]+)'?$/m)?.[1];
    if (found !== version) problems.push(`${feed}: version ${found}, expected ${version}`);
    // shortcut: reads electron-builder's fixed layout (url, sha512, size), not any YAML; a new layout lists no files and fails here.
    const files = [...text.matchAll(/- url: (\S+)\n\s+sha512: (\S+)\n\s+size: (\d+)/g)];
    if (files.length === 0) problems.push(`${feed} lists no files`);
    for (const [, url, sha512, size] of files) {
      if (!names.includes(url)) {
        problems.push(`${feed}: ${url} is not in the release`);
        continue;
      }
      const path = join(dir, url);
      if (statSync(path).size !== Number(size)) problems.push(`${feed}: ${url} has another size`);
      const actual = createHash('sha512').update(readFileSync(path)).digest('base64');
      if (actual !== sha512) problems.push(`${feed}: ${url} has another checksum`);
    }
  }
  return problems;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [command, ...args] = process.argv.slice(2);
  if (command === 'notes') {
    console.log(releaseNotes(readFileSync('CHANGELOG.md', 'utf8'), args[0]));
  } else if (command === 'feed') {
    const problems = feedProblems(args[0], args[1]);
    if (problems.length > 0) {
      console.error(`updater feed: broken\n- ${problems.join('\n- ')}`);
      process.exit(1);
    }
    console.log('updater feed: OK');
  } else {
    console.error('usage: release-assets.mjs notes <version> | feed <dir> <version>');
    process.exit(1);
  }
}
