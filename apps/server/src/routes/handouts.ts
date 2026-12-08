import type { FastifyInstance } from 'fastify';
import {
  createDocumentHandoutRequestSchema,
  createdResponseSchema,
  createPictureHandoutQuerySchema,
  gmHandoutsModuleSchema,
  gmHandoutsResponseSchema,
  patchHandoutRequestSchema,
  showHandoutRequestSchema,
} from '@innboard/contracts';
import { DomainError, HANDOUT_TRANSITIONS, INTERACTIVE_TARGET } from '@innboard/domain';
import { requireGm, resolveContext } from '../auth.js';
import { imageBody, parseBody, type RouteDeps } from './support.js';

/**
 * The handout library (API §15, ADR-028). Every route is the GM's: a phone, a tablet, a TV and a waiting
 * device are refused before anything is read. The two exceptions are the picture, and the tablet emptying its own
 * screen.
 */
export function registerHandoutRoutes(app: FastifyInstance, deps: RouteDeps): void {
  const gm = async (request: { raw: Parameters<typeof resolveContext>[1] }) =>
    requireGm(await resolveContext(deps.auth, request.raw));

  app.get('/handouts', async (request, reply) => {
    await gm(request);
    // The same shape as the GM's snapshot, so the console reads one or the other alike.
    const snapshot = deps.snapshots.project(await deps.snapshots.load(), { kind: 'GM' }, 'gm');
    reply.header('cache-control', 'no-store');
    return gmHandoutsResponseSchema.parse({
      data: gmHandoutsModuleSchema.parse(snapshot.modules.handouts),
    });
  });

  app.post('/handouts', async (request, reply) => {
    await gm(request);
    const body = parseBody(createDocumentHandoutRequestSchema, request.body);
    const handout = await deps.handouts.createDocument(body);
    return reply.status(201).send(createdResponseSchema.parse({ data: { id: handout.id } }));
  });

  app.post('/handouts/image', async (request, reply) => {
    await gm(request);
    const query = parseBody(createPictureHandoutQuerySchema, request.query);
    const handout = await deps.handouts.createImage({
      title: query.title,
      bytes: imageBody(request),
    });
    return reply.status(201).send(createdResponseSchema.parse({ data: { id: handout.id } }));
  });

  app.put<{ Params: { id: string } }>('/handouts/:id/image', async (request, reply) => {
    await gm(request);
    await deps.handouts.replaceImage(request.params.id, imageBody(request));
    return reply.status(204).send();
  });

  app.patch<{ Params: { id: string } }>('/handouts/:id', async (request, reply) => {
    await gm(request);
    const patch = parseBody(patchHandoutRequestSchema, request.body);
    await deps.handouts.edit(request.params.id, patch);
    return reply.status(204).send();
  });

  // Publish, archive, unarchive (API §15.7): a forbidden move is BUSINESS_RULE_VIOLATION and changes nothing.
  for (const transition of HANDOUT_TRANSITIONS) {
    app.post<{ Params: { id: string } }>(`/handouts/:id/${transition}`, async (request, reply) => {
      await gm(request);
      await deps.handouts.transition(request.params.id, transition);
      return reply.status(204).send();
    });
  }

  // Grant and revoke (API §15.8), both idempotent. An unknown character is a 404.
  app.put<{ Params: { id: string; characterId: string } }>(
    '/handouts/:id/grants/:characterId',
    async (request, reply) => {
      await gm(request);
      await deps.handouts.grant(request.params.id, request.params.characterId);
      return reply.status(204).send();
    },
  );
  app.delete<{ Params: { id: string; characterId: string } }>(
    '/handouts/:id/grants/:characterId',
    async (request, reply) => {
      await gm(request);
      await deps.handouts.revoke(request.params.id, request.params.characterId);
      return reply.status(204).send();
    },
  );

  // Show on a screen (API §15.9): the tablets share the `interactive` target, a TV is its device id. `null` is the map.
  app.put<{ Params: { target: string } }>(
    '/table/screens/:target/handout',
    async (request, reply) => {
      await gm(request);
      const body = parseBody(showHandoutRequestSchema, request.body);
      await deps.handouts.show(request.params.target, body.handoutId);
      return reply.status(204).send();
    },
  );

  // Back to the map, from the table itself (API §15.9, ADR-034). No target and no body: a tablet can only empty its
  // own screen. The class comes from the device, never from the `X-View` header; the GM's computer may stand in.
  app.delete('/devices/me/screen/handout', async (request, reply) => {
    const { isGm, device } = await resolveContext(deps.auth, request.raw);
    if (!isGm) {
      if (!device) throw new DomainError('UNAUTHORIZED', { details: [{ code: 'join' }] });
      if (device.status !== 'ASSIGNED' || device.deviceClass !== 'INTERACTIVE') {
        throw new DomainError('FORBIDDEN');
      }
    }
    await deps.handouts.show(INTERACTIVE_TARGET, null);
    return reply.status(204).send();
  });

  app.delete<{ Params: { id: string } }>('/handouts/:id', async (request, reply) => {
    await gm(request);
    await deps.handouts.delete(request.params.id);
    return reply.status(204).send();
  });

  // The picture. The GM may have any; a phone or a screen only while the service says it may see it right now.
  // Everyone else gets the plain 404 of an unknown id. Every answer says "do not keep this", so a revoked picture stays nowhere.
  app.get<{ Params: { id: string } }>('/handouts/:id/image', async (request, reply) => {
    reply.header('cache-control', 'private, no-store');
    const context = await resolveContext(deps.auth, request.raw);
    const asset = await deps.handouts.imageFor(
      request.params.id,
      context.isGm ? { gm: true } : { gm: false, device: context.device },
    );
    const file = await deps.campaignFiles().open(asset.storageKey);
    if (!file) throw new DomainError('NOT_FOUND');

    return reply
      .header('content-type', asset.mimeType)
      .header('content-length', file.size)
      .header('x-content-type-options', 'nosniff')
      .send(file.stream);
  });
}
