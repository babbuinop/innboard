import type { IncomingMessage } from 'node:http';
import type { DeviceService, GmAccessService, Viewer } from '@innboard/application';
import { viewNameSchema, type ViewNameValue } from '@innboard/contracts';
import { DomainError, type Device } from '@innboard/domain';
import { DEVICE_COOKIE, GM_COOKIE, parseCookies } from './cookies.js';

const LOOPBACK_ADDRESSES = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

/**
 * Whether a request comes from the GM's own computer. It is decided ONLY from the socket address:
 * `Host` and `X-Forwarded-For` can be forged by any page or client (ADR-024).
 */
export function isLoopbackRequest(request: IncomingMessage): boolean {
  const address = request.socket?.remoteAddress;
  return address !== undefined && LOOPBACK_ADDRESSES.has(address);
}

export interface AuthDeps {
  devices: DeviceService;
  gm: GmAccessService;
  /** Overridable so tests can play a phone from the same machine. Defaults to `isLoopbackRequest`. */
  isGmAddress: (request: IncomingMessage) => boolean;
}

/** What a request is allowed to be, from its cookies and its socket address. */
export interface RequestContext {
  isGm: boolean;
  device: Device | null;
}

export async function resolveContext(
  deps: AuthDeps,
  request: IncomingMessage,
  /**
   * Whether this extends a GM session. By default only a request that changes something does: pages read by
   * themselves, and a socket's request is the GET that opened it.
   */
  use = request.method !== 'GET' && request.method !== 'HEAD',
): Promise<RequestContext> {
  const cookies = parseCookies(request.headers.cookie);
  return {
    isGm: deps.isGmAddress(request) || deps.gm.isSession(cookies[GM_COOKIE], use),
    device: await deps.devices.authenticate(cookies[DEVICE_COOKIE]),
  };
}

/** The view a page declares (header `X-View` or the realtime handshake). Anything else is `undefined`. */
export function declaredView(value: unknown): ViewNameValue | undefined {
  const parsed = viewNameSchema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

const CLASS_OF_VIEW = { interactive: 'INTERACTIVE', display: 'DISPLAY', player: 'PLAYER' } as const;

/** A GM-capable session that opens a table view without being assigned is shown as this device. */
export const GM_STAND_IN_ID = 'gm-console';

/**
 * Compares the declared view with what the session may be (API §6.4): a page only declares the
 * view it wants, the class comes from the GM's assignment. `reason` tells the page where to go.
 */
export function authorizeView(context: RequestContext, view: ViewNameValue): Viewer {
  switch (view) {
    case 'gm':
      if (!context.isGm) throw new DomainError('FORBIDDEN', { details: [{ code: 'gm-key' }] });
      return { kind: 'GM' };

    case 'interactive':
    case 'display':
    case 'player': {
      const required = CLASS_OF_VIEW[view];
      const device = context.device;
      if (device?.status === 'ASSIGNED' && device.deviceClass === required) {
        return { kind: 'DEVICE', deviceClass: required, deviceId: device.id };
      }
      // The TV plugged into the GM's own computer needs no assignment.
      if (context.isGm) return { kind: 'DEVICE', deviceClass: required, deviceId: GM_STAND_IN_ID };
      throw new DomainError('DEVICE_NOT_ASSIGNED', { details: [{ code: 'join' }] });
    }

    case 'join': {
      const device = context.device;
      if (!device) throw new DomainError('UNAUTHORIZED', { details: [{ code: 'join' }] });
      if (device.status === 'WAITING') return { kind: 'WAITING', shortId: device.shortId };
      // An assigned device that opens /join is told its class, so the page can move on by itself.
      return { kind: 'DEVICE', deviceClass: device.deviceClass!, deviceId: device.id };
    }
  }
}

export function requireGm(context: RequestContext): void {
  if (!context.isGm) throw new DomainError('FORBIDDEN', { details: [{ code: 'gm-key' }] });
}
