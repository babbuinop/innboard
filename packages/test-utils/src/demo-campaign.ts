import { cpSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fictionalPackDir } from './fictional-pack.js';
import { pngBytes, quadrants } from './images.js';

/**
 * Builds the fictional demo campaign (`fixtures/demo-campaign/`) into a running server, through its public HTTP
 * API only: no services, no tables. It keeps working as internals change, and the same code serves the server
 * tests, the e2e tests and the smoke test, each against its own throwaway server.
 */

interface DemoInput {
  name: string;
  dungeon: string;
  maps: Array<{
    name: string;
    caption: string;
    size: [number, number];
    playerVersion: boolean;
    areas: Array<{
      name: string;
      column: number;
      row: number;
      width: number;
      height: number;
      hidden: boolean;
    }>;
    tokens?: Array<{ definition: string; column: number; row: number; count: number }>;
  }>;
  /** A map drawn by the fictional pack (`pack/` is copied into the campaign folder before it opens). */
  drawnMap: { name: string; caption: string; drawingRef: string };
  characters: string[];
  /** Notes written through the notes routes: made from the kind's template, then given their text. */
  notes: Array<{ name: string; kind: string; content: string }>;
  tokenDefinitions: Array<{ name: string; glyph: string; color: string }>;
  handouts: {
    document: { title: string; description: string; document: Record<string, unknown> };
    picture: { title: string; size: [number, number] };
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
): Promise<DemoCampaign> {
  const input = JSON.parse(readFileSync(INPUT_URL, 'utf8')) as DemoInput;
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
  cpSync(fictionalPackDir, join(folder, 'pack'), { recursive: true });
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
    const [width, height] = map.size;
    const query = new URLSearchParams({ name: map.name, dungeonId, caption: map.caption });
    const id = await gm.idOf('POST', `${scope}/maps?${query}`, {
      bytes: pngBytes(width, height, quadrants(width, height)),
    });
    mapIds.push(id);
    if (map.playerVersion) {
      await gm.call('PUT', `${scope}/maps/${id}/player-asset`, {
        bytes: pngBytes(width, height, () => [60, 60, 90]),
      });
    }
    for (const area of map.areas)
      await gm.call('POST', `${scope}/maps/${id}/areas`, { json: area });
    for (const token of map.tokens ?? []) {
      await gm.call('POST', `${scope}/maps/${id}/tokens`, {
        json: {
          definitionId: definitionIds[token.definition],
          column: token.column,
          row: token.row,
          count: token.count,
        },
      });
    }
  }

  const drawnMapId = await gm.idOf('POST', `${scope}/maps/drawn`, {
    json: { ...input.drawnMap, dungeonId },
  });

  const characterIds: string[] = [];
  for (const name of input.characters) {
    characterIds.push(await gm.idOf('POST', `${scope}/characters`, { json: { name } }));
  }

  const document = await gm.idOf('POST', `${scope}/handouts`, { json: input.handouts.document });
  const [pictureWidth, pictureHeight] = input.handouts.picture.size;
  const picture = await gm.idOf(
    'POST',
    `${scope}/handouts/image?${new URLSearchParams({ title: input.handouts.picture.title })}`,
    { bytes: pngBytes(pictureWidth, pictureHeight, () => [180, 150, 90]) },
  );

  for (const note of input.notes) {
    await gm.call('POST', `${scope}/notes`, {
      json: { name: note.name, kind: note.kind, language: 'en' },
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
