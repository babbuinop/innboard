import type { FastifyInstance } from 'fastify';
import { sceneMarksResponseSchema, setSceneMarkRequestSchema } from '@innboard/contracts';
import { requireGm, resolveContext } from '../auth.js';
import { parseBody, type RouteDeps } from './support.js';

/** The GM's played scene marks (API §13.6). Every route is the GM's, refused before anything is read. */
export function registerSceneMarkRoutes(app: FastifyInstance, deps: RouteDeps): void {
  const gm = async (request: { raw: Parameters<typeof resolveContext>[1] }) =>
    requireGm(await resolveContext(deps.auth, request.raw));

  app.get('/scene-marks', async (request, reply) => {
    await gm(request);
    reply.header('cache-control', 'no-store');
    return sceneMarksResponseSchema.parse({ data: await deps.sceneMarks.state() });
  });

  app.put('/scene-marks', async (request, reply) => {
    await gm(request);
    const { script, scene, played } = parseBody(setSceneMarkRequestSchema, request.body);
    await deps.sceneMarks.set(script, scene, played);
    return reply.status(204).send();
  });
}
