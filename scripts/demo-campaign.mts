/*
 * Builds the fictional demo campaign into a running InnBoard server, through its HTTP API.
 *
 *   pnpm exec tsx scripts/demo-campaign.mts <server-url> <gm-key>
 *
 * Meant for a throwaway server: e2e setup and the smoke test each start their own. Prints what it built as JSON.
 */
import { buildDemoCampaign } from '../packages/test-utils/src/demo-campaign.ts';

const [base, key] = process.argv.slice(2);
if (!base || !key) {
  console.error('Usage: tsx scripts/demo-campaign.mts <server-url> <gm-key>');
  process.exit(2);
}
console.log(JSON.stringify(await buildDemoCampaign(base, key), null, 2));
