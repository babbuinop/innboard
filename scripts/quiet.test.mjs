import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { plain, runSteps } from './lib/quiet.mjs';

test('tool marks become words; a × inside a test name stays', () => {
  const log = ' \x1b[32m✓\x1b[39m a.test.ts\n@innboard/x:test:    × platform × session\n  ✘  1 spec\n🚀 go';
  assert.equal(
    plain(log),
    ' ok a.test.ts\n@innboard/x:test:    FAIL platform × session\n  FAIL  1 spec\n go',
  );
});

test('the log file of a run holds no marks', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'innboard-quiet-'));
  const step = { label: 'marks', cmd: process.execPath, args: ['-e', "console.log('✓ one')"] };
  runSteps('marks', [step], { cwd });
  assert.match(readFileSync(join(cwd, '.logs', 'marks.log'), 'utf8'), /^ok one$/m);
  rmSync(cwd, { recursive: true, force: true });
});
