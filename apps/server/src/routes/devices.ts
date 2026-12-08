import type { FastifyInstance } from 'fastify';
import { toGmDeviceView } from '@innboard/application';
import {
  assignRequestSchema,
  deviceLabelRequestSchema,
  deviceSelfResponseSchema,
  gmDeviceResponseSchema,
  gmDevicesResponseSchema,
  localCodeResponseSchema,
  localRedeemRequestSchema,
  redeemRequestSchema,
} from '@innboard/contracts';
import { DomainError } from '@innboard/domain';
import { requireGm, resolveContext } from '../auth.js';
import { DEVICE_COOKIE, ONE_YEAR_SECONDS, parseCookies, serializeCookie } from '../cookies.js';
import { parseBody, remoteKey, selfView, type RouteDeps } from './support.js';

/** The GM, on the GM's own computer: a console opened over the LAN with the key is the GM but is not here. */
function requireLocalGm(
  context: Awaited<ReturnType<typeof resolveContext>>,
  deps: RouteDeps,
  request: Parameters<typeof resolveContext>[1],
): void {
  requireGm(context);
  if (!deps.auth.isGmAddress(request)) throw new DomainError('FORBIDDEN');
}

/** Joining, the device's own status, and the GM's waiting list (API §17). */
export function registerDeviceRoutes(app: FastifyInstance, deps: RouteDeps): void {
  const context = (request: { raw: Parameters<typeof resolveContext>[1] }) =>
    resolveContext(deps.auth, request.raw);

  // An unknown device registers and receives its cookie. Calling it again never makes a second device.
  app.post('/api/v1/join', async (request, reply) => {
    if (!deps.limiters.join.allow(remoteKey(request))) throw new DomainError('RATE_LIMITED');
    const cookie = parseCookies(request.headers.cookie)[DEVICE_COOKIE];
    const { device, cookieToken } = await deps.devices.join(cookie, request.headers['user-agent']);
    if (cookieToken) {
      reply.header(
        'set-cookie',
        serializeCookie(DEVICE_COOKIE, cookieToken, { maxAgeSeconds: ONE_YEAR_SECONDS }),
      );
    }
    reply.header('cache-control', 'no-store');
    reply.status(cookieToken ? 201 : 200);
    return deviceSelfResponseSchema.parse({ data: selfView(device) });
  });

  app.get('/api/v1/devices/me', async (request, reply) => {
    const { device } = await context(request);
    if (!device) throw new DomainError('UNAUTHORIZED', { details: [{ code: 'join' }] });
    reply.header('cache-control', 'no-store');
    return deviceSelfResponseSchema.parse({ data: selfView(device) });
  });

  // The tablet QR code: whoever opens `/join?t=…` becomes the interactive tablet, once.
  app.post('/api/v1/join/redeem', async (request) => {
    const { device } = await context(request);
    if (!device) throw new DomainError('UNAUTHORIZED', { details: [{ code: 'join' }] });
    if (!deps.limiters.secrets.allow(remoteKey(request))) throw new DomainError('RATE_LIMITED');
    const { token } = parseBody(redeemRequestSchema, request.body);
    return deviceSelfResponseSchema.parse({
      data: selfView(await deps.devices.redeemJoinToken(device, token)),
    });
  });

  // Open TV window (ADR-033): the console asks for a single-use code, and the desktop app hands it to the window it
  // opens. Both steps happen on the GM's own computer only; the LAN listener refuses them.
  app.post('/api/v1/join/local-code', async (request, reply) => {
    requireLocalGm(await context(request), deps, request.raw);
    const { code, expiresAt } = deps.devices.createLocalCode();
    reply.header('cache-control', 'no-store');
    return localCodeResponseSchema.parse({ data: { code, expiresAt: expiresAt.toISOString() } });
  });

  app.post('/api/v1/join/local', async (request, reply) => {
    const { device } = await context(request);
    if (!device) throw new DomainError('UNAUTHORIZED', { details: [{ code: 'join' }] });
    if (!deps.auth.isGmAddress(request.raw)) throw new DomainError('FORBIDDEN');
    if (!deps.limiters.secrets.allow(remoteKey(request))) throw new DomainError('RATE_LIMITED');
    const { code, label } = parseBody(localRedeemRequestSchema, request.body);
    reply.header('cache-control', 'no-store');
    return deviceSelfResponseSchema.parse({
      data: selfView(await deps.devices.redeemLocalCode(device, code, label ?? null)),
    });
  });

  // ---- the GM's side -------------------------------------------------------------------------
  app.get('/api/v1/devices', async (request, reply) => {
    requireGm(await context(request));
    const online = deps.presence.online();
    const trips = deps.presence.roundTrips();
    const [devices, holds] = await Promise.all([deps.devices.list(), deps.devices.holds()]);
    reply.header('cache-control', 'no-store');
    return gmDevicesResponseSchema.parse({
      data: devices.map((device) =>
        toGmDeviceView(
          device,
          online.has(device.id),
          holds.find((hold) => hold.deviceId === device.id)?.characterId ?? null,
          trips.get(device.id) ?? null,
        ),
      ),
    });
  });

  app.post<{ Params: { id: string } }>('/api/v1/devices/:id/assign', async (request) => {
    requireGm(await context(request));
    const { deviceClass } = parseBody(assignRequestSchema, request.body);
    const device = await deps.devices.assign(request.params.id, deviceClass);
    return gmDeviceResponseSchema.parse({
      data: toGmDeviceView(
        device,
        deps.presence.online().has(device.id),
        await deps.devices.heldCharacter(device.id),
        deps.presence.roundTrips().get(device.id) ?? null,
      ),
    });
  });

  app.patch<{ Params: { id: string } }>('/api/v1/devices/:id', async (request) => {
    requireGm(await context(request));
    const { label } = parseBody(deviceLabelRequestSchema, request.body);
    const device = await deps.devices.setLabel(request.params.id, label);
    return gmDeviceResponseSchema.parse({
      data: toGmDeviceView(
        device,
        deps.presence.online().has(device.id),
        await deps.devices.heldCharacter(device.id),
        deps.presence.roundTrips().get(device.id) ?? null,
      ),
    });
  });

  app.post<{ Params: { id: string } }>('/api/v1/devices/:id/revoke', async (request) => {
    requireGm(await context(request));
    const device = await deps.devices.revoke(request.params.id);
    return gmDeviceResponseSchema.parse({ data: toGmDeviceView(device, false, null, null) });
  });
}
