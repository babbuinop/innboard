/**
 * The revision of the shared state and the way to hear about changes. A service calls `commit()`
 * only **after** it has persisted a change, so nothing is announced that was never saved
 * (ARCHITECTURE §11). The revision restarts at 0 with the process; clients reset their baseline
 * on every connection, so that is safe.
 */
export class StateBus {
  private current = 0;
  private readonly listeners = new Set<(revision: number) => void>();

  get revision(): number {
    return this.current;
  }

  commit(): number {
    this.current += 1;
    for (const listener of [...this.listeners]) listener(this.current);
    return this.current;
  }

  subscribe(listener: (revision: number) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}
