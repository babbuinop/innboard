import { cp } from 'node:fs/promises';
import { defineConfig } from 'tsup';

export default defineConfig({
  // `harness` is the test harness a campaign pack outside this repository imports (src/harness/index.ts).
  entry: { main: 'src/main.ts', index: 'src/index.ts', harness: 'src/harness/index.ts' },
  format: ['esm'],
  target: 'node22',
  platform: 'node',
  clean: true,
  sourcemap: true,
  // Workspace packages are TypeScript sources: bundle them. Real dependencies stay external.
  noExternal: [/^@innboard\//],
  external: ['better-sqlite3'],
  async onSuccess() {
    // The SQL migrations travel with the bundle (see resolveMigrationsFolder).
    await cp('../../packages/database/migrations', 'dist/migrations', { recursive: true });
    // And the campaign database's own set (ADR-030, see resolveCampaignMigrationsFolder).
    await cp('../../packages/database/campaign-migrations', 'dist/campaign-migrations', {
      recursive: true,
    });
  },
});
