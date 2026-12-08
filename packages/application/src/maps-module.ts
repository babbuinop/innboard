import {
  coverOf,
  defaultDrawnSettings,
  gridDimensions,
  isLargeImage,
  type Asset,
  type Cover,
  type DisplayOptions,
  type Dungeon,
  type GameMap,
  type MapArea,
  type MapGrid,
} from '@innboard/domain';
import { renderKey } from './drawing-key.js';
import { noDrawings, type DrawingRoom, type DrawingSource } from './drawing-source.js';
import type { OpenCampaign } from './open-campaign.js';
import type { StateModule, Viewer } from './snapshot.js';

export interface MapsState {
  dungeons: readonly Dungeon[];
  maps: readonly GameMap[];
  areas: readonly MapArea[];
  assets: ReadonlyMap<string, Asset>;
  activeMapId: string | null;
  /** The open campaign's pack code, which draws its drawn maps and says what their render keys are made of. */
  drawings: DrawingSource;
  /** The open campaign's id: picture addresses are under it (API §6.5). Empty with none open, when there is no picture. */
  campaignId: string;
}

/** What the table shows: no names, no ids of areas, no list of other maps. Only the active one (ADR-025). */
export interface TableMapView {
  id: string;
  caption: string;
  width: number;
  height: number;
  columns: number;
  rows: number;
  grid: MapGrid;
  imageUrl: string;
  /** Where something is hidden. Never what it is, or what it is called. */
  covers: Cover[];
  /** The map cannot be drawn: the table shows "map not available" and nothing about why (ADR-032). */
  unavailable: boolean;
}

/** What the GM switches on a drawn map: the drawing's rooms and overlays, and the display options. */
export interface GmDrawnView {
  rooms: Array<{ id: string; label: string; revealed: boolean; rects: DrawingRoom['rects'] }>;
  overlays: Array<{ id: string; label: string; on: boolean }>;
  options: DisplayOptions;
}

export interface GmMapView {
  id: string;
  name: string;
  caption: string;
  position: number;
  width: number;
  height: number;
  columns: number;
  rows: number;
  grid: MapGrid;
  /** A drawn map has no picture, no player version to upload and no areas to draw: its addresses are the drawing's. */
  source: 'IMAGE' | 'DRAWING';
  hasPlayerVersion: boolean;
  /** Above about 16 megapixels Safari on iPad and iPhone may fail to decode it. */
  large: boolean;
  areas: Array<{
    id: string;
    name: string;
    column: number;
    row: number;
    width: number;
    height: number;
    hidden: boolean;
  }>;
  /** A drawn map's rooms, overlays and display options, by the drawing's own labels (GM only); `null` on an image map. */
  drawn: GmDrawnView | null;
  originalUrl: string;
  playerUrl: string | null;
  /** A drawn map whose pack or drawing failed: the stable code the console translates. Never reaches the table. */
  error: 'DRAWING_UNAVAILABLE' | null;
}

export interface GmDungeonView {
  id: string;
  name: string;
  position: number;
  maps: GmMapView[];
}

export type MapsView =
  { activeMapId: string | null; dungeons: GmDungeonView[] } | { map: TableMapView | null };

/** A short, opaque fingerprint of a file: the address changes when the file does, so it can be cached for good. */
export const fingerprint = (asset: Asset) => asset.checksum.slice(0, 12);
const imageAddress = (campaignId: string, mapId: string) =>
  `/api/v1/campaigns/${encodeURIComponent(campaignId)}/maps/${mapId}/image`;
/** A drawn map's picture: the key in it changes whenever what that class sees changes (ADR-032). */
const drawingAddress = (campaignId: string, mapId: string, key: string) =>
  `/api/v1/campaigns/${encodeURIComponent(campaignId)}/maps/${mapId}/drawing.svg?k=${key}`;

/**
 * The rooms and overlays the GM can switch, named as the drawing names them. A drawing that cannot be described
 * (a broken pack) has none to list; the display options still work.
 */
function gmDrawnView(map: GameMap, drawings: DrawingSource): GmDrawnView {
  const settings = map.drawn ?? defaultDrawnSettings();
  let rooms: GmDrawnView['rooms'] = [];
  let overlays: GmDrawnView['overlays'] = [];
  try {
    const geometry = drawings.describe(map.drawingRef ?? '');
    rooms = geometry.rooms.map((room) => ({
      id: room.id,
      label: room.label,
      revealed: settings.revealed[room.id] === true,
      rects: room.rects,
    }));
    overlays = geometry.overlays.map((overlay) => ({
      id: overlay.id,
      label: overlay.label,
      on: settings.overlays[overlay.id] === true,
    }));
  } catch {
    // Nothing to name: the GM's panel shows only the options.
  }
  return { rooms, overlays, options: { ...settings.options } };
}

export function gmMapsView(state: MapsState): MapsView {
  const dungeons = [...state.dungeons].sort((a, b) => a.position - b.position);
  return {
    activeMapId: state.activeMapId,
    dungeons: dungeons.map((dungeon) => ({
      id: dungeon.id,
      name: dungeon.name,
      position: dungeon.position,
      maps: state.maps
        .filter((map) => map.dungeonId === dungeon.id)
        .sort((a, b) => a.position - b.position)
        .flatMap((map): GmMapView[] => {
          if (map.source === 'DRAWING') {
            const { columns, rows } = gridDimensions(map.width, map.height, map.grid);
            const available = state.drawings.isAvailable(map.drawingRef ?? '');
            return [
              {
                id: map.id,
                name: map.name,
                caption: map.caption,
                position: map.position,
                width: map.width,
                height: map.height,
                columns,
                rows,
                grid: map.grid,
                source: 'DRAWING',
                hasPlayerVersion: false,
                large: false,
                areas: [],
                drawn: gmDrawnView(map, state.drawings),
                originalUrl: drawingAddress(
                  state.campaignId,
                  map.id,
                  renderKey(map, 'gm', state.drawings),
                ),
                // The players' drawing, for the GM's Player view: no picture is uploaded for it.
                playerUrl: available
                  ? `${drawingAddress(state.campaignId, map.id, renderKey(map, 'table', state.drawings))}&variant=player`
                  : null,
                error: available ? null : 'DRAWING_UNAVAILABLE',
              },
            ];
          }
          const original = map.backgroundAssetId
            ? state.assets.get(map.backgroundAssetId)
            : undefined;
          if (!original) return [];
          const player = map.playerAssetId ? state.assets.get(map.playerAssetId) : undefined;
          const { columns, rows } = gridDimensions(map.width, map.height, map.grid);
          return [
            {
              id: map.id,
              name: map.name,
              caption: map.caption,
              position: map.position,
              width: map.width,
              height: map.height,
              columns,
              rows,
              grid: map.grid,
              source: 'IMAGE',
              hasPlayerVersion: player !== undefined,
              large: isLargeImage(map.width, map.height),
              drawn: null,
              areas: state.areas
                .filter((area) => area.mapId === map.id)
                .map((area) => ({
                  id: area.id,
                  name: area.name,
                  column: area.column,
                  row: area.row,
                  width: area.width,
                  height: area.height,
                  hidden: area.hidden,
                })),
              originalUrl: `${imageAddress(state.campaignId, map.id)}?variant=original&k=${fingerprint(original)}`,
              playerUrl: player
                ? `${imageAddress(state.campaignId, map.id)}?variant=player&k=${fingerprint(player)}`
                : null,
              error: null,
            },
          ];
        }),
    })),
  };
}

export function tableMapView(state: MapsState): MapsView {
  const map = state.maps.find((candidate) => candidate.id === state.activeMapId);
  if (map?.source === 'DRAWING') {
    // A drawn map needs no cover: the drawing for the table already leaves a hidden room out (ADR-032).
    const { columns, rows } = gridDimensions(map.width, map.height, map.grid);
    const unavailable = !state.drawings.isAvailable(map.drawingRef ?? '');
    return {
      map: {
        id: map.id,
        caption: map.caption,
        width: map.width,
        height: map.height,
        columns,
        rows,
        grid: map.grid,
        // A broken map has no picture to fetch, and no address that could say which drawing it was.
        imageUrl: unavailable
          ? ''
          : drawingAddress(state.campaignId, map.id, renderKey(map, 'table', state.drawings)),
        covers: [],
        unavailable,
      },
    };
  }
  const served = map
    ? state.assets.get(map.playerAssetId ?? map.backgroundAssetId ?? '')
    : undefined;
  if (!map || !served) return { map: null };
  const { columns, rows } = gridDimensions(map.width, map.height, map.grid);
  return {
    map: {
      id: map.id,
      caption: map.caption,
      width: map.width,
      height: map.height,
      columns,
      rows,
      grid: map.grid,
      imageUrl: `${imageAddress(state.campaignId, map.id)}?k=${fingerprint(served)}`,
      covers: state.areas.filter((area) => area.mapId === map.id && area.hidden).map(coverOf),
      unavailable: false,
    },
  };
}

/**
 * The maps slice. The GM sees every dungeon, map and area. An assigned device sees only the active map,
 * by its caption, with anonymous covers. A device that is still waiting receives nothing at all.
 */
export function mapsModule(deps: {
  campaign: OpenCampaign;
}): StateModule<MapsState, MapsView | undefined> {
  return {
    id: 'maps',
    async load() {
      const campaign = deps.campaign.opened();
      // No campaign open: nothing to draw (ADR-030).
      if (!campaign)
        return {
          dungeons: [],
          maps: [],
          areas: [],
          assets: new Map(),
          activeMapId: null,
          drawings: noDrawings,
          campaignId: '',
        };
      const [dungeons, maps, areas, assets, activeMapId] = await Promise.all([
        campaign.dungeons.list(),
        campaign.maps.list(),
        campaign.areas.list(),
        campaign.assets.list(),
        campaign.table.activeMapId(),
      ]);
      return {
        dungeons,
        maps,
        areas,
        assets: new Map(assets.map((asset) => [asset.id, asset])),
        activeMapId,
        drawings: campaign.drawings,
        campaignId: deps.campaign.campaignId() ?? '',
      };
    },
    filter(state, viewer: Viewer) {
      switch (viewer.kind) {
        case 'GM':
          return gmMapsView(state);
        case 'DEVICE':
          return tableMapView(state);
        case 'WAITING':
          return undefined;
      }
    },
  };
}
