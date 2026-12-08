import { instanceLabel, type TokenDefinition, type TokenInstance } from '@innboard/domain';
import type { OpenCampaign } from './open-campaign.js';
import type { StateModule, Viewer } from './snapshot.js';

export interface TokensState {
  definitions: readonly TokenDefinition[];
  instances: readonly TokenInstance[];
  activeMapId: string | null;
  /** Which character each device holds, so a phone can be told which token is its own. */
  characterOfDevice: ReadonlyMap<string, string | null>;
}

export interface GmTokenDefinitionView {
  id: string;
  name: string;
  glyph: string;
  color: string;
  /** Set for a player character's token. */
  characterId: string | null;
  /** Whether the TV writes this definition's name under its visible instances. */
  nameOnTv: boolean;
  /** How many placements it has, over every map. */
  placed: number;
}

export interface GmTokenInstanceView {
  id: string;
  definitionId: string;
  mapId: string;
  number: number;
  label: string;
  column: number;
  row: number;
  hidden: boolean;
}

/** What a token looks like to the table. Nothing here says what it is made from. */
export interface TableTokenView {
  id: string;
  label: string;
  glyph: string;
  color: string;
  column: number;
  row: number;
  /** True only for the token of the character this phone holds. */
  own: boolean;
  /** The name written under the token: a PC's on a TV and the tablet, and an NPC's on a TV only when the GM switched it on. */
  name?: string;
  /** Set for the tablet only: whether it may drag this token. `authorizeMove` is the rule (ADR-034). */
  movable?: boolean;
}

export type TokensView =
  | { definitions: GmTokenDefinitionView[]; instances: GmTokenInstanceView[] }
  | { tokens: TableTokenView[] };

export function gmTokensView(state: TokensState): TokensView {
  const definitions = new Map(state.definitions.map((definition) => [definition.id, definition]));
  const placed = new Map<string, number>();
  for (const instance of state.instances)
    placed.set(instance.definitionId, (placed.get(instance.definitionId) ?? 0) + 1);
  return {
    definitions: state.definitions.map((definition) => ({
      id: definition.id,
      name: definition.name,
      glyph: definition.glyph,
      color: definition.color,
      characterId: definition.characterId,
      nameOnTv: definition.nameOnTv,
      placed: placed.get(definition.id) ?? 0,
    })),
    instances: state.instances.flatMap((instance) => {
      const definition = definitions.get(instance.definitionId);
      if (!definition) return [];
      return [
        {
          id: instance.id,
          definitionId: instance.definitionId,
          mapId: instance.mapId,
          number: instance.number,
          label: instanceLabel(definition, instance),
          column: instance.column,
          row: instance.row,
          hidden: instance.hidden,
        },
      ];
    }),
  };
}

/**
 * The visible instances on the map the table is showing, and nothing else: not the hidden ones (not even
 * how many there are), not other maps, not definitions, numbers or characters (ADR-026). A TV is also told
 * which tokens are player characters, by the name it writes under them (DESIGN_SYSTEM §9.7.1), and the
 * tablet which of them it may move (ADR-034).
 */
export function tableTokensView(
  state: TokensState,
  viewer: { deviceClass: string; deviceId: string },
): TokensView {
  const definitions = new Map(state.definitions.map((definition) => [definition.id, definition]));
  const heldCharacter =
    viewer.deviceClass === 'PLAYER' ? (state.characterOfDevice.get(viewer.deviceId) ?? null) : null;
  const visible = state.instances.filter(
    (instance) => !instance.hidden && instance.mapId === state.activeMapId,
  );
  // The table counts the copies it can see (1, 2, 3 ...), not the stored number: a stored number
  // such as "Goblin 3" would say that two others exist, hidden, elsewhere or deleted.
  const shownNumber = new Map<string, number>();
  const counted = new Map<string, number>();
  for (const instance of [...visible].sort((a, b) => a.number - b.number)) {
    const next = (counted.get(instance.definitionId) ?? 0) + 1;
    counted.set(instance.definitionId, next);
    shownNumber.set(instance.id, next);
  }
  const onTv = viewer.deviceClass === 'DISPLAY';
  return {
    tokens: visible.flatMap((instance) => {
      const definition = definitions.get(instance.definitionId);
      if (!definition) return [];
      return [
        {
          id: instance.id,
          // A TV is told an NPC's name only when the GM switched it on: otherwise its label is the bare number.
          label:
            onTv && definition.characterId === null && !definition.nameOnTv
              ? String(shownNumber.get(instance.id) ?? 1)
              : instanceLabel(definition, {
                  ...instance,
                  number: shownNumber.get(instance.id) ?? 1,
                }),
          glyph: definition.glyph,
          color: definition.color,
          column: instance.column,
          row: instance.row,
          own: heldCharacter !== null && definition.characterId === heldCharacter,
          // A PC's definition is named by its character (ADR-026).
          ...(((viewer.deviceClass === 'DISPLAY' || viewer.deviceClass === 'INTERACTIVE') &&
            definition.characterId !== null) ||
          (onTv && definition.nameOnTv)
            ? { name: definition.name }
            : {}),
          ...(viewer.deviceClass === 'INTERACTIVE'
            ? { movable: definition.characterId !== null }
            : {}),
        },
      ];
    }),
  };
}

/** The tokens slice. The GM sees everything; an assigned device sees the visible tokens of the active map. */
export function tokensModule(deps: {
  campaign: OpenCampaign;
}): StateModule<TokensState, TokensView | undefined> {
  return {
    id: 'tokens',
    async load() {
      const campaign = deps.campaign.opened();
      // No campaign open: no tokens (ADR-030).
      if (!campaign)
        return { definitions: [], instances: [], activeMapId: null, characterOfDevice: new Map() };
      const [definitions, instances, activeMapId, holds] = await Promise.all([
        campaign.definitions.list(),
        campaign.instances.list(),
        campaign.table.activeMapId(),
        campaign.holds.list(),
      ]);
      return {
        definitions,
        instances,
        activeMapId,
        characterOfDevice: new Map(holds.map((hold) => [hold.deviceId, hold.characterId])),
      };
    },
    filter(state, viewer: Viewer) {
      switch (viewer.kind) {
        case 'GM':
          return gmTokensView(state);
        case 'DEVICE':
          return tableTokensView(state, viewer);
        case 'WAITING':
          return undefined;
      }
    },
  };
}
