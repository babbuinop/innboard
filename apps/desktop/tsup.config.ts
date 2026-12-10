import { cp } from 'node:fs/promises';
import { defineConfig } from 'tsup';

export default defineConfig({
  entry: { main: 'electron/main.ts', preload: 'electron/preload.ts' },
  format: ['cjs'],
  outExtension: () => ({ js: '.cjs' }),
  target: 'node22',
  platform: 'node',
  shims: true,
  sourcemap: true,
  // The renderer build lives in dist/renderer, so the folder is cleaned by scripts/clean.mjs instead.
  clean: false,
  // Workspace packages are TypeScript sources: bundle them. The native database driver and the
  // server's runtime dependencies stay external and are resolved from node_modules.
  noExternal: [/^@innboard\//],
  external: [
    'electron',
    'better-sqlite3',
    'fastify',
    '@fastify/static',
    'pino',
    'socket.io',
    'electron-updater',
  ],
  async onSuccess() {
    await cp('scripts/swap-update.sh', 'dist/swap-update.sh');
    await cp('../../packages/database/migrations', 'dist/migrations', { recursive: true });
    await cp('../../packages/database/campaign-migrations', 'dist/campaign-migrations', {
      recursive: true,
    });
    // The table views for tablet, TV and phones, served by the backend at `/` (ADR-024).
    await cp('../table-web/dist', 'dist/table', { recursive: true });
  },
});
