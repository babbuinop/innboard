import type { FastifyInstance } from 'fastify';
import {
  claimCharacterRequestSchema,
  createCharacterRequestSchema,
  createdResponseSchema,
  gmCharactersModuleSchema,
  patchCharacterRequestSchema,
  pickerCharactersModuleSchema,
  pickerCharactersResponseSchema,
  qrResponseSchema,
  singleResponse,
} from '@innboard/contracts';
import { DomainError } from '@innboard/domain';
import { requireGm, resolveContext } from '../auth.js';
import { qr } from '../qr.js';
import { imageBody, parseBody, publicBase, type RouteDeps } from './support.js';

const gmCharactersResponseSchema = singleResponse(gmCharactersModuleSchema);

/**
 * Characters, and the phone's side of them (API §12, §17.6, ADR-026). The character a phone holds is
 * always the one in its device: no request here carries a device or a character for authorization.
 */
export function registerCharacterRoutes(app: FastifyInstance, deps: RouteDeps): void {
  const gm = async (request: { raw: Parameters<typeof resolveContext>[1] }) =>
    requireGm(await resolveContext(deps.auth, request.raw));

  /** The asking device, which must be an assigned phone. Anyone else is refused before anything is read. */
  const phone = async (request: { raw: Parameters<typeof resolveContext>[1] }) => {
    const { device } = await resolveContext(deps.auth, request.raw);
    if (!device) throw new DomainError('UNAUTHORIZED', { details: [{ code: 'join' }] });
    if (device.status !== 'ASSIGNED' || device.deviceClass !== 'PLAYER') {
      throw new DomainError('FORBIDDEN');
    }
    return device;
  };

  const pickerFor = async (deviceId: string) => {
    const loaded = await deps.snapshots.load();
    const snapshot = deps.snapshots.project(
      loaded,
      { kind: 'DEVICE', deviceClass: 'PLAYER', deviceId },
      'player',
    );
    return pickerCharactersModuleSchema.parse(snapshot.modules.characters);
  };

  // ---- the GM's side ----------------------------------------------------------------------------
  app.get('/characters', async (request, reply) => {
    await gm(request);
    const snapshot = deps.snapshots.project(await deps.snapshots.load(), { kind: 'GM' }, 'gm');
    reply.header('cache-control', 'no-store');
    return gmCharactersResponseSchema.parse({
      data: gmCharactersModuleSchema.parse(snapshot.modules.characters),
    });
  });

  app.post('/characters', async (request, reply) => {
    await gm(request);
    const { name } = parseBody(createCharacterRequestSchema, request.body);
    const character = await deps.characters.create(name);
    return reply.status(201).send(createdResponseSchema.parse({ data: { id: character.id } }));
  });

  app.patch<{ Params: { id: string } }>('/characters/:id', async (request, reply) => {
    await gm(request);
    const { name } = parseBody(patchCharacterRequestSchema, request.body);
    await deps.characters.rename(request.params.id, name);
    return reply.status(204).send();
  });

  // The portrait (API §12): the raw picture is the body; the server crops it square and scales it down.
  app.put<{ Params: { id: string } }>('/characters/:id/portrait', async (request, reply) => {
    await gm(request);
    await deps.characters.setPortrait(request.params.id, imageBody(request));
    return reply.status(204).send();
  });

  app.delete<{ Params: { id: string } }>('/characters/:id/portrait', async (request, reply) => {
    await gm(request);
    await deps.characters.removePortrait(request.params.id);
    return reply.status(204).send();
  });

  // The picture. The GM may have any portrait; a device only one its own snapshot references, checked on every
  // request, so a portrait that went back to the initial stays nowhere. Anyone else gets the plain 404 of an unknown id.
  app.get<{ Params: { assetId: string } }>('/portraits/:assetId', async (request, reply) => {
    reply.header('cache-control', 'private, no-store');
    const context = await resolveContext(deps.auth, request.raw);
    const { assetId } = request.params;
    const loaded = await deps.snapshots.load();
    const viewer = context.isGm
      ? ({ kind: 'GM' } as const)
      : context.device?.status === 'ASSIGNED' && context.device.deviceClass
        ? ({
            kind: 'DEVICE',
            deviceClass: context.device.deviceClass,
            deviceId: context.device.id,
          } as const)
        : null;
    const snapshot =
      viewer &&
      deps.snapshots.project(
        loaded,
        viewer,
        viewer.kind === 'GM'
          ? 'gm'
          : ({ PLAYER: 'player', INTERACTIVE: 'interactive', DISPLAY: 'display' } as const)[
              viewer.deviceClass as 'PLAYER' | 'INTERACTIVE' | 'DISPLAY'
            ],
      );
    const characters = (
      snapshot?.modules.characters as
        { characters?: Array<{ portrait?: string | null }> } | undefined
    )?.characters;
    const referenced = characters?.some((c) => c.portrait?.endsWith(`/portraits/${assetId}`));
    if (!referenced) throw new DomainError('NOT_FOUND');
    const asset = await deps.characters.portraitAsset(assetId);
    const file = await deps.campaignFiles().open(asset.storageKey);
    if (!file) throw new DomainError('NOT_FOUND');
    return reply
      .header('content-type', asset.mimeType)
      .header('content-length', file.size)
      .header('x-content-type-options', 'nosniff')
      .send(file.stream);
  });

  app.delete<{ Params: { id: string } }>('/characters/:id', async (request, reply) => {
    await gm(request);
    await deps.characters.delete(request.params.id);
    // A code made for a character that no longer exists must not keep working.
    deps.tokens.forgetCharacter(request.params.id);
    return reply.status(204).send();
  });

  // The QR code that makes a phone this character's player: single use, five minutes, GM console only.
  app.post<{ Params: { id: string } }>('/join-qr/character/:id', async (request, reply) => {
    await gm(request);
    await deps.characters.require(request.params.id);
    const base = publicBase(request, deps);
    const { token, expiresAt } = deps.tokens.createCharacterToken(request.params.id);
    const url = `${base}/join?t=${encodeURIComponent(token)}`;
    reply.header('cache-control', 'no-store');
    return qrResponseSchema.parse({
      data: { url, qr: qr(url), expiresAt: expiresAt.toISOString() },
    });
  });

  app.delete<{ Params: { id: string } }>('/devices/:id/character', async (request, reply) => {
    await gm(request);
    await deps.devices.releaseCharacter(request.params.id);
    return reply.status(204).send();
  });

  // ---- the phone's side -------------------------------------------------------------------------
  app.get('/devices/me/characters', async (request, reply) => {
    const device = await phone(request);
    reply.header('cache-control', 'no-store');
    return pickerCharactersResponseSchema.parse({ data: await pickerFor(device.id) });
  });

  app.post('/devices/me/character', async (request) => {
    const device = await phone(request);
    const { characterId } = parseBody(claimCharacterRequestSchema, request.body);
    await deps.devices.claimCharacter(device.id, characterId);
    return pickerCharactersResponseSchema.parse({ data: await pickerFor(device.id) });
  });

  app.delete('/devices/me/character', async (request, reply) => {
    const device = await phone(request);
    await deps.devices.releaseCharacter(device.id);
    return reply.status(204).send();
  });
}
