import { vitestMaxWorkers } from '@innboard/config/test-cpu.mjs';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // The Windows CI runner is slow enough to pass 5 s on healthy tests; speed guards assert their own elapsed time.
  test: { maxWorkers: vitestMaxWorkers(), include: ['test/**/*.test.ts'], testTimeout: 15_000 },
});
