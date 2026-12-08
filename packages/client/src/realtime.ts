import { io } from 'socket.io-client';
import {
  moveTokenAckSchema,
  REALTIME_EVENTS,
  TOKEN_MOVE_EVENT,
  type DeniedReason,
  type MoveTokenAck,
  type MoveTokenMessage,
  type SnapshotMessage,
  type ViewNameValue,
} from '@innboard/contracts';

/** The part of a socket this module uses, so tests can supply a fake. */
export interface SocketLike {
  connected: boolean;
  // `never[]`: a handler of any shape can be registered, and this module only registers its own.
  on(event: string, listener: (...args: never[]) => void): unknown;
  /** Sends a message and calls `acknowledge` with the server's answer. Optional: a fake need not have it. */
  emit?(event: string, payload: unknown, acknowledge: (response: unknown) => void): unknown;
  close(): unknown;
}

/**
 * `ended` is this connection giving up for good (the device was assigned or disconnected). `session-ended` is the GM
 * ending the session (API §23.2): the page keeps trying, and the next session brings it back.
 */
export type ConnectionStatus =
  'connecting' | 'connected' | 'reconnecting' | 'session-ended' | 'denied' | 'ended';

export interface ConnectionOptions {
  view: ViewNameValue;
  onSnapshot(snapshot: SnapshotMessage): void;
  onStatus(status: ConnectionStatus): void;
  /** The GM assigned this device: open `view`. */
  onAssigned(view: string): void;
  /** The GM disconnected this device: it is unknown again, go to /join. */
  onDisconnected(): void;
  /** The server refused the view; `reason` says where to go. */
  onDenied(reason: DeniedReason | undefined, code: string | undefined): void;

  // Seams for tests; the defaults are the real browser.
  createSocket?: (view: ViewNameValue) => SocketLike;
  setTimer?: (callback: () => void, ms: number) => unknown;
  clearTimer?: (timer: unknown) => void;
  /** Called when the page comes back to the foreground or the network returns. Returns an unsubscribe. */
  onForeground?: (callback: () => void) => () => void;
}

export interface Connection {
  /** Try now instead of waiting for the backoff (after a denial was resolved, or on request). */
  retryNow(): void;
  /**
   * Asks the server to move a token (API §23.3). The message names a token and a square and nothing about
   * who is asking: the server knows that from the connection. The answer is the server's acknowledgement,
   * or `SERVICE_UNAVAILABLE` when there is no connection to ask on.
   */
  moveToken(message: MoveTokenMessage): Promise<MoveTokenAck>;
  close(): void;
}

const MAX_BACKOFF_MS = 5000;
/** A move that is not answered within this long is given up on, so a dropped Wi-Fi never leaves a drag hanging. */
const MOVE_TIMEOUT_MS = 4000;

function browserForeground(callback: () => void): () => void {
  const onVisible = () => {
    if (document.visibilityState === 'visible') callback();
  };
  const onShow = (event: PageTransitionEvent) => {
    if (event.persisted) callback();
  };
  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('pageshow', onShow);
  window.addEventListener('online', callback);
  return () => {
    document.removeEventListener('visibilitychange', onVisible);
    window.removeEventListener('pageshow', onShow);
    window.removeEventListener('online', callback);
  };
}

/**
 * The realtime connection a page keeps (API §22, §25.3). It authenticates with the cookie, declares
 * the view it wants, and:
 *  - ignores an older snapshot **within a connection**, and resets that baseline on every connect,
 *    so a server restart (revision back to 0) cannot be mistaken for old news;
 *  - reconnects with a 1→5 s backoff, and at once when the page returns to the foreground (iOS
 *    suspends sockets) or the network comes back;
 *  - stops for good when the server says the device was assigned, disconnected or denied.
 */
export function connect(options: ConnectionOptions): Connection {
  const createSocket =
    options.createSocket ??
    ((view: ViewNameValue) =>
      io({
        auth: { view },
        transports: ['websocket', 'polling'],
        reconnection: false,
        forceNew: true,
      }) as unknown as SocketLike);
  const setTimer = options.setTimer ?? ((callback, ms) => setTimeout(callback, ms));
  const clearTimer =
    options.clearTimer ?? ((timer) => clearTimeout(timer as ReturnType<typeof setTimeout>));
  const onForeground = options.onForeground ?? browserForeground;

  let socket: SocketLike | null = null;
  let timer: unknown = null;
  let attempts = 0;
  let highest = -1;
  let finished = false;
  let status: ConnectionStatus | null = null;

  const setStatus = (next: ConnectionStatus) => {
    if (next === status) return;
    status = next;
    options.onStatus(next);
  };

  function drop() {
    if (!socket) return;
    const old = socket;
    socket = null;
    old.close();
  }

  function finish(next: ConnectionStatus) {
    finished = true;
    if (timer !== null) clearTimer(timer);
    timer = null;
    drop();
    setStatus(next);
  }

  function scheduleRetry() {
    if (finished || timer !== null) return;
    drop();
    attempts += 1;
    // The table closing behind the end of a session is not a lost connection.
    if (status !== 'session-ended') {
      setStatus(
        status === 'connected' || status === 'reconnecting' ? 'reconnecting' : 'connecting',
      );
    }
    timer = setTimer(
      () => {
        timer = null;
        open();
      },
      Math.min(MAX_BACKOFF_MS, 1000 * attempts),
    );
  }

  function open() {
    if (finished) return;
    drop();
    if (status === null) setStatus('connecting');
    const fresh = createSocket(options.view);
    socket = fresh;

    fresh.on('connect', () => {
      attempts = 0;
      highest = -1; // a new connection always starts from the complete snapshot
      // After the end of a session, being connected is not enough: wait to be told that a session is open.
      if (status !== 'session-ended') setStatus('connected');
    });
    fresh.on(
      REALTIME_EVENTS.snapshot,
      (snapshot: SnapshotMessage, acknowledge?: (report: { renderMs: number }) => void) => {
        if (snapshot.revision < highest) return;
        highest = snapshot.revision;
        // Only the latency instrument asks for an acknowledgement (ticket 0.8/01); a normal server never does.
        const received = typeof acknowledge === 'function' ? performance.now() : 0;
        options.onSnapshot(snapshot);
        if (typeof acknowledge === 'function') {
          // Two frames: React has committed and the browser has painted what it committed.
          requestAnimationFrame(() =>
            requestAnimationFrame(() => acknowledge({ renderMs: performance.now() - received })),
          );
        }
      },
    );
    fresh.on(REALTIME_EVENTS.sessionCompleted, () => setStatus('session-ended'));
    fresh.on(REALTIME_EVENTS.sessionStarted, () => setStatus('connected'));
    fresh.on(REALTIME_EVENTS.assigned, (message: { view: string }) => {
      finish('ended');
      options.onAssigned(message.view);
    });
    fresh.on(REALTIME_EVENTS.disconnected, () => {
      finish('ended');
      options.onDisconnected();
    });
    fresh.on('connect_error', (error: { data?: { reason?: DeniedReason; code?: string } }) => {
      if (error.data?.reason) {
        finish('denied');
        options.onDenied(error.data.reason, error.data.code);
        return;
      }
      scheduleRetry();
    });
    fresh.on('disconnect', () => {
      if (fresh === socket) scheduleRetry();
    });
  }

  const stopListening = onForeground(() => {
    if (finished) return;
    if (socket?.connected) return;
    if (timer !== null) clearTimer(timer);
    timer = null;
    open();
  });

  open();
  return {
    moveToken(message) {
      const live = socket;
      if (!live?.connected || !live.emit) {
        return Promise.resolve({ ok: false, code: 'SERVICE_UNAVAILABLE' });
      }
      return new Promise<MoveTokenAck>((resolve) => {
        let answered = false;
        const give = (ack: MoveTokenAck) => {
          if (answered) return;
          answered = true;
          clearTimer(waiting);
          resolve(ack);
        };
        const waiting = setTimer(
          () => give({ ok: false, code: 'SERVICE_UNAVAILABLE' }),
          MOVE_TIMEOUT_MS,
        );
        live.emit?.(TOKEN_MOVE_EVENT, message, (response) => {
          const parsed = moveTokenAckSchema.safeParse(response);
          give(parsed.success ? parsed.data : { ok: false, code: 'INTERNAL_ERROR' });
        });
      });
    },
    retryNow() {
      finished = false;
      attempts = 0;
      if (timer !== null) clearTimer(timer);
      timer = null;
      open();
    },
    close() {
      finished = true;
      stopListening();
      if (timer !== null) clearTimer(timer);
      drop();
    },
  };
}
