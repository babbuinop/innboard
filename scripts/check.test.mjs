import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkFullSteps, checkSteps } from './check.mjs';
import { TURBO_CONCURRENCY } from '../packages/config/test-cpu.mjs';

const turboArgs = (steps) => steps.find((step) => step.args.includes('turbo')).args;

test('`pnpm check` uses the turbo cache: no --force (ADR-035)', () => {
  assert.ok(!turboArgs(checkSteps()).includes('--force'), 'check must not pass --force to turbo');
});

test('`pnpm check:full` rebuilds everything: --force (ADR-035)', () => {
  assert.ok(
    turboArgs(checkFullSteps()).includes('--force'),
    'check:full must pass --force to turbo',
  );
});

test('both checks run build, typecheck, lint and test, then the script tests', () => {
  for (const steps of [checkSteps(), checkFullSteps()]) {
    const args = turboArgs(steps);
    for (const task of ['build', 'typecheck', 'lint', 'test']) assert.ok(args.includes(task), task);
    assert.ok(
      steps.some((step) => step.args.includes('test:scripts')),
      'script tests',
    );
  }
});

test('both checks cap turbo with the shared concurrency', () => {
  for (const steps of [checkSteps(), checkFullSteps()])
    assert.ok(
      turboArgs(steps).includes(`--concurrency=${TURBO_CONCURRENCY}`),
      `turbo should run with --concurrency=${TURBO_CONCURRENCY}`,
    );
});
