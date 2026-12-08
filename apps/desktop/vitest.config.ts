import { vitestMaxWorkers } from '@innboard/config/test-cpu.mjs';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    maxWorkers: vitestMaxWorkers(),
    include: ['test/**/*.test.ts', 'renderer/test/**/*.test.{ts,tsx}'],
  },
});
