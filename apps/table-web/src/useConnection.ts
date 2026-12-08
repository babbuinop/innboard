import { useCallback, useEffect, useRef, useState } from 'react';
import { connect, type Connection, type ConnectionStatus } from '@innboard/client';
import type { MoveTokenAck, MoveTokenMessage, SnapshotMessage } from '@innboard/contracts';
import type { TableView } from './router.js';

export interface Realtime {
  connect: typeof connect;
}
export const defaultRealtime: Realtime = { connect };

export interface UseConnection {
  status: ConnectionStatus;
  snapshot: SnapshotMessage | null;
  /** Asks the server to move a token. Who asks is the connection's session, never this message (ADR-026). */
  moveToken(message: MoveTokenMessage): Promise<MoveTokenAck>;
}

/** Keeps the realtime connection of a view open for as long as the view is on screen. */
export function useConnection(
  view: TableView,
  handlers: {
    realtime?: Realtime;
    /**
     * Whether to connect at all. The join page waits until the device has joined: the server refuses a
     * connection without a cookie, and a refusal ends the connection for good.
     */
    enabled?: boolean;
    /** Changing it closes the connection and opens a new one (after the device joined again). */
    restartKey?: number;
    onAssigned(view: string): void;
    onDisconnected(): void;
    onDenied(reason: string | undefined): void;
  },
): UseConnection {
  const [status, setStatus] = useState<ConnectionStatus>('connecting');
  const [snapshot, setSnapshot] = useState<SnapshotMessage | null>(null);
  const live = useRef<Connection | null>(null);
  const {
    realtime = defaultRealtime,
    enabled = true,
    restartKey = 0,
    onAssigned,
    onDisconnected,
    onDenied,
  } = handlers;

  useEffect(() => {
    if (!enabled) return;
    const connection = realtime.connect({
      view,
      onSnapshot: setSnapshot,
      onStatus: setStatus,
      onAssigned,
      onDisconnected,
      onDenied: (reason) => onDenied(reason),
    });
    live.current = connection;
    return () => {
      live.current = null;
      connection.close();
    };
    // The handlers are stable callbacks of the view that owns this hook.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, realtime, enabled, restartKey]);

  const moveToken = useCallback(
    (message: MoveTokenMessage): Promise<MoveTokenAck> =>
      live.current?.moveToken(message) ??
      Promise.resolve({ ok: false, code: 'SERVICE_UNAVAILABLE' } as const),
    [],
  );

  return { status, snapshot, moveToken };
}
