import type { Server as HttpServer, IncomingMessage } from 'node:http';
import type { Socket } from 'node:net';
import { Server as IoServer, type Socket as IoSocket } from 'socket.io';
import type { Logger } from 'pino';
import type {
  SessionSignals,
  SnapshotService,
  StateBus,
  TokenService,
  Viewer,
} from '@innboard/application';
import {
  moveTokenMessageSchema,
  REALTIME_EVENTS,
  TOKEN_MOVE_EVENT,
  viewForClass,
  type MoveTokenAck,
  type ViewNameValue,
} from '@innboard/contracts';
import { DomainError, type DeviceClass, type TokenActor } from '@innboard/domain';
import { authorizeView, declaredView, resolveContext, type AuthDeps } from '../auth.js';
import { hostIsAllowed, originMatchesHost, type ListenerInfo } from '../guards.js';
import type { RateLimiter } from '../rate-limit.js';
import type { PresenceTracker } from './presence.js';

interface SocketData {
  view: ViewNameValue;
  kind: Viewer['kind'];
  /** The class of an assigned device; `null` for a waiting device or the GM. */
  deviceClass: DeviceClass | null;
  /** The real device behind the socket, if any (a GM console on the GM's own computer has none). */
  deviceId: string | null;
  /** The last thing sent, so an unchanged view produces no traffic. */
  last: string | null;
}

export interface Gateway {
  /** Serve a listener too (the LAN one, when a session starts). */
  attach(server: HttpServer): void;
  /** Stop serving a listener and disconnect the sockets that came through it. */
  detach(server: HttpServer): void;
  /** Tells the screens (the TVs and the tablet) that a session began or is ending. */
  sessionSignals: SessionSignals;
  close(): void;
}

export interface GatewayDeps {
  auth: AuthDeps;
  snapshots: SnapshotService;
  bus: StateBus;
  presence: PresenceTracker;
  listeners: ListenerInfo;
  logger: Logger;
  tokenService: TokenService;
  /** Limits how fast one connection may move tokens. Keyed by socket. */
  moveLimiter: RateLimiter;
  /** At least this long between two publishes to the devices: a burst of changes reaches the screens as a few snapshots, the last always included. */
  coalesceMs?: number;
  /** Latency instrument (ticket 0.8/01): off unless `INNBOARD_LATENCY=1`. Development only. */
  latency?: boolean;
  /** The heartbeat interval; the round trip per device is measured on it. Default 15 s. */
  pingIntervalMs?: number;
}

const data = (socket: IoSocket): SocketData => socket.data as SocketData;

/** The views everybody at the table looks at: the TVs and the tablet. */
const isScreen = (view: ViewNameValue) => view === 'display' || view === 'interactive';

/**
 * The realtime gateway (API §22, ADR-016). Each device authenticates with its cookie in the
 * handshake and declares the view it wants; after every committed change it receives **its own
 * filtered snapshot**, and only when what it may see actually changed.
 */
export function createGateway(deps: GatewayDeps): Gateway {
  const { auth, snapshots, bus, presence, listeners, logger, tokenService, moveLimiter } = deps;
  const coalesceMs = deps.coalesceMs ?? 150;
  /** When the other devices last got a publish; the GM's own console is never held back (it redraws from it). */
  let lastDevicesPublishAt = -Infinity;
  /** The timer is waiting out the devices' spacing, not merging a fresh change. */
  let deferred = false;
  /** Whether a session runs, as last announced through `sessionSignals`. */
  let sessionOpen = false;
  /** When the first change of the batch about to be published happened (latency instrument only). */
  let changedAt: number | null = null;

  const io = new IoServer({
    serveClient: false,
    transports: ['websocket', 'polling'],
    // Tuned for phones that sleep and Wi-Fi that drops without telling anyone (iOS Safari).
    pingInterval: deps.pingIntervalMs ?? 15_000,
    pingTimeout: 20_000,
    // The same rules as the HTTP guards: the right Host for the listener, and same-origin.
    allowRequest(request: IncomingMessage, callback) {
      const allowed =
        hostIsAllowed(listeners.isLan(request), request.headers.host) &&
        originMatchesHost(request.headers.origin, request.headers.host);
      callback(allowed ? null : 'forbidden', allowed);
    },
  });

  io.use(async (socket, next) => {
    try {
      const view = declaredView((socket.handshake.auth as { view?: unknown } | undefined)?.view);
      if (!view)
        throw new DomainError('BAD_REQUEST', { details: [{ field: 'view', code: 'REQUIRED' }] });
      const context = await resolveContext(auth, socket.request);
      const viewer = authorizeView(context, view);
      socket.data = {
        view,
        kind: viewer.kind,
        deviceClass: viewer.kind === 'DEVICE' ? viewer.deviceClass : null,
        deviceId: context.device?.id ?? null,
        last: null,
      } satisfies SocketData;
      next();
    } catch (error) {
      // The page reads `data.reason` to know where to go: `join` or `gm-key`.
      const denied = new Error('denied') as Error & { data: unknown };
      denied.data =
        error instanceof DomainError
          ? { code: error.code, reason: error.details[0]?.code }
          : { code: 'INTERNAL_ERROR' };
      next(denied);
    }
  });

  async function push(
    socket: IoSocket,
    loaded: Awaited<ReturnType<SnapshotService['load']>>,
    force = false,
    since: number | null = null,
  ) {
    const info = data(socket);
    let viewer: Viewer;
    try {
      viewer = authorizeView(await resolveContext(auth, socket.request), info.view);
    } catch {
      // An expired GM session: just close, and the console's reconnect is told it needs the key.
      if (info.view === 'gm') {
        socket.disconnect(true);
        return;
      }
      // The session may no longer see this view: revoked, or given another class.
      const context = await resolveContext(auth, socket.request);
      if (context.device?.status === 'ASSIGNED' && context.device.deviceClass) {
        socket.emit(REALTIME_EVENTS.assigned, { view: viewForClass(context.device.deviceClass) });
      } else {
        socket.emit(REALTIME_EVENTS.disconnected, { reason: 'join' });
      }
      socket.disconnect(true);
      return;
    }

    // A waiting device that the GM just assigned is told which view to open.
    if (info.kind === 'WAITING' && viewer.kind === 'DEVICE') {
      info.kind = 'DEVICE';
      socket.emit(REALTIME_EVENTS.assigned, { view: viewForClass(viewer.deviceClass) });
    }

    const snapshot = snapshots.project(loaded, viewer, info.view);
    const key = JSON.stringify({ view: snapshot.view, modules: snapshot.modules });
    if (!force && key === info.last) return;
    info.last = key;
    if (!deps.latency) {
      socket.emit(REALTIME_EVENTS.snapshot, snapshot);
      return;
    }
    // The instrument: the page acknowledges once it has drawn, saying how long that took after receiving. The rest
    // of the round trip is network, split in half for each way, so the two clocks are never compared.
    const emittedAt = performance.now();
    socket
      .timeout(10_000)
      .emit(REALTIME_EVENTS.snapshot, snapshot, (error: unknown, report: unknown) => {
        if (error) return;
        const roundTripMs = performance.now() - emittedAt;
        const rendered = (report as { renderMs?: unknown } | undefined)?.renderMs;
        const renderMs =
          typeof rendered === 'number' && Number.isFinite(rendered) ? rendered : null;
        logger.info(
          {
            latency: {
              view: info.view,
              deviceId: info.deviceId,
              revision: snapshot.revision,
              bytes: Buffer.byteLength(key),
              prepareMs: since === null ? null : Math.round(emittedAt - since),
              roundTripMs: Math.round(roundTripMs),
              renderMs: renderMs === null ? null : Math.round(renderMs),
              oneWayMs: renderMs === null ? null : Math.round((roundTripMs - renderMs) / 2),
            },
          },
          'latency',
        );
      });
  }

  /**
   * Who is moving, from the session behind the connection and nothing else. The GM console is the GM; an
   * assigned device is its class and the character its session holds right now. The GM's stand-in for a TV
   * or a waiting device is nobody: it may not move anything.
   */
  async function tokenActorFor(socket: IoSocket): Promise<TokenActor> {
    const info = data(socket);
    // A move is something the person did.
    const context = await resolveContext(auth, socket.request, true);
    const viewer = authorizeView(context, info.view);
    if (viewer.kind === 'GM') return { kind: 'GM' };
    const device = context.device;
    if (viewer.kind === 'DEVICE' && device?.status === 'ASSIGNED' && device.deviceClass) {
      // The character is the open campaign's hold for this device, read now, never a request's word.
      const characterId = await auth.devices.heldCharacter(device.id);
      return { kind: 'DEVICE', deviceClass: device.deviceClass, characterId };
    }
    throw new DomainError('FORBIDDEN');
  }

  async function publish(): Promise<void> {
    const since = changedAt;
    changedAt = null;
    const sockets = [...io.sockets.sockets.values()];
    if (sockets.length === 0) return;
    const due = performance.now() - lastDevicesPublishAt >= coalesceMs;
    if (due) lastDevicesPublishAt = performance.now();
    let held = false;
    const loaded = await snapshots.load();
    for (const socket of sockets) {
      if (!due && data(socket).kind !== 'GM') {
        held = true;
        continue;
      }
      // One device that cannot be served is skipped for this change only; the others still get it.
      try {
        await push(socket, loaded, false, since);
      } catch (error) {
        logger.error(
          { err: error, deviceId: data(socket).deviceId },
          'publishing to a device failed',
        );
      }
    }
    // The devices skipped above get the final state when their spacing is over (a new change cancels this wait).
    if (held && !timer) {
      deferred = true;
      arm(Math.max(0, lastDevicesPublishAt + coalesceMs - performance.now()));
    }
  }

  let timer: NodeJS.Timeout | null = null;
  const arm = (wait: number) => {
    timer = setTimeout(() => {
      timer = null;
      deferred = false;
      publish().catch((error: unknown) =>
        logger.error({ err: error }, 'publishing snapshots failed'),
      );
    }, wait);
    timer.unref();
  };
  const schedule = () => {
    if (deps.latency) changedAt ??= performance.now();
    if (timer && !deferred) return;
    if (timer) clearTimeout(timer);
    deferred = false;
    // 30 ms, so the commits of one action still merge into one snapshot.
    arm(30);
  };
  const unsubscribe = bus.subscribe(schedule);

  io.on('connection', (socket) => {
    const info = data(socket);
    if (info.deviceId && presence.add(info.deviceId)) bus.commit();

    // The round trip is the connection's own heartbeat: the time from our ping to the device's pong.
    let pingSentAt: number | null = null;
    socket.conn.on('packetCreate', (packet: { type: string }) => {
      if (packet.type === 'ping') pingSentAt = performance.now();
    });
    socket.conn.on('heartbeat', () => {
      if (!info.deviceId || pingSentAt === null) return;
      presence.setRoundTrip(info.deviceId, performance.now() - pingSentAt);
      pingSentAt = null;
      bus.commit();
    });

    socket.on('disconnect', () => {
      if (info.deviceId && presence.remove(info.deviceId)) bus.commit();
    });

    // A token move (API §23.3). Who is asking is worked out here, from the connection's own cookies, every
    // time; the message only says which token and where. Any failure is an acknowledged error code.
    socket.on(TOKEN_MOVE_EVENT, (payload: unknown, acknowledge?: (ack: MoveTokenAck) => void) => {
      const reply = (ack: MoveTokenAck) => {
        if (typeof acknowledge === 'function') acknowledge(ack);
      };
      void (async () => {
        try {
          if (!moveLimiter.allow(socket.id)) throw new DomainError('RATE_LIMITED');
          const message = moveTokenMessageSchema.safeParse(payload);
          if (!message.success) throw new DomainError('VALIDATION_ERROR');
          const actor = await tokenActorFor(socket);
          await tokenService.move(actor, message.data.instanceId, message.data);
          reply({ ok: true });
        } catch (error) {
          if (error instanceof DomainError) return reply({ ok: false, code: error.code });
          logger.error({ err: error }, 'moving a token failed');
          reply({ ok: false, code: 'INTERNAL_ERROR' });
        }
      })();
    });

    socket.emit('connection.ready', { view: info.view });
    // The GM may assign a device between the moment its join page showed the ID and the moment this
    // connection opened. Such a device connects already assigned, so tell it where to go now: it
    // would otherwise wait on /join for a push that already happened.
    if (info.view === 'join' && info.deviceClass) {
      socket.emit(REALTIME_EVENTS.assigned, { view: viewForClass(info.deviceClass) });
    }
    // A connecting device always receives the complete snapshot (ARCHITECTURE §11.1).
    snapshots
      .load()
      .then(async (loaded) => {
        await push(socket, loaded, true);
        // A screen showing its closing card leaves it only for an open table, and only once it has what is on it.
        if (isScreen(info.view) && sessionOpen) socket.emit(REALTIME_EVENTS.sessionStarted);
      })
      .catch((error: unknown) => logger.error({ err: error }, 'initial snapshot failed'));
  });

  /**
   * Only the screens have something to show for the end of a session (DESIGN_SYSTEM §9.7.1, §9.8.1), including one on
   * the GM's own computer, which stays connected. A screen that merely lost its connection is told nothing, so it can
   * tell the two apart.
   */
  function tellTheScreens(event: string): void {
    for (const socket of io.sockets.sockets.values()) {
      if (isScreen(data(socket).view)) socket.emit(event);
    }
  }

  return {
    sessionSignals: {
      started: () => {
        sessionOpen = true;
        tellTheScreens(REALTIME_EVENTS.sessionStarted);
      },
      ending: () => {
        sessionOpen = false;
        tellTheScreens(REALTIME_EVENTS.sessionCompleted);
      },
    },
    attach: (server) => void io.attach(server),
    detach(server) {
      for (const socket of io.sockets.sockets.values()) {
        if ((socket.request.socket as Socket & { server?: unknown }).server === server)
          socket.disconnect(true);
      }
    },
    close() {
      unsubscribe();
      if (timer) clearTimeout(timer);
      io.disconnectSockets(true);
      io.engine.close();
    },
  };
}
