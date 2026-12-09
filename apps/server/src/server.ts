import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import type { Logger } from 'pino';
import {
  AssetService,
  CampaignLibraryService,
  CampaignSessionRecorder,
  campaignModule,
  CharacterService,
  charactersModule,
  DeviceService,
  HandoutService,
  handoutsModule,
  NoteService,
  SceneMarkService,
  SessionService,
  TokenService,
  tokensModule,
  devicesModule,
  GmAccessService,
  JoinTokenService,
  MapService,
  mapsModule,
  SessionController,
  SnapshotService,
  StateBus,
  SystemService,
} from '@innboard/application';
import {
  openDatabase,
  runMigrations,
  SqliteCampaignLibraryRepository,
  SqliteDatabaseProbe,
  SqliteDeviceRepository,
} from '@innboard/database';
import { buildApp } from './app.js';
import { FileCampaignFolders } from './campaign-folders.js';
import { noteTemplates } from './note-templates.js';
import { OpenCampaignSlot, type ServerCampaignScope } from './open-campaign-slot.js';
import { isLoopbackRequest } from './auth.js';
import type { ServerConfig } from './config.js';
import { HttpLanListener } from './lan-listener.js';
import { createLogger } from './logger.js';
import { lanAddresses } from './network.js';
import { NodeSecretService, SystemClock, UuidGenerator } from './node-services.js';
import { JsPortraitScaler } from './portrait-scaler.js';
import { RateLimiter } from './rate-limit.js';
import { createGateway } from './realtime/gateway.js';
import { PresenceTracker } from './realtime/presence.js';
import { APPLICATION_VERSION } from './version.js';

export interface RunningServer {
  /** The planning (loopback) base URL, with the port the operating system chose when `port` was 0. */
  url: string;
  port: number;
  app: FastifyInstance;
  logger: Logger;
  /** The key that opens the GM console from another browser. A secret: never log or show it to non-GM views. */
  gmKey: string;
  session: SessionController;
  /** Ends any session, stops accepting requests, finishes the pending ones, then closes the database. */
  close(): Promise<void>;
}

/**
 * The backend lifecycle (ARCHITECTURE §9): open the database, apply migrations, build the services,
 * start the loopback listener, report ready. `close()` reverses it and leaves nothing running.
 */
export async function startServer(config: ServerConfig, logger?: Logger): Promise<RunningServer> {
  mkdirSync(config.dataDir, { recursive: true });
  const log =
    logger ??
    createLogger({ level: config.logLevel, file: join(config.dataDir, 'logs', 'server.log') });

  const database = openDatabase(join(config.dataDir, 'innboard.sqlite'));
  // The open campaign's side (ADR-030): every campaign-scoped service and module reads it from this slot,
  // which the campaign library swaps. It starts with none open.
  const campaign = new OpenCampaignSlot();
  try {
    runMigrations(database, config.migrationsFolder);
    log.info('database ready');

    // Application services (the layer that holds the rules).
    const clock = config.clock ?? new SystemClock();
    const secrets = new NodeSecretService();
    const bus = new StateBus();
    const ids = new UuidGenerator();
    const tokens = new JoinTokenService({ clock, secrets });
    // The installation's side: devices, with their class and label (ADR-023).
    const deviceRepository = new SqliteDeviceRepository(database.db);
    const devices = new DeviceService({
      devices: deviceRepository,
      campaign,
      secrets,
      ids,
      clock,
      bus,
      tokens,
    });
    const assets = new AssetService({ campaign, secrets, ids, clock });
    const maps = new MapService({ campaign, assets, ids, clock, bus });
    const characters = new CharacterService({
      campaign,
      assets,
      portraits: new JsPortraitScaler(),
      ids,
      clock,
      bus,
    });
    const tokenService = new TokenService({ campaign, ids, clock, bus });
    const handouts = new HandoutService({
      campaign,
      devices: deviceRepository,
      assets,
      ids,
      clock,
      bus,
    });
    const notes = new NoteService({ campaign, templates: noteTemplates });
    const sessionRecords = new SessionService({ campaign, clock });
    const sceneMarks = new SceneMarkService({ campaign, clock });
    const gm = new GmAccessService(secrets, clock, config.gmKey);
    const presence = new PresenceTracker();

    // The LAN listener and the gateway need each other and the application, which is built last.
    let routing: ((request: never, response: never) => void) | null = null;
    const gatewayRef: { current: ReturnType<typeof createGateway> | null } = { current: null };
    const addresses = config.lanAddresses ?? (() => lanAddresses().map((entry) => entry.address));
    const lan = new HttpLanListener({
      handler: () => (request, response) => routing?.(request as never, response as never),
      addresses,
      port: config.sessionPort,
      onOpen: (server) => gatewayRef.current?.attach(server),
      onClose: (server) => gatewayRef.current?.detach(server),
      logger: log,
    });
    const session = new SessionController({
      listener: lan,
      signals: {
        started: () => gatewayRef.current?.sessionSignals.started(),
        ending: () => gatewayRef.current?.sessionSignals.ending(),
      },
      bus,
      campaignOpen: () => campaign.record() !== null,
      recorder: new CampaignSessionRecorder({ campaign, ids, clock }),
      heartbeatMs: config.sessionHeartbeatMs,
      // The library is built next: a session cannot end before it exists.
      ended: (sessionId) => campaigns.backupAfterSession(sessionId),
    });

    // Needs the session (the library is locked while one runs), so it comes after it.
    const campaigns: CampaignLibraryService<ServerCampaignScope> = new CampaignLibraryService({
      onBackupFailure: (error) => log.error({ err: error }, 'the automatic backup failed'),
      library: new SqliteCampaignLibraryRepository(database.db),
      folders: new FileCampaignFolders(
        config.dataDir,
        config.campaignMigrationsFolder,
        // The cause names files and code: it goes to the log, never to a device (ADR-032).
        (error) => log.warn({ err: error }, 'the campaign pack could not be used'),
        (error) => log.error({ err: error }, 'the backup before a migration failed'),
        config.demoDir,
      ),
      slot: campaign,
      session,
      devices,
      assets,
      ids,
      clock,
      bus,
    });
    // Where the GM left off: the campaign open when the application last quit, if it can still be opened.
    const last = await campaigns.reopenLast();
    if (last.reopened) log.info({ campaign: last.reopened }, 'campaign reopened');
    else if (last.failure)
      log.warn({ err: last.failure }, 'the last open campaign could not be reopened');

    const snapshots = new SnapshotService(
      [
        devicesModule({ devices, session, tokens, presence }),
        campaignModule({ slot: campaign, backupFailed: (id) => campaigns.backupFailed(id) }),
        mapsModule({ campaign }),
        tokensModule({ campaign }),
        charactersModule({ campaign, devices: deviceRepository }),
        handoutsModule({ campaign }),
      ],
      bus,
    );
    const system = new SystemService({
      applicationVersion: APPLICATION_VERSION,
      database: new SqliteDatabaseProbe(database),
      runtime: session,
    });

    const auth = { devices, gm, isGmAddress: config.isGmAddress ?? isLoopbackRequest };
    const app = await buildApp({
      logger: log,
      auth,
      devices,
      tokens,
      gm,
      session,
      campaigns,
      system,
      presence,
      maps,
      characters,
      tokenService,
      handouts,
      notes,
      sessionRecords,
      sceneMarks,
      snapshots,
      campaignFiles: () => campaign.current().files,
      listeners: lan,
      limiters: {
        join: new RateLimiter({ max: config.limits?.joinPerMinute ?? 5, windowMs: 60_000, clock }),
        secrets: new RateLimiter({
          max: config.limits?.secretsPerMinute ?? 10,
          windowMs: 60_000,
          clock,
        }),
      },
      candidates: () => addresses().map((address) => ({ address, port: config.sessionPort })),
      tableWebDir: config.tableWebDir,
      gmAppDir: config.gmAppDir,
    });
    routing = (request, response) => app.routing(request, response);

    const gateway = createGateway({
      auth,
      snapshots,
      bus,
      presence,
      listeners: lan,
      logger: log,
      tokenService,
      latency: config.latency,
      pingIntervalMs: config.heartbeatMs,
      // A few moves a second is a hand dragging a token; more than that is not a hand (API §28).
      moveLimiter: new RateLimiter({
        max: config.limits?.movesPerSecond ?? 12,
        windowMs: 1000,
        clock,
      }),
    });
    gatewayRef.current = gateway;
    gateway.attach(app.server);

    await app.listen({ host: config.host, port: config.port });
    const address = app.server.address();
    if (address === null || typeof address === 'string')
      throw new Error('The server did not report a TCP address.');
    const url = `http://${config.host}:${address.port}`;
    log.info({ url }, 'server ready'); // the GM key is deliberately not logged

    return {
      url,
      port: address.port,
      app,
      logger: log,
      gmKey: gm.key,
      session,
      async close() {
        await session
          .stop()
          .catch((error: unknown) => log.error({ err: error }, 'ending the session failed'));
        gateway.close();
        await app.close();
        await campaigns.settled(); // the backup of the evening just ended
        campaign.swap(null);
        database.close();
        log.info('server stopped');
      },
    };
  } catch (error) {
    campaign.swap(null);
    database.close();
    throw error;
  }
}
