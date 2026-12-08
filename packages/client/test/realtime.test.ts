import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DeniedReason, SnapshotMessage } from '@innboard/contracts';
import { connect, type ConnectionStatus, type SocketLike } from '../src/realtime.js';

class FakeSocket implements SocketLike {
  connected = false;
  closed = false;
  private readonly handlers = new Map<string, Array<(...args: unknown[]) => void>>();
  on(event: string, listener: (...args: never[]) => void) {
    this.handlers.set(event, [
      ...(this.handlers.get(event) ?? []),
      listener as (...args: unknown[]) => void,
    ]);
    return this;
  }
  close() {
    this.closed = true;
    this.connected = false;
  }
  emit(event: string, ...args: unknown[]) {
    if (event === 'connect') this.connected = true;
    if (event === 'disconnect') this.connected = false;
    for (const handler of this.handlers.get(event) ?? []) handler(...args);
  }
}

const snapshot = (revision: number, modules: Record<string, unknown> = {}): SnapshotMessage => ({
  revision,
  view: 'display',
  modules,
});

function setup() {
  const sockets: FakeSocket[] = [];
  const log = {
    snapshots: [] as SnapshotMessage[],
    statuses: [] as ConnectionStatus[],
    assigned: [] as string[],
    disconnected: 0,
    denied: [] as Array<[DeniedReason | undefined, string | undefined]>,
  };
  let foreground: (() => void) | null = null;
  const connection = connect({
    view: 'display',
    createSocket: () => {
      const socket = new FakeSocket();
      sockets.push(socket);
      return socket;
    },
    onForeground: (callback) => {
      foreground = callback;
      return () => (foreground = null);
    },
    onSnapshot: (s) => log.snapshots.push(s),
    onStatus: (s) => log.statuses.push(s),
    onAssigned: (view) => log.assigned.push(view),
    onDisconnected: () => (log.disconnected += 1),
    onDenied: (reason, code) => log.denied.push([reason, code]),
  });
  return { connection, sockets, log, comeBack: () => foreground?.() };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('the end of a session', () => {
  function playing() {
    const test = setup();
    test.sockets[0]!.emit('connect');
    test.sockets[0]!.emit('state.snapshot', snapshot(1));
    return test;
  }

  it('stays "session ended" through the closed socket and the retries, until the table is back', () => {
    const { sockets, log } = playing();
    sockets[0]!.emit('session.completed');
    sockets[0]!.emit('disconnect');
    vi.advanceTimersByTime(1000);
    sockets[1]!.emit('connect_error', new Error('xhr poll error'));
    vi.advanceTimersByTime(2000);
    sockets[2]!.emit('connect');
    // A new connection is not yet a new session: the GM's computer can be reached while none runs.
    sockets[2]!.emit('state.snapshot', snapshot(0));
    expect(log.statuses).toEqual(['connecting', 'connected', 'session-ended']);

    sockets[2]!.emit('session.started');
    expect(log.statuses.at(-1)).toBe('connected');
    expect(log.snapshots.map((s) => s.revision)).toEqual([1, 0]);
  });

  it('says reconnecting, not ended, when a later session only drops', () => {
    const { sockets, log } = playing();
    sockets[0]!.emit('session.completed');
    sockets[0]!.emit('disconnect');
    vi.advanceTimersByTime(1000);
    sockets[1]!.emit('connect');
    sockets[1]!.emit('state.snapshot', snapshot(0));
    sockets[1]!.emit('session.started');
    sockets[1]!.emit('disconnect');
    expect(log.statuses.at(-1)).toBe('reconnecting');
  });

  it('on a connection that stays open, ends only with the next session, whatever the GM prepares meanwhile', () => {
    const { sockets, log } = playing();
    sockets[0]!.emit('session.completed');
    sockets[0]!.emit('state.snapshot', snapshot(2));
    expect(log.statuses.at(-1)).toBe('session-ended');

    sockets[0]!.emit('session.started');
    expect(log.statuses.at(-1)).toBe('connected');
    expect(sockets).toHaveLength(1);
  });
});

describe('the realtime connection', () => {
  it('connects, reports it, and hands every snapshot to the page', () => {
    const { sockets, log } = setup();
    expect(log.statuses).toEqual(['connecting']);
    sockets[0]!.emit('connect');
    sockets[0]!.emit('state.snapshot', snapshot(1));
    sockets[0]!.emit('state.snapshot', snapshot(2));
    expect(log.statuses).toEqual(['connecting', 'connected']);
    expect(log.snapshots.map((s) => s.revision)).toEqual([1, 2]);
  });

  it('ignores an older snapshot within a connection, but accepts an equal one', () => {
    const { sockets, log } = setup();
    sockets[0]!.emit('connect');
    sockets[0]!.emit('state.snapshot', snapshot(5, { a: 1 }));
    sockets[0]!.emit('state.snapshot', snapshot(4, { a: 'late' }));
    sockets[0]!.emit('state.snapshot', snapshot(5, { a: 2 }));
    expect(log.snapshots.map((s) => s.modules)).toEqual([{ a: 1 }, { a: 2 }]);
  });

  it('resets the baseline on every connect, so a server restart (revision back to 0) is not stale', () => {
    const { sockets, log } = setup();
    sockets[0]!.emit('connect');
    sockets[0]!.emit('state.snapshot', snapshot(40));
    sockets[0]!.emit('disconnect');
    vi.advanceTimersByTime(1000);
    sockets[1]!.emit('connect');
    sockets[1]!.emit('state.snapshot', snapshot(0, { fresh: true }));
    expect(log.snapshots.at(-1)).toMatchObject({ revision: 0, modules: { fresh: true } });
  });

  it('reconnects with a 1 s, 2 s, 3 s … backoff capped at 5 s, and resets it after a success', () => {
    const { sockets, log } = setup();
    const delays: number[] = [];
    for (let attempt = 1; attempt <= 7; attempt++) {
      const before = sockets.length;
      sockets.at(-1)!.emit('connect_error', new Error('xhr poll error'));
      vi.advanceTimersByTime(999);
      expect(sockets.length, `attempt ${attempt} too early`).toBe(before);
      vi.advanceTimersByTime(Math.min(5000, 1000 * attempt) - 999);
      expect(sockets.length, `attempt ${attempt}`).toBe(before + 1);
      delays.push(Math.min(5000, 1000 * attempt));
    }
    expect(delays).toEqual([1000, 2000, 3000, 4000, 5000, 5000, 5000]);
    expect(log.statuses.at(-1)).toBe('connecting');

    sockets.at(-1)!.emit('connect');
    sockets.at(-1)!.emit('disconnect');
    const count = sockets.length;
    vi.advanceTimersByTime(1000);
    expect(sockets.length).toBe(count + 1); // back to 1 s
    expect(log.statuses).toContain('reconnecting');
  });

  it('comes back at once when the page returns to the foreground', () => {
    const { sockets, comeBack } = setup();
    sockets[0]!.emit('connect');
    sockets[0]!.emit('disconnect');
    expect(sockets).toHaveLength(1);
    comeBack();
    expect(sockets).toHaveLength(2);
  });

  it('does not reopen a healthy connection when the page returns to the foreground', () => {
    const { sockets, comeBack } = setup();
    sockets[0]!.emit('connect');
    comeBack();
    expect(sockets).toHaveLength(1);
  });

  it('tells the page it was assigned, and stops: it must not reconnect to the old view', () => {
    const { sockets, log } = setup();
    sockets[0]!.emit('connect');
    sockets[0]!.emit('device.assigned', { view: 'player' });
    sockets[0]!.emit('disconnect');
    vi.advanceTimersByTime(60_000);
    expect(log.assigned).toEqual(['player']);
    expect(sockets).toHaveLength(1);
    expect(log.statuses.at(-1)).toBe('ended');
  });

  it('tells the page it was disconnected by the GM, and stops', () => {
    const { sockets, log } = setup();
    sockets[0]!.emit('connect');
    sockets[0]!.emit('device.disconnected', { reason: 'join' });
    vi.advanceTimersByTime(60_000);
    expect(log.disconnected).toBe(1);
    expect(sockets).toHaveLength(1);
  });

  it('stops when the server denies the view, and reports where to go', () => {
    const { sockets, log } = setup();
    sockets[0]!.emit(
      'connect_error',
      Object.assign(new Error('denied'), { data: { code: 'DEVICE_NOT_ASSIGNED', reason: 'join' } }),
    );
    vi.advanceTimersByTime(60_000);
    expect(log.denied).toEqual([['join', 'DEVICE_NOT_ASSIGNED']]);
    expect(log.statuses.at(-1)).toBe('denied');
    expect(sockets).toHaveLength(1);
  });

  it('can be told to try again after a denial was resolved', () => {
    const { connection, sockets } = setup();
    sockets[0]!.emit(
      'connect_error',
      Object.assign(new Error('denied'), { data: { reason: 'gm-key' } }),
    );
    connection.retryNow();
    expect(sockets).toHaveLength(2);
  });

  it('close() stops everything: no reconnection, no foreground handler', () => {
    const { connection, sockets, comeBack } = setup();
    sockets[0]!.emit('connect');
    connection.close();
    sockets[0]!.emit('disconnect');
    vi.advanceTimersByTime(60_000);
    comeBack();
    expect(sockets).toHaveLength(1);
    expect(sockets[0]!.closed).toBe(true);
  });
});
