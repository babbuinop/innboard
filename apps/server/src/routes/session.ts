import type { FastifyInstance } from 'fastify';
import { networkResponseSchema, sessionStateResponseSchema } from '@innboard/contracts';
import { requireGm, resolveContext } from '../auth.js';
import type { RouteDeps } from './support.js';

/** Start and End session, and the addresses a session would use (API §7.3, §7.4). */
export function registerSessionRoutes(app: FastifyInstance, deps: RouteDeps): void {
  const state = () =>
    sessionStateResponseSchema.parse({
      data: { mode: deps.session.mode(), addresses: [...deps.session.addresses()] },
    });

  app.post('/api/v1/session/start', async (request) => {
    requireGm(await resolveContext(deps.auth, request.raw));
    await deps.campaigns.between(() => deps.session.start());
    return state();
  });

  app.post('/api/v1/session/stop', async (request) => {
    requireGm(await resolveContext(deps.auth, request.raw));
    await deps.session.stop();
    return state();
  });

  app.get('/api/v1/system/network', async (request, reply) => {
    requireGm(await resolveContext(deps.auth, request.raw));
    const running = deps.session.addresses();
    const addresses = (running.length > 0 ? running : deps.candidates()).map(
      ({ address, port }) => ({
        address,
        port,
        protocol: 'http' as const,
      }),
    );
    reply.header('cache-control', 'no-store');
    return networkResponseSchema.parse({
      data: { addresses, lanEnabled: deps.session.mode() === 'SESSION' },
    });
  });
}
