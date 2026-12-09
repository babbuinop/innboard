import { createReadStream } from 'node:fs';
import { rm } from 'node:fs/promises';
import type { Readable } from 'node:stream';
import type { FastifyInstance } from 'fastify';
import {
  backupsResponseSchema,
  campaignFolderRequestSchema,
  campaignLibraryResponseSchema,
  createCampaignRequestSchema,
  createdResponseSchema,
  demoStateResponseSchema,
  describeCampaignRequestSchema,
  orphanBackupsResponseSchema,
  renameCampaignRequestSchema,
  tryDemoRequestSchema,
} from '@innboard/contracts';
import { DomainError } from '@innboard/domain';
import { requireGm, resolveContext } from '../auth.js';
import { parseBody, type RouteDeps } from './support.js';

/**
 * The campaign library (API §8, ADR-030): list, create, add from folder, locate, open, close, forget, rename, describe, archive and unarchive.
 * Every refusal changes nothing. The library is unscoped: it is where a campaign is chosen, not part of one.
 *
 * Every route answers **only on the GM's own computer** (a loopback connection): a campaign folder may carry code
 * that runs in the server (from 0.7), and a path typed by someone on the LAN would make the server read a folder of
 * their choosing. A console holding the GM key over the network, and every device, gets `403 FORBIDDEN`.
 */
export function registerCampaignRoutes(app: FastifyInstance, deps: RouteDeps): void {
  const gm = async (request: { raw: Parameters<typeof resolveContext>[1] }) => {
    requireGm(await resolveContext(deps.auth, request.raw));
    if (!deps.auth.isGmAddress(request.raw)) {
      throw new DomainError('FORBIDDEN', { details: [{ code: 'loopback' }] });
    }
  };

  app.get('/api/v1/campaigns', async (request, reply) => {
    await gm(request);
    reply.header('cache-control', 'no-store');
    return campaignLibraryResponseSchema.parse({ data: await deps.campaigns.list() });
  });

  app.post('/api/v1/campaigns', async (request, reply) => {
    await gm(request);
    const { name } = parseBody(createCampaignRequestSchema, request.body);
    const created = await deps.campaigns.create(name);
    return reply.status(201).send(createdResponseSchema.parse({ data: { id: created.id } }));
  });

  app.get('/api/v1/campaigns/demo', async (request, reply) => {
    await gm(request);
    reply.header('cache-control', 'no-store');
    return demoStateResponseSchema.parse({ data: { tried: await deps.campaigns.demoTried() } });
  });

  // Only the language: the server picks the export, so no bytes or path come from the client.
  app.post('/api/v1/campaigns/demo', async (request, reply) => {
    await gm(request);
    const { language } = parseBody(tryDemoRequestSchema, request.body);
    const id = await deps.campaigns.tryDemo(language);
    return reply.status(201).send(createdResponseSchema.parse({ data: { id } }));
  });

  // Handed on as a stream, so nothing of it is read or written before the route has checked who is asking.
  app.addContentTypeParser('application/zip', (_request, payload, done) => done(null, payload));

  app.post('/api/v1/campaigns/import', async (request, reply) => {
    await gm(request);
    if (request.headers['content-type'] !== 'application/zip') {
      throw new DomainError('UNSUPPORTED_MEDIA_TYPE');
    }
    const id = await deps.campaigns.importCampaign(request.body as Readable);
    return reply.status(201).send(createdResponseSchema.parse({ data: { id } }));
  });

  app.post<{ Params: { campaignId: string } }>(
    '/api/v1/campaigns/:campaignId/export',
    async (request, reply) => {
      await gm(request);
      const { path, name } = await deps.campaigns.exportCampaign(request.params.campaignId);
      const file = createReadStream(path);
      file.on('close', () => void rm(path, { force: true }));
      reply.header('cache-control', 'no-store');
      reply.header(
        'content-disposition',
        `attachment; filename*=UTF-8''${encodeURIComponent(name)}`,
      );
      return reply.type('application/zip').send(file);
    },
  );

  // Registered before `/:campaignId/…` so `add-folder` and `close` are never read as an id.
  app.post('/api/v1/campaigns/add-folder', async (request, reply) => {
    await gm(request);
    const { path } = parseBody(campaignFolderRequestSchema, request.body);
    const added = await deps.campaigns.addFolder(path);
    return reply.status(201).send(createdResponseSchema.parse({ data: { id: added.id } }));
  });

  app.post('/api/v1/campaigns/close', async (request, reply) => {
    await gm(request);
    await deps.campaigns.close();
    return reply.status(204).send();
  });

  app.post<{ Params: { campaignId: string } }>(
    '/api/v1/campaigns/:campaignId/open',
    async (request, reply) => {
      await gm(request);
      await deps.campaigns.open(request.params.campaignId);
      return reply.status(204).send();
    },
  );

  app.post<{ Params: { campaignId: string } }>(
    '/api/v1/campaigns/:campaignId/backups',
    async (request, reply) => {
      await gm(request);
      await deps.campaigns.backUpNow(request.params.campaignId);
      return reply.status(204).send();
    },
  );

  app.get<{ Params: { campaignId: string } }>(
    '/api/v1/campaigns/:campaignId/backups',
    async (request, reply) => {
      await gm(request);
      reply.header('cache-control', 'no-store');
      return backupsResponseSchema.parse({
        data: await deps.campaigns.backups(request.params.campaignId),
      });
    },
  );

  app.get('/api/v1/campaigns/orphan-backups', async (request, reply) => {
    await gm(request);
    reply.header('cache-control', 'no-store');
    return orphanBackupsResponseSchema.parse({ data: await deps.campaigns.orphanBackups() });
  });

  app.post<{ Params: { campaignId: string; file: string } }>(
    '/api/v1/campaigns/:campaignId/backups/:file/rebuild',
    async (request, reply) => {
      await gm(request);
      const { path } = parseBody(campaignFolderRequestSchema, request.body);
      await deps.campaigns.rebuild(request.params.campaignId, request.params.file, path);
      return reply.status(204).send();
    },
  );

  app.post<{ Params: { campaignId: string; file: string } }>(
    '/api/v1/campaigns/:campaignId/backups/:file/restore',
    async (request, reply) => {
      await gm(request);
      await deps.campaigns.restore(request.params.campaignId, request.params.file);
      return reply.status(204).send();
    },
  );

  app.delete<{ Params: { campaignId: string; file: string } }>(
    '/api/v1/campaigns/:campaignId/backups/:file',
    async (request, reply) => {
      await gm(request);
      await deps.campaigns.deleteBackup(request.params.campaignId, request.params.file);
      return reply.status(204).send();
    },
  );

  app.post<{ Params: { campaignId: string } }>(
    '/api/v1/campaigns/:campaignId/confirm-pack',
    async (request, reply) => {
      await gm(request);
      await deps.campaigns.confirmPack(request.params.campaignId);
      return reply.status(204).send();
    },
  );

  app.post<{ Params: { campaignId: string } }>(
    '/api/v1/campaigns/:campaignId/locate',
    async (request, reply) => {
      await gm(request);
      const { path } = parseBody(campaignFolderRequestSchema, request.body);
      await deps.campaigns.locate(request.params.campaignId, path);
      return reply.status(204).send();
    },
  );

  app.post<{ Params: { campaignId: string } }>(
    '/api/v1/campaigns/:campaignId/forget',
    async (request, reply) => {
      await gm(request);
      await deps.campaigns.forget(request.params.campaignId);
      return reply.status(204).send();
    },
  );

  for (const action of ['archive', 'unarchive'] as const) {
    app.post<{ Params: { campaignId: string } }>(
      `/api/v1/campaigns/:campaignId/${action}`,
      async (request, reply) => {
        await gm(request);
        await deps.campaigns[action](request.params.campaignId);
        return reply.status(204).send();
      },
    );
  }

  app.put<{ Params: { campaignId: string } }>(
    '/api/v1/campaigns/:campaignId/description',
    async (request, reply) => {
      await gm(request);
      const { description } = parseBody(describeCampaignRequestSchema, request.body);
      await deps.campaigns.describe(request.params.campaignId, description);
      return reply.status(204).send();
    },
  );

  app.patch<{ Params: { campaignId: string } }>(
    '/api/v1/campaigns/:campaignId',
    async (request, reply) => {
      await gm(request);
      const { name } = parseBody(renameCampaignRequestSchema, request.body);
      await deps.campaigns.rename(request.params.campaignId, name);
      return reply.status(204).send();
    },
  );
}
