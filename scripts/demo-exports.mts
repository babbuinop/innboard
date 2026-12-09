/*
 * Builds the exports that **Try the demo campaign** copies.
 *
 *   node --import tsx scripts/demo-exports.mts <out-dir>
 */
import { writeDemoExports } from '../apps/server/src/harness/demo-exports.ts';

const [outDir] = process.argv.slice(2);
if (!outDir) {
  console.error('Usage: node --import tsx scripts/demo-exports.mts <out-dir>');
  process.exit(2);
}
await writeDemoExports(outDir);
