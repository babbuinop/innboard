import type { Api } from '@innboard/client';
import type { GmDungeon, GmMap, GmTokensModule } from '@innboard/contracts';
import { initialGrid } from '@innboard/domain';
import {
  cellCenter,
  cellRectToWorld,
  rectAt,
  type Cell,
  type GridConfig,
  type MapModel,
  type TokenModel,
} from '@innboard/map-engine';

/**
 * Whether a picture map still has the grid it started with: nothing records that a grid was calibrated, so a grid
 * left as it was made counts as not done. A grid switched off was a choice, and a drawing brings its own.
 */
export function needsCalibration(map: GmMap): boolean {
  if (map.source === 'DRAWING') return false;
  const start = initialGrid(map.width, map.height);
  return (
    map.grid.enabled &&
    map.grid.cellSize === start.cellSize &&
    map.grid.offsetX === start.offsetX &&
    map.grid.offsetY === start.offsetY
  );
}

/** A drawing's own rooms, or the areas drawn on a picture. */
export const roomCount = (map: GmMap): number => (map.drawn?.rooms ?? map.areas).length;

/** The tokens on one map as the GM draws them: every one of them, hidden ones dimmed, and each may be dragged. */
export function gmTokensOnMap(
  tokens: GmTokensModule | null | undefined,
  mapId: string,
): TokenModel[] {
  return (tokens?.instances ?? [])
    .filter((instance) => instance.mapId === mapId)
    .flatMap((instance) => {
      const definition = tokens?.definitions.find((d) => d.id === instance.definitionId);
      if (!definition) return [];
      return [
        {
          id: instance.id,
          label: instance.label,
          glyph: definition.glyph,
          color: definition.color,
          column: instance.column,
          row: instance.row,
          hidden: instance.hidden,
          movable: true,
        },
      ];
    });
}

/**
 * What a drop on the GM's map does: the server moves the token; a refusal shows the usual error banner and the token
 * goes back to where the server says it is.
 */
export function tokenMover(api: Api, act: (action: () => Promise<unknown>) => Promise<void>) {
  return (id: string, column: number, row: number) =>
    api.patchToken(id, { column, row }).then(
      () => true,
      (failure: unknown) => {
        void act(() => Promise.reject(failure));
        return false;
      },
    );
}

const gridOf = (map: GmMap): GridConfig => ({
  originX: map.grid.offsetX,
  originY: map.grid.offsetY,
  cellSize: map.grid.cellSize,
});

/**
 * Where the GM's map answers a click: the drawing's own rooms on a drawn map, otherwise the areas where the
 * calibrated grid puts them.
 */
function areaTargets(map: GmMap): NonNullable<MapModel['tapTargets']> {
  if (map.drawn) {
    return map.drawn.rooms.flatMap((room) => room.rects.map((rect) => ({ ...rect, id: room.id })));
  }
  const grid = gridOf(map);
  return map.areas.map((area) => ({ ...cellRectToWorld(grid, area), id: area.id }));
}

/** The room the keyboard's cursor is in: the one a click in the middle of its square would reach. */
export function roomOn(
  map: GmMap,
  square: Cell,
): { id: string; name: string; hidden: boolean } | null {
  const target = rectAt(areaTargets(map), cellCenter(gridOf(map), square));
  if (!target) return null;
  const room = map.drawn?.rooms.find((candidate) => candidate.id === target.id);
  if (room) return { id: room.id, name: room.label, hidden: !room.revealed };
  const area = map.areas.find((candidate) => candidate.id === target.id);
  return area ? { id: area.id, name: area.name, hidden: area.hidden } : null;
}

/** What a click on a room asks of the server: show what is hidden, hide what is shown. */
export function areaToggle(api: Api, map: GmMap, id: string): (() => Promise<unknown>) | null {
  if (map.drawn) {
    const room = map.drawn.rooms.find((candidate) => candidate.id === id);
    return room ? () => api.patchDrawn(map.id, { revealed: { [id]: !room.revealed } }) : null;
  }
  const area = map.areas.find((candidate) => candidate.id === id);
  return area ? () => api.patchArea(id, { hidden: !area.hidden }) : null;
}

/**
 * The map on the table as Session mode shows it to the GM (DESIGN_SYSTEM §9.4.1): the GM's own view, or the map as
 * the players see it, with their picture, what is hidden covered and no hidden token. Rooms answer a click in both.
 */
export function sessionMapModel(
  map: GmMap,
  tokens: GmTokensModule | null,
  playerView: boolean,
): MapModel {
  const own: MapModel = {
    id: map.id,
    imageUrl: map.originalUrl,
    width: map.width,
    height: map.height,
    grid: map.grid,
    columns: map.columns,
    rows: map.rows,
    areas: map.areas,
    tapTargets: areaTargets(map),
    tokens: gmTokensOnMap(tokens, map.id),
  };
  if (!playerView) return own;
  return {
    ...own,
    imageUrl: map.playerUrl ?? map.originalUrl,
    areas: [],
    covers: map.areas
      .filter((area) => area.hidden)
      .map(({ column, row, width, height }) => ({ column, row, width, height })),
    tokens: gmTokensOnMap(tokens, map.id).filter((token) => !token.hidden),
  };
}

/** Changes whenever a map comes or goes: what asks again which drawings are still free. */
export const mapsVersion = (dungeons: ReadonlyArray<GmDungeon>): string =>
  dungeons.flatMap((dungeon) => dungeon.maps.map((map) => map.id)).join(',');
