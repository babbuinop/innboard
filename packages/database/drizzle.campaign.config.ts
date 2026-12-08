import { defineConfig } from 'drizzle-kit';

/** The campaign database's own migration set (ADR-030), run when a campaign folder is opened. */
export default defineConfig({
  dialect: 'sqlite',
  schema: './src/campaign-schema.ts',
  out: './campaign-migrations',
});
