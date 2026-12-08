import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { z, ZodType } from 'zod';
import type {
  CampaignLibraryService,
  CharacterService,
  HandoutService,
  NoteService,
  SceneMarkService,
  SessionService,
  TokenService,
  DeviceService,
  GmAccessService,
  JoinTokenService,
  MapService,
  PresenceReader,
  SessionController,
  SnapshotService,
  SystemService,
} from '@innboard/application';
import { viewForClass, type DeviceSelf } from '@innboard/contracts';
import { DomainError, MAX_IMAGE_BYTES, type Device } from '@innboard/domain';
import type { AuthDeps } from '../auth.js';
import type { ListenerInfo } from '../guards.js';
import type { FileAssetStore } from '../file-asset-store.js';
import type { RateLimiter } from '../rate-limit.js';

/** Everything the routes need. They call application services only; none touches the database (ARCHITECTURE §8). */
export interface RouteDeps {
  auth: AuthDeps;
  devices: DeviceService;
  tokens: JoinTokenService;
  gm: GmAccessService;
  session: SessionController;
  /** The campaign library (ADR-030). */
  campaigns: CampaignLibraryService;
  system: SystemService;
  presence: PresenceReader;
  maps: MapService;
  /** Player characters (ADR-026). */
  characters: CharacterService;
  /** Token definitions, placements and moves (ADR-018, ADR-026). */
  tokenService: TokenService;
  /** The handout library (ADR-028). */
  handouts: HandoutService;
  /** The GM's notes: Markdown files in the campaign folder (ADR-037). */
  notes: NoteService;
  /** The GM's browsable sessions (release 0.9). */
  sessionRecords: SessionService;
  /** The scenes the GM marked played (release 0.9). */
  sceneMarks: SceneMarkService;
  snapshots: SnapshotService;
  /** The open campaign's file store, for streaming map and handout pictures. Never its repositories. */
  campaignFiles: () => FileAssetStore;
  listeners: ListenerInfo;
  limiters: { join: RateLimiter; secrets: RateLimiter };
  /** Usable LAN addresses with the port a session would use, best first. */
  candidates: () => Array<{ address: string; port: number }>;
}

/** Validates a request body against a shared contract. Problems become the standard VALIDATION_ERROR. */
export function parseBody<S extends ZodType>(schema: S, body: unknown): z.output<S> {
  const result = schema.safeParse(body);
  if (result.success) return result.data as z.output<S>;
  throw new DomainError('VALIDATION_ERROR', {
    details: result.error.issues.map((issue) => ({
      field: issue.path.join('.') || undefined,
      code: 'INVALID',
    })),
  });
}

export const remoteKey = (request: FastifyRequest): string =>
  request.raw.socket.remoteAddress ?? 'unknown';

/**
 * The address a phone should open. A request that came over the LAN already names it in `Host`; one
 * from the GM's own computer needs a running session, because `localhost` is useless to a phone.
 */
export function publicBase(request: FastifyRequest, deps: RouteDeps): string {
  if (deps.listeners.isLan(request.raw)) return `http://${request.headers.host}`;
  const lan = deps.session.addresses()[0];
  if (!lan) {
    throw new DomainError('BUSINESS_RULE_VIOLATION', {
      message: 'Start the session first.',
      details: [{ code: 'SESSION_NOT_STARTED' }],
    });
  }
  return lan.url;
}

export function selfView(device: Device): DeviceSelf {
  return {
    shortId: device.shortId,
    status: device.status,
    deviceClass: device.deviceClass,
    view:
      device.status === 'ASSIGNED' && device.deviceClass
        ? viewForClass(device.deviceClass)
        : 'join',
  };
}

const IMAGE_CONTENT_TYPES = new Set(['image/png', 'image/jpeg', 'application/octet-stream']);

/**
 * Pictures arrive as the raw request body (maps and picture handouts alike). Any of these types is accepted and
 * then judged by its bytes. Fastify allows one parser per type, so this is registered once, for the whole app.
 */
export function registerImageBodies(app: FastifyInstance): void {
  app.addContentTypeParser(
    [...IMAGE_CONTENT_TYPES],
    { parseAs: 'buffer', bodyLimit: MAX_IMAGE_BYTES },
    (_request, body, done) => done(null, body),
  );
}

/**
 * The raw bytes of an uploaded image. Only an image-ish media type is accepted (anything else is a 415, so a
 * JSON or text body is never mistaken for a picture); the declared type is then NOT trusted: the bytes decide.
 */
export function imageBody(request: {
  body: unknown;
  headers: Record<string, unknown>;
}): Uint8Array {
  const declared = String(request.headers['content-type'] ?? '')
    .split(';')[0]!
    .trim()
    .toLowerCase();
  if (!IMAGE_CONTENT_TYPES.has(declared)) throw new DomainError('UNSUPPORTED_MEDIA_TYPE');
  const body = request.body;
  if (!(body instanceof Uint8Array) || body.length === 0) {
    throw new DomainError('ASSET_INVALID', { details: [{ code: 'NOT_AN_IMAGE' }] });
  }
  return body;
}
