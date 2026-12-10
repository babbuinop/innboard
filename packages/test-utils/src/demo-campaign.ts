import { cpSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { demoMapPicture, demoPlanPicture, demoPortrait, type DemoMapArt } from './demo-art.js';
import type { Rgb } from './images.js';

/**
 * Builds the fictional demo campaign (`fixtures/demo-campaign/`) into a running server, through its public HTTP
 * API only: no services, no tables. It keeps working as internals change, and the same code serves the server
 * tests, the e2e tests and the smoke test, each against its own throwaway server.
 */

export type DemoLanguage = 'en' | 'it';

/** `demo.json` holds every text as `{ en, it }`; this is that file read in one language. */
function inLanguage(value: unknown, language: DemoLanguage): unknown {
  if (Array.isArray(value)) return value.map((item) => inLanguage(item, language));
  if (typeof value !== 'object' || value === null) return value;
  if ('en' in value) return (value as Record<DemoLanguage, string>)[language];
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, inLanguage(item, language)]),
  );
}

interface DemoInput {
  /** The words the pack draws with: written as `pack/texts.js`, so the pack's code is one for every language. */
  packTexts: {
    labels: Record<string, string>;
    barricade: string;
    readingLabels: Record<string, string>;
  };
  name: string;
  dungeon: string;
  /** In order; a map with a `drawingRef` is drawn by the demo's pack, any other is a picture of `demo-art.ts`. */
  maps: Array<{
    name: string;
    caption: string;
    art?: DemoMapArt;
    drawingRef?: string;
    playerVersion?: boolean;
    areas?: Array<{
      name: string;
      column: number;
      row: number;
      width: number;
      height: number;
      hidden: boolean;
    }>;
    tokens?: Array<{
      definition: string;
      column: number;
      row: number;
      count: number;
      hidden?: boolean;
    }>;
  }>;
  /** A map drawn by the demo's own pack (`pack/` is copied into the campaign folder before it opens). */
  drawnMap: { name: string; caption: string; drawingRef: string };
  characters: Array<{ name: string; portrait: { background: Rgb; clothes: Rgb; hair: Rgb } }>;
  /** Notes written through the notes routes: made from the kind's template, then given their text. */
  notes: Array<{ name: string; kind: string; content: string }>;
  tokenDefinitions: Array<{ name: string; glyph: string; color: string }>;
  handouts: {
    document: { title: string; description: string; document: Record<string, unknown> };
    picture: { title: string };
  };
}

export interface DemoCampaign {
  campaignId: string;
  name: string;
  dungeonId: string;
  mapIds: string[];
  drawnMapId: string;
  characterIds: string[];
  definitionIds: Record<string, string>;
  handoutIds: { document: string; picture: string };
  noteNames: string[];
}

const INPUT_URL = new URL('../../../fixtures/demo-campaign/demo.json', import.meta.url);
const PACK_URL = new URL('../../../fixtures/demo-campaign/pack/', import.meta.url);

/** What the English demo's own pack draws and says, for the secret searches. Each colour marks one element. */
export const demoMarkers = {
  /** Drawn only inside the vault. */
  vault: '#e8c861',
  /** Drawn only inside the barricade overlay. */
  barricade: '#a8432f',
  /** Drawn only inside the annex. */
  annex: '#4a7a8c',
  /** Region and overlay labels as the GM sees them. */
  vaultLabel: 'Reliquary',
  barricadeLabel: 'Fallen shelves in the annex',
} as const;

/**
 * A small HTTP client of the GM: exchanges the key for a session, then sends its cookie. It is not the server's
 * `TestClient` on purpose: this package cannot depend on the server, and the e2e tests and the smoke test use it too.
 */
export class Gm {
  private cookie = '';
  constructor(
    private readonly base: string,
    private readonly extraHeaders: Record<string, string> = {},
  ) {}

  async call(
    method: string,
    path: string,
    body?: { json?: unknown; bytes?: Uint8Array },
  ): Promise<unknown> {
    const headers: Record<string, string> = { ...this.extraHeaders, 'x-view': 'gm' };
    if (this.cookie) headers.cookie = this.cookie;
    let payload: string | Uint8Array | undefined;
    if (body?.bytes) {
      headers['content-type'] = 'image/png';
      payload = body.bytes;
    } else if (body?.json !== undefined) {
      headers['content-type'] = 'application/json';
      payload = JSON.stringify(body.json);
    }
    const response = await fetch(`${this.base}${path}`, {
      method,
      headers,
      // The DOM typings (e2e) do not accept a Uint8Array over a shared buffer; fetch itself does.
      body: payload as RequestInit['body'],
    });
    const set = response.headers.getSetCookie().map((cookie) => cookie.split(';')[0]!);
    if (set.length > 0) this.cookie = set.join('; ');
    const text = await response.text();
    if (![200, 201, 204].includes(response.status)) {
      throw new Error(`Demo campaign: ${method} ${path} answered ${response.status}: ${text}`);
    }
    return text ? (JSON.parse(text) as { data: unknown }).data : undefined;
  }

  async idOf(method: string, path: string, body?: { json?: unknown; bytes?: Uint8Array }) {
    return ((await this.call(method, path, body)) as { id: string }).id;
  }
}

/** Creates the demo campaign in the server's library, opens it, and fills it. Returns what it made. */
export async function buildDemoCampaign(
  base: string,
  /** The GM key, or `null` from the GM's own computer, which needs none (the e2e specs). */
  gmKey: string | null,
  extraHeaders: Record<string, string> = {},
  language: DemoLanguage = 'en',
): Promise<DemoCampaign> {
  const input = inLanguage(JSON.parse(readFileSync(INPUT_URL, 'utf8')), language) as DemoInput;
  const gm = new Gm(base, extraHeaders);
  if (gmKey !== null) await gm.call('POST', '/api/v1/gm/session', { json: { key: gmKey } });

  const campaignId = await gm.idOf('POST', '/api/v1/campaigns', { json: { name: input.name } });
  // A campaign reads its pack when it opens, so the pack goes into the folder first (ADR-032). The folder is found
  // through the library, which only answers the GM's own computer: this never runs against a real server.
  const library = (await gm.call('GET', '/api/v1/campaigns')) as Array<{
    id: string;
    path: string;
  }>;
  const folder = library.find((entry) => entry.id === campaignId)?.path;
  if (!folder) throw new Error('Demo campaign: the new campaign is not in the library.');
  cpSync(fileURLToPath(PACK_URL), join(folder, 'pack'), { recursive: true });
  writeFileSync(
    join(folder, 'pack', 'texts.js'),
    `export default ${JSON.stringify(input.packTexts)};\n`,
  );
  await gm.call('POST', `/api/v1/campaigns/${campaignId}/open`);

  const scope = `/api/v1/campaigns/${campaignId}`;
  const dungeonId = await gm.idOf('POST', `${scope}/dungeons`, { json: { name: input.dungeon } });

  const definitionIds: Record<string, string> = {};
  for (const definition of input.tokenDefinitions) {
    definitionIds[definition.name] = await gm.idOf('POST', `${scope}/token-definitions`, {
      json: definition,
    });
  }

  const mapIds: string[] = [];
  for (const map of input.maps) {
    const id = map.drawingRef
      ? await gm.idOf('POST', `${scope}/maps/drawn`, {
          json: { name: map.name, caption: map.caption, drawingRef: map.drawingRef, dungeonId },
        })
      : await gm.idOf(
          'POST',
          `${scope}/maps?${new URLSearchParams({ name: map.name, dungeonId, caption: map.caption })}`,
          { bytes: demoMapPicture(map.art!) },
        );
    mapIds.push(id);
    if (map.playerVersion) {
      await gm.call('PUT', `${scope}/maps/${id}/player-asset`, {
        bytes: demoMapPicture(map.art!, true),
      });
    }
    for (const area of map.areas ?? [])
      await gm.call('POST', `${scope}/maps/${id}/areas`, { json: area });
    for (const token of map.tokens ?? []) {
      await gm.call('POST', `${scope}/maps/${id}/tokens`, {
        json: {
          definitionId: definitionIds[token.definition],
          column: token.column,
          row: token.row,
          count: token.count,
          hidden: token.hidden ?? false,
        },
      });
    }
  }

  await gm.call('PUT', `${scope}/table/map`, { json: { mapId: mapIds[0] } });

  const drawnMapId = await gm.idOf('POST', `${scope}/maps/drawn`, {
    json: { ...input.drawnMap, dungeonId },
  });

  const characterIds: string[] = [];
  for (const { name, portrait } of input.characters) {
    const id = await gm.idOf('POST', `${scope}/characters`, { json: { name } });
    await gm.call('PUT', `${scope}/characters/${id}/portrait`, {
      bytes: demoPortrait(portrait.background, portrait.clothes, portrait.hair),
    });
    characterIds.push(id);
  }

  const document = await gm.idOf('POST', `${scope}/handouts`, { json: input.handouts.document });
  // Published but granted to nobody; the picture stays a draft, so the GM sees both states.
  await gm.call('POST', `${scope}/handouts/${document}/publish`);
  const picture = await gm.idOf(
    'POST',
    `${scope}/handouts/image?${new URLSearchParams({ title: input.handouts.picture.title })}`,
    { bytes: demoPlanPicture() },
  );

  for (const note of input.notes) {
    await gm.call('POST', `${scope}/notes`, {
      json: { name: note.name, kind: note.kind, language },
    });
    await gm.call('PUT', `${scope}/notes/${encodeURIComponent(note.name)}`, {
      json: { content: note.content },
    });
  }

  return {
    campaignId,
    name: input.name,
    dungeonId,
    mapIds,
    drawnMapId,
    characterIds,
    definitionIds,
    handoutIds: { document, picture },
    noteNames: input.notes.map((note) => note.name),
  };
}
