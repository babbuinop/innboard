/*
 * Builds the fictional demo campaign into a running InnBoard server, through its HTTP API.
 *
 *   pnpm exec tsx scripts/demo-campaign.mts <server-url> <gm-key> [en|it]
 *
 * Meant for a throwaway server: e2e setup and the smoke test each start their own. Prints what it built as JSON.
 */
import { buildDemoCampaign } from '../packages/test-utils/src/demo-campaign.ts';

const [base, key, language = 'en'] = process.argv.slice(2);
if (!base || !key || (language !== 'en' && language !== 'it')) {
  console.error('Usage: tsx scripts/demo-campaign.mts <server-url> <gm-key> [en|it]');
  process.exit(2);
}
console.log(JSON.stringify(await buildDemoCampaign(base, key, {}, language), null, 2));
