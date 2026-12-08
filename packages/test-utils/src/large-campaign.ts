import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildDemoCampaign, Gm, type DemoCampaign } from './demo-campaign.js';
import { pngBytes } from './images.js';

/** The shape of the large campaign the performance budgets are measured on (ARCHITECTURE, "Performance budgets"). */
export const LARGE = { notes: 500, maps: 30, tokens: 40 } as const;

/** The map left on the table: 10 x 6 squares of 70 px, plain sky blue, with every token on its first four rows. */
export const LARGE_TABLE_MAP = { width: 700, height: 420, cell: 70, columns: 10 } as const;

export interface LargeCampaign extends DemoCampaign {
  /** Six, one for each phone. Their tokens stand on the table map's first row, from column 0, in this order. */
  characterNames: string[];
}

const KINDS = ['npc', 'location', 'item', 'faction'] as const;
const noteName = (i: number) => `Entry ${String(i).padStart(3, '0')}`;

/** The demo campaign scaled up. Nothing is committed: it is made again on every run. */
export async function buildLargeCampaign(
  base: string,
  gmKey: string | null,
  extraHeaders: Record<string, string> = {},
): Promise<LargeCampaign> {
  const demo = await buildDemoCampaign(base, gmKey, extraHeaders);
  const gm = new Gm(base, extraHeaders);
  if (gmKey !== null) await gm.call('POST', '/api/v1/gm/session', { json: { key: gmKey } });
  const scope = `/api/v1/campaigns/${demo.campaignId}`;

  const characterNames = ['Ada', 'Bram'];
  for (const name of ['Cleo', 'Dax', 'Edda', 'Finn']) {
    await gm.call('POST', `${scope}/characters`, { json: { name } });
    characterNames.push(name);
  }

  const { width, height, columns } = LARGE_TABLE_MAP;
  const picture = pngBytes(width, height, () => [10, 90, 200]);
  // The demo already has its maps: the uploaded ones and one drawn.
  const extra: string[] = [];
  while (demo.mapIds.length + 1 + extra.length < LARGE.maps) {
    const query = new URLSearchParams({
      name: `Hall ${extra.length + 1}`,
      dungeonId: demo.dungeonId,
    });
    extra.push(await gm.idOf('POST', `${scope}/maps?${query}`, { bytes: picture }));
  }
  const tableMapId = extra[0]!;

  const { definitions } = (await gm.call('GET', `${scope}/token-definitions`)) as {
    definitions: Array<{ id: string; name: string }>;
  };
  // All 40 on the one map the devices draw; the demo's few on another map are extra.
  for (let i = 0; i < LARGE.tokens; i += 1) {
    const name = characterNames[i];
    await gm.call('POST', `${scope}/maps/${tableMapId}/tokens`, {
      json: {
        definitionId: name
          ? definitions.find((d) => d.name === name)!.id
          : demo.definitionIds['Skeleton'],
        column: i % columns,
        row: Math.floor(i / columns),
        hidden: false,
      },
    });
  }
  await gm.call('PUT', `${scope}/table/map`, { json: { mapId: tableMapId } });

  // Notes are files (ADR-037): written straight into the folder, as an editor outside InnBoard would.
  const library = (await gm.call('GET', '/api/v1/campaigns')) as Array<{
    id: string;
    path: string;
  }>;
  const notes = join(library.find((entry) => entry.id === demo.campaignId)!.path, 'notes');
  mkdirSync(notes, { recursive: true });
  const added = LARGE.notes - demo.noteNames.length;
  for (let i = 0; i < added; i += 1) {
    const kind = i < 10 ? 'session-script' : KINDS[i % KINDS.length]!;
    // Neighbours and far jumps, so the graph has communities and is still one piece.
    const links = [1, 2, 17, 101].map((step) => `[[${noteName((i + step) % added)}]]`);
    writeFileSync(
      join(notes, `${noteName(i)}.md`),
      `---\nkind: ${kind}\n---\n# ${noteName(i)}\n\n## Scene one\n\nSee ${links.join(', ')}.\n`,
    );
  }

  return { ...demo, characterNames };
}
