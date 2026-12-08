// CPU caps for the test runs (ADR-035): one place, read by every vitest.config.ts and by `scripts/check.mjs`.
// Two worktrees running the checks together froze the Mac; these keep one run to about half the machine.
import { availableParallelism } from 'node:os';

/** How many turbo tasks run at once in `pnpm check` and `pnpm check:full`. */
export const TURBO_CONCURRENCY = 4;

/** Vitest's worker cap: about half the cores, never fewer than one. */
export function vitestMaxWorkers(cores = availableParallelism()) {
  return Math.max(1, Math.floor(cores / 2));
}
