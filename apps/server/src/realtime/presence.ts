import type { PresenceReader } from '@innboard/application';

/** Which devices have at least one open realtime connection. Counts them, so two tabs are one device. */
export class PresenceTracker implements PresenceReader {
  private readonly counts = new Map<string, number>();
  private readonly trips = new Map<string, number>();

  /** Returns true when this is the device's first connection. */
  add(deviceId: string): boolean {
    const next = (this.counts.get(deviceId) ?? 0) + 1;
    this.counts.set(deviceId, next);
    return next === 1;
  }

  /** Returns true when that was the device's last connection. */
  remove(deviceId: string): boolean {
    const next = (this.counts.get(deviceId) ?? 0) - 1;
    if (next > 0) {
      this.counts.set(deviceId, next);
      return false;
    }
    this.counts.delete(deviceId);
    this.trips.delete(deviceId); // a disconnected device shows no time rather than a stale one
    return next === 0;
  }

  online(): ReadonlySet<string> {
    return new Set(this.counts.keys());
  }

  /** The latest heartbeat round trip of a connected device. Two tabs share it: the newest answer wins. */
  setRoundTrip(deviceId: string, ms: number): void {
    if (this.counts.has(deviceId)) this.trips.set(deviceId, Math.round(ms));
  }

  roundTrips(): ReadonlyMap<string, number> {
    return new Map(this.trips);
  }
}
