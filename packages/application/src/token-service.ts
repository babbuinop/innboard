import {
  authorizeMove,
  createDefinition,
  DomainError,
  gridDimensions,
  MAX_INSTANCES_PER_MAP,
  moveInstance,
  placeInstances,
  setInstanceHidden,
  spawnOnGrid,
  updateDefinition,
  type GameMap,
  type TokenActor,
  type TokenDefinition,
  type TokenInstance,
} from '@innboard/domain';
import type { CampaignScope, OpenCampaign } from './open-campaign.js';
import type { Clock, IdGenerator } from './ports.js';
import type { StateBus } from './state-bus.js';

export interface TokenServiceDeps {
  /** The open campaign's token definitions, placements, maps, active map and unit of work. */
  campaign: OpenCampaign;
  ids: IdGenerator;
  clock: Clock;
  bus: StateBus;
}

/**
 * Token definitions, their numbered instances on a map, and the moves (ADR-018, ADR-026). Tokens are
 * position only. Who may move what is decided by `authorizeMove` from an actor built out of the
 * session; this service never reads a character or a class from a request.
 */
export class TokenService {
  constructor(private readonly deps: TokenServiceDeps) {}

  private get campaign(): CampaignScope {
    return this.deps.campaign.current();
  }

  private get now(): Date {
    return this.deps.clock.now();
  }

  // ---- definitions ----------------------------------------------------------------------------

  async createDefinition(input: {
    name: unknown;
    glyph?: unknown;
    color?: unknown;
    nameOnTv?: boolean;
  }): Promise<TokenDefinition> {
    const definition = createDefinition({ id: this.deps.ids.next(), ...input }, this.now);
    await this.campaign.definitions.insert(definition);
    this.deps.bus.commit();
    return definition;
  }

  async updateDefinition(
    id: string,
    patch: { name?: unknown; glyph?: unknown; color?: unknown; nameOnTv?: unknown },
  ): Promise<TokenDefinition> {
    const next = updateDefinition(await this.requireDefinition(id), patch, this.now);
    await this.campaign.definitions.update(next);
    this.deps.bus.commit();
    return next;
  }

  /** Deletes the definition and every instance of it. A player character's token goes with its character only. */
  async deleteDefinition(id: string): Promise<void> {
    const definition = await this.requireDefinition(id);
    if (definition.characterId !== null) {
      throw new DomainError('BUSINESS_RULE_VIOLATION', {
        details: [{ code: 'IS_PLAYER_CHARACTER' }],
      });
    }
    await this.campaign.definitions.delete(id);
    this.deps.bus.commit();
  }

  // ---- instances ------------------------------------------------------------------------------

  /** Puts `count` numbered instances of one definition on a map. All of them, or none. */
  async place(
    mapId: string,
    request: {
      definitionId: string;
      column?: unknown;
      row?: unknown;
      hidden?: boolean;
      count?: unknown;
    },
  ): Promise<TokenInstance[]> {
    const map = await this.requireMap(mapId);
    const square = this.squareFor(map, request);
    const placed = await this.campaign.uow.run(async () => {
      const definition = await this.requireDefinition(request.definitionId);
      const { columns, rows } = gridDimensions(map.width, map.height, map.grid);
      const result = placeInstances(
        definition,
        { ...request, ...square },
        {
          mapId: map.id,
          columns,
          rows,
          alreadyOnMap: await this.campaign.instances.countOnMapForDefinition(
            map.id,
            definition.id,
          ),
          nextId: () => this.deps.ids.next(),
        },
        this.now,
      );
      const onMap = await this.campaign.instances.countOnMap(map.id);
      if (onMap + result.instances.length > MAX_INSTANCES_PER_MAP) {
        throw new DomainError('BUSINESS_RULE_VIOLATION', {
          details: [{ code: 'TOO_MANY_TOKENS', params: { max: MAX_INSTANCES_PER_MAP } }],
        });
      }
      await this.campaign.definitions.update(result.definition);
      for (const instance of result.instances) await this.campaign.instances.insert(instance);
      return result.instances;
    });
    this.deps.bus.commit();
    return placed;
  }

  /** The GM changes where an instance is and whether the table can see it. */
  async updateInstance(
    id: string,
    patch: { column?: unknown; row?: unknown; hidden?: unknown },
  ): Promise<TokenInstance> {
    const current = await this.requireInstance(id);
    const map = await this.requireMap(current.mapId);
    let next = current;
    if (patch.column !== undefined || patch.row !== undefined) {
      next = moveInstance(
        next,
        { column: patch.column ?? next.column, row: patch.row ?? next.row },
        gridDimensions(map.width, map.height, map.grid),
        this.now,
      );
    }
    if (patch.hidden !== undefined) {
      if (typeof patch.hidden !== 'boolean') {
        throw new DomainError('VALIDATION_ERROR', {
          details: [{ field: 'hidden', code: 'INVALID' }],
        });
      }
      next = setInstanceHidden(next, patch.hidden, this.now);
    }
    await this.campaign.instances.update(next);
    this.deps.bus.commit();
    return next;
  }

  async deleteInstance(id: string): Promise<void> {
    await this.requireInstance(id);
    await this.campaign.instances.delete(id);
    this.deps.bus.commit();
  }

  // ---- moving during play ---------------------------------------------------------------------

  /**
   * A move asked for during play. `actor` comes from the session of the connection that asked, and the
   * instance is looked up here: the request carries only an instance id and a square.
   */
  async move(
    actor: TokenActor,
    instanceId: string,
    to: { column: unknown; row: unknown },
  ): Promise<void> {
    const instance = await this.campaign.instances.findById(instanceId);
    const definition = instance
      ? await this.campaign.definitions.findById(instance.definitionId)
      : null;
    const target = instance && definition ? { instance, definition } : null;
    const allowed = authorizeMove(actor, target, await this.campaign.table.activeMapId());

    const map = await this.requireMap(allowed.instance.mapId);
    const next = moveInstance(
      allowed.instance,
      to,
      gridDimensions(map.width, map.height, map.grid),
      this.now,
    );
    // Dropping a token where it already is changes nothing, so it announces nothing.
    if (next.column === allowed.instance.column && next.row === allowed.instance.row) return;
    await this.campaign.instances.update(next);
    this.deps.bus.commit();
  }

  // ---- helpers --------------------------------------------------------------------------------

  /**
   * The square a placement starts from. A request without one puts the tokens on the spawn square of a drawn map's
   * drawing (ADR-032), as the calibrated grid sees it; anywhere else, or with only half a square, it is refused when the
   * request is checked.
   */
  private squareFor(
    map: GameMap,
    request: { column?: unknown; row?: unknown },
  ): { column: unknown; row: unknown } {
    if (request.column === undefined && request.row === undefined && map.drawingRef !== null) {
      const geometry = this.campaign.drawings.describe(map.drawingRef);
      return spawnOnGrid(geometry.spawn, geometry.squareSize, map);
    }
    return { column: request.column, row: request.row };
  }

  private async requireDefinition(id: string): Promise<TokenDefinition> {
    const definition = await this.campaign.definitions.findById(id);
    if (!definition)
      throw new DomainError('NOT_FOUND', { details: [{ field: 'definitionId', code: 'UNKNOWN' }] });
    return definition;
  }

  private async requireInstance(id: string): Promise<TokenInstance> {
    const instance = await this.campaign.instances.findById(id);
    if (!instance) throw new DomainError('NOT_FOUND');
    return instance;
  }

  private async requireMap(id: string): Promise<GameMap> {
    const map = await this.campaign.maps.findById(id);
    if (!map) throw new DomainError('NOT_FOUND');
    return map;
  }
}
