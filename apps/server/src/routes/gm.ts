import type { FastifyInstance } from 'fastify';
import { gmSessionRequestSchema } from '@innboard/contracts';
import { DomainError } from '@innboard/domain';
import { resolveContext } from '../auth.js';
import { GM_COOKIE, serializeCookie } from '../cookies.js';
import { parseBody, remoteKey, type RouteDeps } from './support.js';

/** Getting into the GM console from another browser with the key (API §17.8, ADR-024). */
export function registerGmRoutes(app: FastifyInstance, deps: RouteDeps): void {
  const exchange = (key: unknown, remote: string): string => {
    if (!deps.limiters.secrets.allow(remote)) throw new DomainError('RATE_LIMITED');
    if (!deps.gm.keyIsRight(key))
      throw new DomainError('UNAUTHORIZED', { details: [{ code: 'gm-key' }] });
    // A session cookie: it ends with the browser, and with the server, which keeps it in memory only.
    return serializeCookie(GM_COOKIE, deps.gm.createSession());
  };

  app.post('/api/v1/gm/session', async (request, reply) => {
    const { key } = parseBody(gmSessionRequestSchema, request.body);
    reply.header('set-cookie', exchange(key, remoteKey(request)));
    return reply.status(204).send();
  });

  // The link behind "another GM screen": exchanges the key and redirects WITHOUT it, so it does not
  // stay in the address bar or the history. The logger drops query strings as well.
  app.get('/gm', async (request, reply) => {
    reply.header('cache-control', 'no-store');
    const { key } = request.query as { key?: unknown };
    if (typeof key === 'string') {
      reply.header('set-cookie', exchange(key, remoteKey(request)));
      return reply.redirect('/gm/');
    }
    if (!(await resolveContext(deps.auth, request.raw)).isGm) {
      throw new DomainError('FORBIDDEN', { details: [{ code: 'gm-key' }] });
    }
    return reply.redirect('/gm/');
  });
}
