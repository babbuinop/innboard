import assert from 'node:assert/strict';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { TURBO_CONCURRENCY, vitestMaxWorkers } from '../packages/config/test-cpu.mjs';
import { repoRoot } from './lib/quiet.mjs';

test('vitest uses about half the cores, never fewer than one', () => {
  assert.equal(vitestMaxWorkers(1), 1);
  assert.equal(vitestMaxWorkers(2), 1);
  assert.equal(vitestMaxWorkers(10), 5);
  assert.equal(vitestMaxWorkers(11), 5);
});

test('turbo runs about four tasks at a time', () => {
  assert.equal(TURBO_CONCURRENCY, 4);
});

test('every vitest.config.ts takes its worker cap from @innboard/config', () => {
  const configs = ['apps', 'packages']
    .flatMap((group) =>
      readdirSync(join(repoRoot, group)).map((name) => join(repoRoot, group, name)),
    )
    .map((dir) => join(dir, 'vitest.config.ts'))
    .filter((file) => existsSync(file));
  assert.ok(configs.length >= 13, `found only ${configs.length} vitest configs`);
  for (const file of configs) {
    const text = readFileSync(file, 'utf8');
    assert.match(
      text,
      /from '@innboard\/config\/test-cpu\.mjs'/,
      `${file} should import the shared cap`,
    );
    assert.match(text, /maxWorkers: vitestMaxWorkers\(\)/, `${file} should set maxWorkers`);
  }
});
