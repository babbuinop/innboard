import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import Fastify, {
  type FastifyBaseLogger,
  type FastifyInstance,
  type FastifyReply,
  type FastifyRequest,
} from 'fastify';
import fastifyStatic from '@fastify/static';
import type { Logger } from 'pino';
import { requireGm, resolveContext } from './auth.js';
import { registerErrorHandling } from './errors.js';
import { registerRequestGuards } from './guards.js';
import { registerCampaignRoutes } from './routes/campaigns.js';
import { registerCharacterRoutes } from './routes/characters.js';
import { registerDeviceRoutes } from './routes/devices.js';
import { registerGmRoutes } from './routes/gm.js';
import { registerHandoutRoutes } from './routes/handouts.js';
import { registerMapRoutes } from './routes/maps.js';
import { registerNoteRoutes } from './routes/notes.js';
import { registerSceneMarkRoutes } from './routes/scene-marks.js';
import { registerSessionRecordRoutes } from './routes/sessions.js';
import { registerQrRoutes } from './routes/qr.js';
import { registerSessionRoutes } from './routes/session.js';
import { registerImageBodies, type RouteDeps } from './routes/support.js';
import { registerSystemRoutes } from './routes/system.js';
import { registerTokenRoutes } from './routes/tokens.js';

export interface AppDeps extends RouteDeps {
  logger: Logger;
  /** The built `table-web`, served to everyone at `/` (ADR-024). */
  tableWebDir?: string | null;
  /** The built GM console, served only to the GM at `/gm/`. */
  gmAppDir?: string | null;
}

/** Builds the Fastify application. Business rules live in the application layer, not here. */
export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  // Typed as Fastify's base logger so the instance type does not depend on pino's concrete one.
  const baseLogger: FastifyBaseLogger = deps.logger;
  const app = Fastify({
    loggerInstance: baseLogger,
    genReqId: () => randomUUID(),
    requestIdHeader: false,
    // Closing means closing: every connection goes, including a keep-alive one that has only just finished a
    // response. The default ('idle') misses such a connection and then waits for its 72 s keep-alive timeout,
    // which would hold up quitting the app right after a picture was served.
    forceCloseConnections: true,
  });

  const tableWebDir = deps.tableWebDir && existsSync(deps.tableWebDir) ? deps.tableWebDir : null;
  const gmAppDir = deps.gmAppDir && existsSync(deps.gmAppDir) ? deps.gmAppDir : null;

  /** Client-side routes get the shell of their application; API and socket paths never do. */
  async function shellFor(request: FastifyRequest, reply: FastifyReply): Promise<unknown> {
    if (request.method !== 'GET' && request.method !== 'HEAD') return undefined;
    const path = request.url.split('?')[0] ?? '';
    if (path.startsWith('/api/') || path.startsWith('/socket.io')) return undefined;

    const isConsole = path === '/gm' || path.startsWith('/gm/');
    const dir = isConsole ? gmAppDir : tableWebDir;
    if (!dir) return undefined;
    if (isConsole) requireGm(await resolveContext(deps.auth, request.raw));
    try {
      const html = await readFile(join(dir, 'index.html'));
      return reply.header('cache-control', 'no-store').type('text/html; charset=utf-8').send(html);
    } catch {
      return undefined;
    }
  }

  registerErrorHandling(app, { notFound: shellFor });
  registerImageBodies(app);
  registerRequestGuards(app, deps.listeners);
  registerSystemRoutes(app, deps);
  registerDeviceRoutes(app, deps);
  registerQrRoutes(app, deps);
  registerGmRoutes(app, deps);
  registerSessionRoutes(app, deps);
  registerCampaignRoutes(app, deps);

  // Campaign content (API §6.5, ADR-030): one prefix, one gate. Only the open campaign answers, and the gate runs
  // before any route looks at the device's rights, so a refusal says nothing about the resource.
  await app.register(
    async (scoped) => {
      scoped.addHook('onRequest', async (request) => {
        const { campaignId } = request.params as { campaignId: string };
        await deps.campaigns.requireOpen(campaignId);
      });
      registerMapRoutes(scoped, deps);
      registerCharacterRoutes(scoped, deps);
      registerTokenRoutes(scoped, deps);
      registerHandoutRoutes(scoped, deps);
      registerNoteRoutes(scoped, deps);
      registerSessionRecordRoutes(scoped, deps);
      registerSceneMarkRoutes(scoped, deps);
    },
    { prefix: '/api/v1/campaigns/:campaignId' },
  );

  const setHeaders = (reply: FastifyReply, path: string) => {
    if (path.endsWith('index.html')) reply.header('cache-control', 'no-store');
  };

  if (tableWebDir)
    await app.register(fastifyStatic, { root: tableWebDir, prefix: '/', setHeaders });

  if (gmAppDir) {
    // The console is for the GM only: the check runs before the file is looked up.
    await app.register(async (scope) => {
      scope.addHook('onRequest', async (request) =>
        requireGm(await resolveContext(deps.auth, request.raw)),
      );
      await scope.register(fastifyStatic, {
        root: gmAppDir,
        prefix: '/gm/',
        decorateReply: false,
        redirect: false,
        setHeaders,
      });
    });
  }

  return app;
}
