import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseArgs, playwrightArgs } from './e2e-ticket.mjs';

test('refuses to run without a spec, --grep or --all', () => {
  assert.match(parseArgs([]).problem, /--all/);
});

test('--all runs the whole suite once, on every project, stopping at the first failure', () => {
  const parsed = parseArgs(['--all']);
  assert.equal(parsed.problem, null);
  const args = playwrightArgs(parsed);
  assert.ok(!args.includes('--project'), 'no --project: all three projects');
  assert.ok(args.includes('--max-failures=1'), 'stops at the first failure');
  assert.ok(!args.includes('--repeat-each'), 'one run, not three');
});

test('--all does not mix with specs or --grep', () => {
  assert.match(parseArgs(['--all', 'tests/a.spec.ts']).problem, /--all/);
  assert.match(parseArgs(['--all', '--grep', 'x']).problem, /--all/);
});

test('a spec runs on the iPhone project by default', () => {
  const args = playwrightArgs(parseArgs(['tests/a.spec.ts']));
  assert.deepEqual(args.slice(-3), ['tests/a.spec.ts', '--project', 'iPhone (WebKit)']);
});
