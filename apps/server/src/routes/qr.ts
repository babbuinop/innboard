import type { FastifyInstance } from 'fastify';
import { qrResponseSchema } from '@innboard/contracts';
import { requireGm, resolveContext } from '../auth.js';
import { qr } from '../qr.js';
import { publicBase, type RouteDeps } from './support.js';

/**
 * QR codes (API §17.7). The data is returned as SVG path data and drawn by the client without any
 * library and without `innerHTML`. Codes that carry a secret are GM-only and never cached.
 */
export function registerQrRoutes(app: FastifyInstance, deps: RouteDeps): void {
  // No secret: a waiting TV draws it so a phone can open /join.
  app.get('/api/v1/join-qr/generic', async (request, reply) => {
    const url = `${publicBase(request, deps)}/join`;
    reply.header('cache-control', 'no-store');
    return qrResponseSchema.parse({ data: { url, qr: qr(url) } });
  });

  // Single use, five minutes; a new one replaces the previous.
  app.post('/api/v1/join-qr/tablet', async (request, reply) => {
    requireGm(await resolveContext(deps.auth, request.raw));
    const base = publicBase(request, deps);
    const { token, expiresAt } = deps.tokens.createTabletToken();
    const url = `${base}/join?t=${encodeURIComponent(token)}`;
    reply.header('cache-control', 'no-store');
    return qrResponseSchema.parse({
      data: { url, qr: qr(url), expiresAt: expiresAt.toISOString() },
    });
  });

  // Opens the GM console on another screen: the key itself. Show it only to a device you trust.
  app.get('/api/v1/join-qr/gm', async (request, reply) => {
    requireGm(await resolveContext(deps.auth, request.raw));
    const url = `${publicBase(request, deps)}/gm?key=${encodeURIComponent(deps.gm.key)}`;
    reply.header('cache-control', 'no-store');
    return qrResponseSchema.parse({ data: { url, qr: qr(url) } });
  });
}
