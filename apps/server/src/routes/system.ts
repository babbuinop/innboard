import type { FastifyInstance } from 'fastify';
import { healthResponseSchema, systemInfoResponseSchema } from '@innboard/contracts';
import { requireGm, resolveContext } from '../auth.js';
import type { RouteDeps } from './support.js';

/** System endpoints (API §7). Responses are parsed against the shared contracts before they leave. */
export function registerSystemRoutes(app: FastifyInstance, deps: RouteDeps): void {
  app.get('/api/v1/health', async () =>
    healthResponseSchema.parse({ data: await deps.system.health() }),
  );

  // Desktop only (API §7.2): the GM's own computer, or a GM session.
  app.get('/api/v1/system/info', async (request) => {
    requireGm(await resolveContext(deps.auth, request.raw));
    return systemInfoResponseSchema.parse({ data: deps.system.info() });
  });
}
