import type { FastifyInstance } from 'fastify';
import {
  gmMapsModuleSchema,
  activeMapRequestSchema,
  createAreaRequestSchema,
  createDrawnMapRequestSchema,
  createdResponseSchema,
  createDungeonRequestSchema,
  createMapQuerySchema,
  gmMapsResponseSchema,
  imageVariantSchema,
  patchAreaRequestSchema,
  patchDrawnRequestSchema,
  patchDungeonRequestSchema,
  packDrawingsResponseSchema,
  patchMapRequestSchema,
} from '@innboard/contracts';
import { DomainError } from '@innboard/domain';
import { requireGm, resolveContext } from '../auth.js';
import { imageBody, parseBody, type RouteDeps } from './support.js';

const CACHE_FOR_A_YEAR = 'private, max-age=31536000, immutable';

/** Maps, dungeons, areas, the active map and the image download (API §14). */
export function registerMapRoutes(app: FastifyInstance, deps: RouteDeps): void {
  const gm = async (request: { raw: Parameters<typeof resolveContext>[1] }) =>
    requireGm(await resolveContext(deps.auth, request.raw));

  const view = async () => {
    const snapshot = deps.snapshots.project(await deps.snapshots.load(), { kind: 'GM' }, 'gm');
    return gmMapsModuleSchema.parse(snapshot.modules.maps);
  };

  app.get('/maps', async (request, reply) => {
    await gm(request);
    reply.header('cache-control', 'no-store');
    return gmMapsResponseSchema.parse({ data: await view() });
  });

  // ---- dungeons -----------------------------------------------------------------------------
  app.post('/dungeons', async (request, reply) => {
    await gm(request);
    const { name } = parseBody(createDungeonRequestSchema, request.body);
    const dungeon = await deps.maps.createDungeon(name);
    return reply.status(201).send(createdResponseSchema.parse({ data: { id: dungeon.id } }));
  });

  app.patch<{ Params: { id: string } }>('/dungeons/:id', async (request, reply) => {
    await gm(request);
    await deps.maps.updateDungeon(
      request.params.id,
      parseBody(patchDungeonRequestSchema, request.body),
    );
    return reply.status(204).send();
  });

  app.delete<{ Params: { id: string } }>('/dungeons/:id', async (request, reply) => {
    await gm(request);
    await deps.maps.deleteDungeon(request.params.id);
    return reply.status(204).send();
  });

  // ---- maps ---------------------------------------------------------------------------------
  app.post('/maps', async (request, reply) => {
    await gm(request);
    const query = parseBody(createMapQuerySchema, request.query);
    const map = await deps.maps.createMapFromImage({
      bytes: imageBody(request),
      name: query.name,
      dungeonId: query.dungeonId,
      caption: query.caption,
    });
    return reply.status(201).send(createdResponseSchema.parse({ data: { id: map.id } }));
  });

  // The drawings the open campaign's pack provides, and which a map already uses: what the studio's "Add drawn map" offers.
  app.get('/drawings', async (request, reply) => {
    await gm(request);
    reply.header('cache-control', 'no-store');
    return packDrawingsResponseSchema.parse({ data: await deps.maps.listDrawings() });
  });

  // A drawn map is made from one of the open campaign's drawings (ADR-032): the studio's control calls this.
  app.post('/maps/drawn', async (request, reply) => {
    await gm(request);
    const body = parseBody(createDrawnMapRequestSchema, request.body);
    const map = await deps.maps.createDrawnMap(body);
    return reply.status(201).send(createdResponseSchema.parse({ data: { id: map.id } }));
  });

  app.patch<{ Params: { id: string } }>('/maps/:id', async (request, reply) => {
    await gm(request);
    await deps.maps.updateMap(request.params.id, parseBody(patchMapRequestSchema, request.body));
    return reply.status(204).send();
  });

  // Rooms revealed or hidden, overlays and display options of a drawn map, in one command (ADR-032). Acknowledged
  // like a reveal: 204 once saved, and every screen is redrawn from the snapshot that follows.
  app.patch<{ Params: { id: string } }>('/maps/:id/drawn', async (request, reply) => {
    await gm(request);
    await deps.maps.updateDrawn(
      request.params.id,
      parseBody(patchDrawnRequestSchema, request.body),
    );
    return reply.status(204).send();
  });

  app.put<{ Params: { id: string } }>('/maps/:id/image', async (request, reply) => {
    await gm(request);
    await deps.maps.replaceImage(request.params.id, imageBody(request));
    return reply.status(204).send();
  });

  app.put<{ Params: { id: string } }>('/maps/:id/player-asset', async (request, reply) => {
    await gm(request);
    await deps.maps.setPlayerImage(request.params.id, imageBody(request));
    return reply.status(204).send();
  });

  app.delete<{ Params: { id: string } }>('/maps/:id/player-asset', async (request, reply) => {
    await gm(request);
    await deps.maps.removePlayerImage(request.params.id);
    return reply.status(204).send();
  });

  app.delete<{ Params: { id: string } }>('/maps/:id', async (request, reply) => {
    await gm(request);
    await deps.maps.deleteMap(request.params.id);
    return reply.status(204).send();
  });

  // ---- areas --------------------------------------------------------------------------------
  app.post<{ Params: { id: string } }>('/maps/:id/areas', async (request, reply) => {
    await gm(request);
    const area = await deps.maps.createArea(
      request.params.id,
      parseBody(createAreaRequestSchema, request.body),
    );
    return reply.status(201).send(createdResponseSchema.parse({ data: { id: area.id } }));
  });

  app.patch<{ Params: { id: string } }>('/map-areas/:id', async (request, reply) => {
    await gm(request);
    await deps.maps.updateArea(request.params.id, parseBody(patchAreaRequestSchema, request.body));
    return reply.status(204).send();
  });

  app.delete<{ Params: { id: string } }>('/map-areas/:id', async (request, reply) => {
    await gm(request);
    await deps.maps.deleteArea(request.params.id);
    return reply.status(204).send();
  });

  // ---- what the table shows -------------------------------------------------------------------
  app.put('/table/map', async (request, reply) => {
    await gm(request);
    await deps.maps.setActiveMap(parseBody(activeMapRequestSchema, request.body).mapId);
    return reply.status(204).send();
  });

  // ---- a drawn map's picture --------------------------------------------------------------------
  // The GM gets any drawn map, in the GM's drawing or, with `variant=player`, in the table's; a table device gets the
  // table's drawing of the active one, whatever it asks for. The key in the address only tells a client when to fetch
  // again: it grants nothing. Every refusal, and a drawing that cannot be drawn for the table, answers as a plain
  // "not found" (ADR-032).
  app.get<{ Params: { id: string }; Querystring: { variant?: string } }>(
    '/maps/:id/drawing.svg',
    async (request, reply) => {
      const context = await resolveContext(deps.auth, request.raw);
      const allowed = context.isGm || context.device?.status === 'ASSIGNED';
      if (!allowed) throw new DomainError('NOT_FOUND');
      const variant = imageVariantSchema.catch('original').parse(request.query.variant);
      let svg: string;
      try {
        svg = await deps.maps.drawingFor(request.params.id, { gm: context.isGm, variant });
      } catch (error) {
        if (!context.isGm) throw new DomainError('NOT_FOUND');
        throw error;
      }
      return reply
        .header('content-type', 'image/svg+xml; charset=utf-8')
        .header('cache-control', 'private, no-store')
        .header('x-content-type-options', 'nosniff')
        .header(
          'content-security-policy',
          "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
        )
        .send(svg);
    },
  );

  // ---- the image ----------------------------------------------------------------------------
  // The GM may fetch any map in either version. Everyone else: only the active map, only the version a
  // player may see, and only if the GM has set the device up. Every other case is a plain "not found".
  app.get<{ Params: { id: string }; Querystring: { variant?: string } }>(
    '/maps/:id/image',
    async (request, reply) => {
      const context = await resolveContext(deps.auth, request.raw);
      const allowed = context.isGm || context.device?.status === 'ASSIGNED';
      if (!allowed) throw new DomainError('NOT_FOUND');

      const variant = imageVariantSchema.catch('original').parse(request.query.variant);
      const asset = await deps.maps.imageFor(
        request.params.id,
        context.isGm ? { gm: true, variant } : { gm: false },
      );
      const file = await deps.campaignFiles().open(asset.storageKey);
      if (!file) throw new DomainError('NOT_FOUND');

      return reply
        .header('content-type', asset.mimeType)
        .header('content-length', file.size)
        .header('cache-control', CACHE_FOR_A_YEAR)
        .header('x-content-type-options', 'nosniff')
        .send(file.stream);
    },
  );
}
