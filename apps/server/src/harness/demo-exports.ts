import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SUPPORTED_LOCALES } from '@innboard/domain';
import { buildDemoCampaign } from '@innboard/test-utils';
import { loadConfig } from '../config.js';
import { startServer } from '../server.js';

/**
 * The exports **Try the demo campaign** copies (ADR-038, amendment): `demo-<language>.zip` in `outDir`, each built on
 * a throwaway server through the public API.
 */
export async function writeDemoExports(outDir: string): Promise<void> {
  mkdirSync(outDir, { recursive: true });
  for (const language of SUPPORTED_LOCALES) {
    const dataDir = mkdtempSync(join(tmpdir(), 'innboard-demo-'));
    const server = await startServer(
      loadConfig(
        { INNBOARD_DATA: dataDir, INNBOARD_PORT: '0', INNBOARD_LOG_LEVEL: 'silent' },
        dataDir,
      ),
    );
    try {
      const { campaignId } = await buildDemoCampaign(server.url, null, {}, language);
      const response = await fetch(`${server.url}/api/v1/campaigns/${campaignId}/export`, {
        method: 'POST',
        headers: { 'x-view': 'gm' },
      });
      if (!response.ok) throw new Error(`Demo export: ${response.status}`);
      const bytes = new Uint8Array(await response.arrayBuffer());
      writeFileSync(join(outDir, `demo-${language}.zip`), bytes);
    } finally {
      await server.close();
      rmSync(dataDir, { recursive: true, force: true });
    }
  }
}
