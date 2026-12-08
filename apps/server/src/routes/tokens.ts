import type { FastifyInstance } from 'fastify';
import {
  createDefinitionRequestSchema,
  createdResponseSchema,
  gmTokensModuleSchema,
  patchDefinitionRequestSchema,
  patchInstanceRequestSchema,
  placedTokensResponseSchema,
  placeTokensRequestSchema,
  singleResponse,
} from '@innboard/contracts';
import { requireGm, resolveContext } from '../auth.js';
import { parseBody, type RouteDeps } from './support.js';

const gmTokensResponseSchema = singleResponse(gmTokensModuleSchema);

/**
 * Token definitions and their numbered instances (API §14.12, ADR-018, ADR-026). Everything here is the GM's.
 * The table never asks for tokens: it receives the visible ones in its filtered snapshot, and moves one over
 * the realtime connection, where the server knows who is asking.
 */
export function registerTokenRoutes(app: FastifyInstance, deps: RouteDeps): void {
  const gm = async (request: { raw: Parameters<typeof resolveContext>[1] }) =>
    requireGm(await resolveContext(deps.auth, request.raw));

  app.get('/token-definitions', async (request, reply) => {
    await gm(request);
    const snapshot = deps.snapshots.project(await deps.snapshots.load(), { kind: 'GM' }, 'gm');
    reply.header('cache-control', 'no-store');
    return gmTokensResponseSchema.parse({
      data: gmTokensModuleSchema.parse(snapshot.modules.tokens),
    });
  });

  app.post('/token-definitions', async (request, reply) => {
    await gm(request);
    const definition = await deps.tokenService.createDefinition(
      parseBody(createDefinitionRequestSchema, request.body),
    );
    return reply.status(201).send(createdResponseSchema.parse({ data: { id: definition.id } }));
  });

  app.patch<{ Params: { id: string } }>('/token-definitions/:id', async (request, reply) => {
    await gm(request);
    await deps.tokenService.updateDefinition(
      request.params.id,
      parseBody(patchDefinitionRequestSchema, request.body),
    );
    return reply.status(204).send();
  });

  app.delete<{ Params: { id: string } }>('/token-definitions/:id', async (request, reply) => {
    await gm(request);
    await deps.tokenService.deleteDefinition(request.params.id);
    return reply.status(204).send();
  });

  // ---- instances ------------------------------------------------------------------------------
  app.post<{ Params: { id: string } }>('/maps/:id/tokens', async (request, reply) => {
    await gm(request);
    const placed = await deps.tokenService.place(
      request.params.id,
      parseBody(placeTokensRequestSchema, request.body),
    );
    return reply
      .status(201)
      .send(
        placedTokensResponseSchema.parse({ data: { ids: placed.map((instance) => instance.id) } }),
      );
  });

  app.patch<{ Params: { id: string } }>('/map-tokens/:id', async (request, reply) => {
    await gm(request);
    await deps.tokenService.updateInstance(
      request.params.id,
      parseBody(patchInstanceRequestSchema, request.body),
    );
    return reply.status(204).send();
  });

  app.delete<{ Params: { id: string } }>('/map-tokens/:id', async (request, reply) => {
    await gm(request);
    await deps.tokenService.deleteInstance(request.params.id);
    return reply.status(204).send();
  });
}
