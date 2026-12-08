import type { FastifyInstance } from 'fastify';
import {
  sessionResponseSchema,
  sessionsResponseSchema,
  updateSessionRequestSchema,
} from '@innboard/contracts';
import { requireGm, resolveContext } from '../auth.js';
import { parseBody, type RouteDeps } from './support.js';

/** The GM's sessions (API §13a): browse, title, notes, delete. Every route is the GM's, refused before anything is read. */
export function registerSessionRecordRoutes(app: FastifyInstance, deps: RouteDeps): void {
  const gm = async (request: { raw: Parameters<typeof resolveContext>[1] }) =>
    requireGm(await resolveContext(deps.auth, request.raw));

  app.get('/sessions', async (request, reply) => {
    await gm(request);
    reply.header('cache-control', 'no-store');
    return sessionsResponseSchema.parse({ data: await deps.sessionRecords.list() });
  });

  app.get<{ Params: { id: string } }>('/sessions/:id', async (request, reply) => {
    await gm(request);
    reply.header('cache-control', 'no-store');
    return sessionResponseSchema.parse({ data: await deps.sessionRecords.read(request.params.id) });
  });

  app.put<{ Params: { id: string } }>('/sessions/:id', async (request, reply) => {
    await gm(request);
    await deps.sessionRecords.update(
      request.params.id,
      parseBody(updateSessionRequestSchema, request.body),
    );
    return reply.status(204).send();
  });

  app.delete<{ Params: { id: string } }>('/sessions/:id', async (request, reply) => {
    await gm(request);
    await deps.sessionRecords.delete(request.params.id);
    return reply.status(204).send();
  });
}
